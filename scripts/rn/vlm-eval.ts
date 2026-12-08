/**
 * VLM evaluation harness: the same Nutrition5k plates (CC BY 4.0) through every scan VLM provider,
 * through the real adapters of apps/api/src/vlm (their fetch seams record time, usage and errors).
 *
 *   fetch     download a deterministic Nutrition5k overhead sample and convert each plate to a JPEG
 *             no wider than 1024 px (the upload size of apps/mobile/src/features/scan/scanCapture.ts).
 *             macOS only (sips). The same 40 plates as the Cloudflare spike of 2026-11-29.
 *   run       push every plate through each requested model, --repeats times, and append one record
 *             per (plate, model, repeat). Re-running skips records that already exist.
 *   reground  re-run only the offline grounding and matching over the stored outputs (no network).
 *   report    print the summary tables and the gate from a results file (no network).
 *   export    write one tab separated line per run: every figure the report reads, no reply text.
 *   selfcheck assert the grounding, the recall matcher and the export row on hand-computed cases.
 *
 * Daily budgets are learned, not assumed. A provider that answers 429 is parked until the next wake
 * point (07:25 and 15:25 Vietnam time: OpenRouter and Workers AI reset at 00:00 UTC, the Gemini free
 * tier at midnight Pacific); the process then continues and exits when every record exists, when
 * --max-hours pass, or when it is stopped. It writes --done-file on the complete exit.
 *
 * Credentials arrive from the environment (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN,
 * OPENROUTER_API_KEY, GEMINI_API_KEY); `op run --env-file=<file>` is the intended source. The
 * harness never stores request headers, and redacts every credential value from what it does store.
 *
 * Grounding here is NOT the production FDC cascade: labels are matched against the dataset's own
 * per-gram USDA table (ingredients_metadata.csv), so the kcal error isolates the model's item
 * identification and gram estimate. The recall matcher is a token match of the model's labels
 * against the weighed ingredient list; it is approximate, and the same for every provider.
 *
 * Run from the repository root after `npm ci`:
 *   npx tsx scripts/rn/vlm-eval.ts fetch --dir <images-dir> [--count 40]
 *   op run --env-file=<env> -- npx tsx scripts/rn/vlm-eval.ts run --dir <images-dir> --out <results.json> \
 *     --models gemma,qwen,nemotron,gemini [--repeats 3] [--limit 1] [--max-hours 150] [--done-file <path>]
 *   npx tsx scripts/rn/vlm-eval.ts reground --dir <images-dir> --out <results.json>
 *   npx tsx scripts/rn/vlm-eval.ts report --results <results.json> [--dir <images-dir>]
 *   npx tsx scripts/rn/vlm-eval.ts export --results <results.json> [--results <more.json>] --out <runs.tsv>
 */

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';

import { VlmOutputSchema, type VlmOutput } from '../../packages/api-contract/src/index';
import { roundKcal, roundMacro, sumItemKcal } from '../../packages/core/src/arithmetic';
import { chooseTier } from '../../apps/api/src/routing';
import { CloudflareProvider, cloudflareFetch, extractJsonText } from '../../apps/api/src/vlm/cloudflare';
import { GeminiProvider, geminiFetch } from '../../apps/api/src/vlm/gemini';
import { OpenRouterProvider, openRouterFetch } from '../../apps/api/src/vlm/openrouter';

const runCommand = promisify(execFile);

const DATASET = 'https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset';
const UPLOAD_WIDTH = 1024;
const JPEG_QUALITY = 70;
/** Uncapped, to see the whole latency distribution; the report applies the production thresholds. */
const OBSERVED_TIMEOUT_MS = 60_000;
const PRODUCTION_TIMEOUT_MS = 10_000;

const SPECS = {
  gemma: { provider: 'cloudflare', model: '@cf/google/gemma-4-26b-a4b-it', minGapMs: 0 },
  qwen: { provider: 'cloudflare', model: '@cf/qwen/qwen3.8-27b', minGapMs: 0 },
  nemotron: { provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free', minGapMs: 3_300 },
  gemini: { provider: 'gemini', model: 'gemini-3.6-flash', minGapMs: 6_500 },
  // Not part of the default run: the other free Flash models, for a side probe of the "hangs past 15 s" note.
  gemini38: { provider: 'gemini', model: 'gemini-3.8-flash', minGapMs: 6_500 },
  gemini37: { provider: 'gemini', model: 'gemini-3.7-flash', minGapMs: 6_500 },
} as const;
type ModelKey = keyof typeof SPECS;
type Provider = (typeof SPECS)[ModelKey]['provider'];
const PROVIDERS: Provider[] = ['cloudflare', 'openrouter', 'gemini'];

/** Wake points in Vietnam time (UTC+7), as "hour:minute". */
const WAKE_POINTS_ICT = [[7, 25], [15, 25]] as const;
const ICT_OFFSET_MS = 7 * 3_600_000;

// Equal strata keep single-item plates and 10-ingredient salads both visible;
// a plain stride over the dataset would be dominated by 1-3 item plates.
const STRATA: Array<{ name: string; min: number; max: number }> = [
  { name: '1 ingredient', min: 1, max: 1 },
  { name: '2-3 ingredients', min: 2, max: 3 },
  { name: '4-8 ingredients', min: 4, max: 8 },
  { name: '9+ ingredients', min: 9, max: 99 },
];
const MIN_KCAL = 150;
const MIN_MASS_G = 100;
// dish_id, total_calories, total_mass, total_fat, total_carb, total_protein, then
// (ingr_id, name, grams, calories, fat, carb, protein) per ingredient.
const INGREDIENT_FIELDS = 7;
/** A sub-gram garnish (salt, pepper, a parsley leaf) can neither be seen nor weighed: it leaves the recall denominators. */
const MIN_VISIBLE_GRAMS = 1;

interface Ingredient {
  name: string;
  gramsG: number;
  kcal: number;
}

interface Sample {
  dishId: string;
  image: string;
  width: number;
  height: number;
  stratum: string;
  truth: { kcal: number; massG: number; fatG: number; carbG: number; proteinG: number };
  ingredients: Ingredient[];
}

interface PerGram {
  kcal: number;
  fatG: number;
  carbG: number;
  proteinG: number;
}

interface CallRecord {
  provider: Provider;
  model: string;
  at: string;
  latencyMs: number;
  http: number | null;
  neurons: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  finishReason: string | null;
  /** The redacted message of a non-OK response or of an error object inside a 200. */
  error: string | null;
  rateLimit: { limit?: string; remaining?: string; reset?: string } | null;
  text: string | null;
  jsonOk: boolean;
  schemaOk: boolean;
  schemaIssue: string | null;
}

interface GroundedItem {
  label: string;
  grams: number;
  confidence: number;
  matched: string | null;
  per100g: PerGram | null;
  kcal: number | null;
  proteinG: number | null;
  fatG: number | null;
  carbG: number | null;
}

/** Recall and precision of the model's items against the weighed ingredient list, and the gram error of exclusive pairs. */
interface MatchStats {
  ingredients: number;
  ingredientGrams: number;
  ingredientKcal: number;
  matchedIngredients: number;
  matchedGrams: number;
  matchedKcal: number;
  recallCount: number | null;
  recallGrams: number | null;
  recallKcal: number | null;
  predictedItems: number;
  predictedGrams: number;
  onTargetItems: number;
  onTargetGrams: number;
  precisionCount: number | null;
  precisionGrams: number | null;
  /** |predicted - true| / true grams of pairs that match nothing else. */
  pairGramApes: number[];
  /** |sum predicted - sum true| / sum true grams. */
  totalMassError: number | null;
  /** sum predicted / sum true grams. */
  massRatio: number | null;
  pairs: Array<{ predicted: string; truth: string; predictedGrams: number; truthGrams: number }>;
}

interface RunRecord {
  dishId: string;
  model: ModelKey;
  repeat: number;
  at: string;
  calls: CallRecord[];
  latencyMs: number;
  neurons: number;
  ok: boolean;
  /** null, `schema:<issue>`, `upstream:<message>`, or `quota` on the record a quota refusal never stores. */
  error: string | null;
  output: VlmOutput | null;
  escalation: 'tier1' | 'tier2' | null;
  items: GroundedItem[];
  est: { kcal: number; proteinG: number; fatG: number; carbG: number } | null;
  ungrounded: number;
  match: MatchStats | null;
}

interface Results {
  generatedAt: string;
  plates?: Sample[];
  sample: { count: number; strata: Record<string, number> } | null;
  groundingSelfCheck: { matched: number; total: number; maxKcalReconstructionErrorPct: number } | null;
  records: RunRecord[];
}

function fail(message: string): never {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

function log(message: string): void {
  console.log(`${new Date().toISOString()} ${message}`);
}

const args = process.argv.slice(3);

function arg(name: string, fallback?: string): string {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  if (hit) return hit.slice(prefix.length);
  const i = args.indexOf(`--${name}`);
  if (i !== -1 && i + 1 < args.length) return args[i + 1]!;
  if (fallback !== undefined) return fallback;
  fail(`missing --${name}`);
}

function hasFlag(name: string): boolean {
  return args.includes(`--${name}`);
}

/** Every value of a repeatable option: `--results=a --results=b`. */
function listArg(name: string): string[] {
  const values = args.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));
  const i = args.indexOf(`--${name}`);
  if (i !== -1 && args[i + 1] !== undefined) values.push(args[i + 1]!);
  return values;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false);
}

async function downloadText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) fail(`GET ${url} → ${response.status}`);
  return response.text();
}

async function downloadBinary(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) fail(`GET ${url} → ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(field);
      field = '';
    } else field += ch;
  }
  out.push(field);
  return out;
}

function pngWidth(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(16);
}

function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[i + 5]! << 8) | bytes[i + 6]!, width: (bytes[i + 7]! << 8) | bytes[i + 8]! };
    }
    i += 2 + ((bytes[i + 2]! << 8) | bytes[i + 3]!);
  }
  return fail('cannot read JPEG size');
}

// Hand aliases for labels the token matcher cannot reach; every entry must name
// an existing table row or it is ignored.
const ALIASES: Record<string, string> = {
  'fries': 'french fries',
  'roasted chicken': 'roast chicken',
  'grilled chicken breast': 'grilled chicken',
  'sourdough': 'sourdough bread',
  'aioli': 'mayonnaise',
  'chia pudding': 'chia seeds',
  'omelette': 'omelets',
  'spinach': 'spinach (raw)',
};

const STOP_TOKENS = new Set(['and', 'with', 'of', 'in', 'a', 'the', 'topped', 'garnished', 'served']);

// "bagel with cream cheese", "salad topped with grilled chicken": the bulk is
// the first noun phrase, the rest is a small addition, so only the first
// segment is grounded.
const COMPOUND_SPLIT = /\s+(?:with|and|topped|garnished|served|over|on (?:a|the) )\s+/i;

function singular(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.length > 4 && /(oes|ches|shes|sses|xes|zes)$/.test(token)) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

function tokensOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOP_TOKENS.has(t))
    .map(singular);
}

interface GroundingRow {
  name: string;
  perGram: PerGram;
  tokens: Set<string>;
}

class Grounding {
  private readonly table = new Map<string, GroundingRow>();

  constructor(csv: string) {
    for (const line of csv.split('\n').slice(1)) {
      if (!line.trim()) continue;
      const [name, , calPerG, fatPerG, carbPerG, proteinPerG] = parseCsvLine(line) as [string, string, string, string, string, string];
      const perGram = { kcal: Number(calPerG), fatG: Number(fatPerG), carbG: Number(carbPerG), proteinG: Number(proteinPerG) };
      if (!name || !Number.isFinite(perGram.kcal)) continue;
      this.table.set(name.toLowerCase(), { name, perGram, tokens: new Set(tokensOf(name)) });
    }
  }

  resolve(label: string): { name: string; perGram: PerGram } | null {
    const key = label.trim().toLowerCase();
    const aliased = ALIASES[key] ?? key;
    const exact = this.table.get(aliased);
    if (exact) return exact;
    for (const segment of [aliased.split(COMPOUND_SPLIT)[0] ?? aliased, aliased]) {
      const hit = this.longestSubset(segment);
      if (hit) return hit;
    }
    return null;
  }

  private longestSubset(label: string): { name: string; perGram: PerGram } | null {
    const labelTokens = new Set(tokensOf(label));
    if (labelTokens.size === 0) return null;
    let best: GroundingRow | null = null;
    for (const row of this.table.values()) {
      if (row.tokens.size === 0 || row.tokens.size > labelTokens.size) continue;
      if (![...row.tokens].every((t) => labelTokens.has(t))) continue;
      // The most specific table name wins: "chicken breast" over "chicken".
      if (!best || row.tokens.size > best.tokens.size) best = row;
    }
    return best ? { name: best.name, perGram: best.perGram } : null;
  }
}

function toPer100g(perGram: PerGram): PerGram {
  return {
    kcal: perGram.kcal * 100,
    fatG: perGram.fatG * 100,
    carbG: perGram.carbG * 100,
    proteinG: perGram.proteinG * 100,
  };
}

function groundOutput(output: VlmOutput, grounding: Grounding): Pick<RunRecord, 'items' | 'est' | 'ungrounded'> {
  const items: GroundedItem[] = output.items.map((item) => {
    const hit = grounding.resolve(item.label);
    const per100g = hit ? toPer100g(hit.perGram) : null;
    return {
      label: item.label,
      grams: item.grams,
      confidence: item.confidence,
      matched: hit?.name ?? null,
      per100g,
      kcal: per100g ? roundKcal(per100g.kcal, item.grams) : null,
      proteinG: per100g ? roundMacro(per100g.proteinG, item.grams) : null,
      fatG: per100g ? roundMacro(per100g.fatG, item.grams) : null,
      carbG: per100g ? roundMacro(per100g.carbG, item.grams) : null,
    };
  });
  const grounded = items.filter((i) => i.kcal !== null);
  return {
    items,
    ungrounded: items.length - grounded.length,
    est: grounded.length > 0
      ? {
        kcal: sumItemKcal(grounded.map((g) => ({ kcal: g.kcal! }))),
        proteinG: Math.round(grounded.reduce((s, g) => s + g.proteinG!, 0) * 10) / 10,
        fatG: Math.round(grounded.reduce((s, g) => s + g.fatG!, 0) * 10) / 10,
        carbG: Math.round(grounded.reduce((s, g) => s + g.carbG!, 0) * 10) / 10,
      }
      : null,
  };
}

// Preparations and shapes carry no food identity: "roasted potatoes" is potatoes.
const GENERIC_TOKENS = new Set([
  'and', 'with', 'of', 'in', 'a', 'the', 'on', 'topped', 'garnished', 'served', 'style', 'mix', 'mixed', 'blend',
  'raw', 'cooked', 'fresh', 'dried', 'chopped', 'sliced', 'diced', 'minced', 'grilled', 'roasted', 'baked', 'boiled',
  'steamed', 'fried', 'shredded', 'cubed', 'whole', 'ground', 'crushed', 'trimmed', 'plain', 'seasoned', 'salted',
  'unsalted', 'large', 'small', 'medium', 'organic', 'low', 'free', 'reduced', 'light', 'regular', 'piece', 'cup',
  'serving', 'leaf', 'leaves', 'baby', 'grade', 'choice', 'cut', 'boneless', 'skinless', 'warm', 'cold', 'hot',
]);

function contentTokens(text: string): Set<string> {
  return new Set(tokensOf(text).filter((t) => !GENERIC_TOKENS.has(t)));
}

/** Two names point at the same food when they share one content word: "scrambled eggs" and "eggs" share "egg". */
export function sameFood(a: string, b: string): boolean {
  const left = contentTokens(a);
  const right = contentTokens(b);
  if (left.size === 0 || right.size === 0) return false;
  for (const token of left) if (right.has(token)) return true;
  return false;
}

export function matchOutput(output: VlmOutput, truth: Ingredient[]): MatchStats {
  const visible = truth.filter((ing) => ing.gramsG >= MIN_VISIBLE_GRAMS);
  const predicted = output.isFood ? output.items : [];
  const ingredientGrams = visible.reduce((s, ing) => s + ing.gramsG, 0);
  const ingredientKcal = visible.reduce((s, ing) => s + ing.kcal, 0);
  const predictedGrams = predicted.reduce((s, item) => s + item.grams, 0);

  const hits: boolean[][] = predicted.map((item) => visible.map((ing) => sameFood(item.label, ing.name)));
  const ingredientHits = visible.map((_, j) => hits.reduce((n, row) => n + (row[j] ? 1 : 0), 0));
  const itemHits = predicted.map((_, i) => hits[i]!.reduce((n, hit) => n + (hit ? 1 : 0), 0));
  const matchedIngredients = ingredientHits.filter((n) => n > 0).length;
  const onTargetItems = itemHits.filter((n) => n > 0).length;
  const matchedGrams = visible.reduce((s, ing, j) => s + (ingredientHits[j]! > 0 ? ing.gramsG : 0), 0);
  const matchedKcal = visible.reduce((s, ing, j) => s + (ingredientHits[j]! > 0 ? ing.kcal : 0), 0);
  const onTargetGrams = predicted.reduce((s, item, i) => s + (itemHits[i]! > 0 ? item.grams : 0), 0);

  const pairGramApes: number[] = [];
  const pairs: MatchStats['pairs'] = [];
  hits.forEach((row, i) => {
    if (itemHits[i] !== 1) return;
    const j = row.indexOf(true);
    if (ingredientHits[j] !== 1) return;
    const item = predicted[i]!;
    const ing = visible[j]!;
    pairs.push({ predicted: item.label, truth: ing.name, predictedGrams: item.grams, truthGrams: ing.gramsG });
    pairGramApes.push((Math.abs(item.grams - ing.gramsG) / ing.gramsG) * 100);
  });

  return {
    ingredients: visible.length,
    ingredientGrams,
    ingredientKcal,
    matchedIngredients,
    matchedGrams,
    matchedKcal,
    recallCount: visible.length > 0 ? matchedIngredients / visible.length : null,
    recallGrams: ingredientGrams > 0 ? matchedGrams / ingredientGrams : null,
    recallKcal: ingredientKcal > 0 ? matchedKcal / ingredientKcal : null,
    predictedItems: predicted.length,
    predictedGrams,
    onTargetItems,
    onTargetGrams,
    precisionCount: predicted.length > 0 ? onTargetItems / predicted.length : null,
    precisionGrams: predictedGrams > 0 ? onTargetGrams / predictedGrams : null,
    pairGramApes,
    totalMassError: ingredientGrams > 0 ? Math.abs(predictedGrams - ingredientGrams) / ingredientGrams : null,
    massRatio: ingredientGrams > 0 ? predictedGrams / ingredientGrams : null,
    pairs,
  };
}

async function fetchSample(dir: string, count: number): Promise<void> {
  await mkdir(`${dir}/metadata`, { recursive: true });
  await mkdir(`${dir}/images`, { recursive: true });

  const metadataFiles = ['dish_metadata_cafe1.csv', 'dish_metadata_cafe2.csv', 'ingredients_metadata.csv'];
  for (const file of metadataFiles) {
    const path = `${dir}/metadata/${file}`;
    if (!(await exists(path))) await writeFile(path, await downloadText(`${DATASET}/metadata/${file}`));
  }

  const overheadPath = `${dir}/metadata/overhead_dish_ids.json`;
  let overhead: string[];
  if (await exists(overheadPath)) {
    overhead = JSON.parse(await readFile(overheadPath, 'utf8')) as string[];
  } else {
    overhead = [];
    let pageToken: string | undefined;
    for (;;) {
      const query = new URLSearchParams({
        prefix: 'nutrition5k_dataset/imagery/realsense_overhead/',
        delimiter: '/',
        maxResults: '1000',
        ...(pageToken ? { pageToken } : {}),
      });
      const page = await (
        await fetch(`https://storage.googleapis.com/storage/v1/b/nutrition5k_dataset/o?${query}`)
      ).json() as { prefixes?: string[]; nextPageToken?: string };
      overhead.push(...(page.prefixes ?? []).map((p) => p.replace(/\/$/, '').split('/').pop() as string));
      pageToken = page.nextPageToken;
      if (!pageToken) break;
    }
    await writeFile(overheadPath, JSON.stringify(overhead));
  }

  const dishes = new Map<string, string[]>();
  for (const file of ['dish_metadata_cafe1.csv', 'dish_metadata_cafe2.csv']) {
    const csv = await readFile(`${dir}/metadata/${file}`, 'utf8');
    for (const line of csv.split('\n')) {
      if (!line.startsWith('dish_')) continue;
      const row = parseCsvLine(line);
      dishes.set(row[0]!, row);
    }
  }

  const ingredientCount = (row: string[]): number => (row.length - 6) / INGREDIENT_FIELDS;
  const stratumOf = (row: string[]): { name: string; min: number; max: number } | undefined =>
    STRATA.find((s) => ingredientCount(row) >= s.min && ingredientCount(row) <= s.max);
  const strataMembers = STRATA.map(() => [] as string[][]);
  for (const dishId of overhead) {
    const row = dishes.get(dishId);
    if (!row) continue;
    if (!(Number(row[1]) >= MIN_KCAL && Number(row[2]) >= MIN_MASS_G)) continue;
    const stratum = stratumOf(row);
    if (!stratum) continue;
    strataMembers[STRATA.indexOf(stratum)]!.push(row);
  }

  const perStratum = Math.max(1, Math.round(count / STRATA.length));
  const selected: string[][] = [];
  STRATA.forEach((_, s) => {
    const members = strataMembers[s]!.sort((a, b) => a[0]!.localeCompare(b[0]!));
    const k = Math.min(perStratum, members.length);
    for (let i = 0; i < k; i++) {
      const index = k === 1 ? 0 : Math.round((i * (members.length - 1)) / (k - 1));
      selected.push(members[index]!);
    }
  });

  const sample: Sample[] = [];
  for (const row of selected) {
    const [dishId, kcal, massG, fatG, carbG, proteinG] = row as [string, string, string, string, string, string];
    const numIng = ingredientCount(row);
    const ingredients: Ingredient[] = [];
    for (let i = 0; i < numIng; i++) {
      const [name, gramsG, ikcal] = row.slice(7 + i * INGREDIENT_FIELDS, 10 + i * INGREDIENT_FIELDS) as [string, string, string];
      ingredients.push({ name, gramsG: Number(gramsG), kcal: Number(ikcal) });
    }
    const imagePath = `${dir}/images/${dishId}.jpg`;
    if (!(await exists(imagePath))) {
      const png = await downloadBinary(`${DATASET}/imagery/realsense_overhead/${dishId}/rgb.png`);
      const rawPath = `${dir}/images/${dishId}.png`;
      await writeFile(rawPath, png);
      const width = pngWidth(png);
      await runCommand('sips', [
        '-s', 'format', 'jpeg', '-s', 'formatOptions', String(JPEG_QUALITY),
        ...(width > UPLOAD_WIDTH ? ['--resampleWidth', String(UPLOAD_WIDTH)] : []),
        rawPath, '--out', imagePath,
      ]);
      await rm(rawPath);
    }
    const { width, height } = jpegSize(new Uint8Array(await readFile(imagePath)));
    sample.push({
      dishId,
      image: imagePath,
      width,
      height,
      stratum: stratumOf(row)!.name,
      truth: { kcal: Number(kcal), massG: Number(massG), fatG: Number(fatG), carbG: Number(carbG), proteinG: Number(proteinG) },
      ingredients,
    });
  }

  await writeFile(`${dir}/manifest.json`, JSON.stringify(sample, null, 2));
  const strata: Record<string, number> = {};
  for (const s of sample) strata[s.stratum] = (strata[s.stratum] ?? 0) + 1;
  console.log(`fetched ${sample.length} plates into ${dir}`);
  for (const [name, n] of Object.entries(strata)) console.log(`  ${name}: ${n}`);
}

function classifyCall(text: string | null): { jsonOk: boolean; schemaOk: boolean; schemaIssue: string | null } {
  if (text === null) return { jsonOk: false, schemaOk: false, schemaIssue: 'no text' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(text));
  } catch {
    return { jsonOk: false, schemaOk: false, schemaIssue: 'not JSON' };
  }
  const result = VlmOutputSchema.safeParse(parsed);
  if (result.success) return { jsonOk: true, schemaOk: true, schemaIssue: null };
  const issue = result.error.issues[0];
  return { jsonOk: true, schemaOk: false, schemaIssue: issue ? `${issue.path.join('.') || '<root>'}: ${issue.message}` : 'schema' };
}

type Seam = { impl: (url: string, init?: RequestInit) => Promise<Response> };

interface Usage {
  text: string | null;
  neurons: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  finishReason: string | null;
  /** An error object the provider carried inside a 200. */
  error: string | null;
}

/** The text, token counts and cost fields of one response body. */
function readBody(provider: Provider, body: Record<string, any>): Usage {
  if (provider === 'gemini') {
    const candidate = body.candidates?.[0] ?? {};
    const part = candidate.content?.parts?.[0];
    const blocked = candidate.finishReason && candidate.finishReason !== 'STOP' ? `finishReason ${candidate.finishReason}` : null;
    // The quota id and the retry delay of a 429 tell a per-minute limit from the daily one.
    const details: any[] = Array.isArray(body.error?.details) ? body.error.details : [];
    const quotaIds = details.flatMap((d) => (Array.isArray(d.violations) ? d.violations : [])).map((v) => v.quotaId ?? v.quotaMetric).filter(Boolean);
    const retryDelay = details.map((d) => d.retryDelay).find((v) => typeof v === 'string');
    const extra = [quotaIds.join(','), retryDelay ? `retryDelay ${retryDelay}` : ''].filter(Boolean).join('; ');
    return {
      text: typeof part?.text === 'string' ? part.text : null,
      neurons: null,
      promptTokens: body.usageMetadata?.promptTokenCount ?? null,
      completionTokens: body.usageMetadata?.candidatesTokenCount ?? null,
      finishReason: candidate.finishReason ?? null,
      error: body.error ? [String(body.error.message ?? 'error'), extra].filter(Boolean).join(' | ') : blocked,
    };
  }
  if (provider === 'openrouter') {
    const choice = body.choices?.[0] ?? {};
    const content = choice.message?.content;
    return {
      text: typeof content === 'string' ? content : null,
      neurons: null,
      promptTokens: body.usage?.prompt_tokens ?? null,
      completionTokens: body.usage?.completion_tokens ?? null,
      finishReason: choice.finish_reason ?? null,
      error: body.error ? String(body.error.message ?? body.error.code ?? 'error') : null,
    };
  }
  const result = body.result ?? {};
  const choice = result.choices?.[0] ?? {};
  const content = choice.message?.content;
  return {
    text: typeof content === 'string'
      ? content
      : typeof result.response === 'string'
      ? result.response
      : result.response !== undefined
      ? JSON.stringify(result.response)
      : null,
    neurons: result.usage?.neurons ?? null,
    promptTokens: result.usage?.prompt_tokens ?? null,
    completionTokens: result.usage?.completion_tokens ?? null,
    finishReason: choice.finish_reason ?? null,
    error: body.success === false
      ? String((body.errors ?? []).map((e: { message?: string }) => e.message ?? '').join('; ') || 'unsuccessful')
      : null,
  };
}

const SECRET_KEYS = ['CLOUDFLARE_API_TOKEN', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'CLOUDFLARE_ACCOUNT_ID'] as const;

/** Replaces every credential value that appears in a string, so a provider that echoes one never gets it stored. */
function redact(text: string): string {
  let out = text;
  for (const key of SECRET_KEYS) {
    const value = process.env[key];
    if (value && value.length >= 8) out = out.split(value).join('***');
  }
  return out.slice(0, 400);
}

function emptyCall(
  provider: Provider,
  model: string,
  at: string,
  latencyMs: number,
  http: number | null,
  error: string | null,
  rateLimit: CallRecord['rateLimit'] = null,
): CallRecord {
  return {
    provider,
    model,
    at,
    latencyMs: Math.round(latencyMs),
    http,
    neurons: null,
    promptTokens: null,
    completionTokens: null,
    finishReason: null,
    error,
    rateLimit,
    text: null,
    jsonOk: false,
    schemaOk: false,
    schemaIssue: error ?? 'http error',
  };
}

function rateLimitOf(headers: Headers): CallRecord['rateLimit'] {
  const limit = headers.get('x-ratelimit-limit');
  const remaining = headers.get('x-ratelimit-remaining');
  const reset = headers.get('x-ratelimit-reset');
  if (limit === null && remaining === null && reset === null) return null;
  return { ...(limit !== null ? { limit } : {}), ...(remaining !== null ? { remaining } : {}), ...(reset !== null ? { reset } : {}) };
}

// Wraps the provider's fetch seam: every call is timed to the last byte of the
// body and its usage recorded. Request headers are never read.
function recorder(provider: Provider, model: string, seam: Seam): { calls: CallRecord[]; restore(): void } {
  const calls: CallRecord[] = [];
  const original = seam.impl;
  seam.impl = async (url, init) => {
    const at = new Date().toISOString();
    const started = performance.now();
    let response: Response;
    try {
      response = await original(url, init);
    } catch (error) {
      calls.push(emptyCall(provider, model, at, performance.now() - started, null, redact(String(error))));
      throw error;
    }
    const bodyText = await response.text();
    const latencyMs = performance.now() - started;
    const rateLimit = rateLimitOf(response.headers);
    if (!response.ok) {
      let message = '';
      try {
        message = readBody(provider, JSON.parse(bodyText)).error ?? '';
      } catch {
        // a non-JSON error body: the status alone names the failure
      }
      calls.push(emptyCall(provider, model, at, latencyMs, response.status, redact(message || `HTTP ${response.status}`), rateLimit));
      return new Response(bodyText, { status: response.status, headers: response.headers });
    }
    let body: Record<string, any> = {};
    try {
      body = JSON.parse(bodyText);
    } catch {
      // a non-JSON body is reported as a call without text
    }
    const usage = readBody(provider, body);
    calls.push({
      provider,
      model,
      at,
      latencyMs: Math.round(latencyMs),
      http: response.status,
      neurons: usage.neurons,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      finishReason: usage.finishReason,
      error: usage.error ? redact(usage.error) : null,
      rateLimit,
      text: usage.text,
      ...classifyCall(usage.text),
    });
    return new Response(bodyText, { status: response.status, headers: response.headers });
  };
  return {
    calls,
    restore: () => {
      seam.impl = original;
    },
  };
}

interface Quota {
  /** The provider refused for the day (or an unknown time): park it. */
  park: boolean;
  /** A short limit (per minute): wait and try the same task again. */
  waitMs: number;
  detail: string;
}

/** Reads a 429: a reset inside ten minutes, a short retry delay, or a message that names a per-minute limit is short; anything else parks the provider. */
export function readQuota(call: CallRecord, now: number): Quota {
  const reset = Date.parse(call.rateLimit?.reset ?? '');
  const message = call.error ?? '';
  if (Number.isFinite(reset) && reset - now < 10 * 60_000) {
    return { park: false, waitMs: Math.max(5_000, reset - now + 5_000), detail: `rate limit resets ${call.rateLimit?.reset}` };
  }
  const delay = /retryDelay (\d+(?:\.\d+)?)s/.exec(message);
  if (delay && Number(delay[1]) <= 60) {
    return { park: false, waitMs: Number(delay[1]) * 1_000 + 5_000, detail: `retry delay ${delay[1]} s` };
  }
  if (/per minute|a minute|requests\/min|rpm|PerMinute/i.test(message)) {
    return { park: false, waitMs: 70_000, detail: 'per-minute limit' };
  }
  return { park: true, waitMs: 0, detail: `quota: ${message || `HTTP ${call.http}`}${reset ? ` (reset ${call.rateLimit?.reset})` : ''}` };
}

/** The next wake point after now, as a UTC timestamp. */
export function nextWake(now: number): number {
  const local = new Date(now + ICT_OFFSET_MS);
  for (const day of [0, 1]) {
    for (const [hour, minute] of WAKE_POINTS_ICT) {
      const at = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + day, hour, minute) - ICT_OFFSET_MS;
      if (at > now + 60_000) return at;
    }
  }
  return now + 12 * 3_600_000;
}

async function analyzeWith(spec: (typeof SPECS)[ModelKey], input: { kind: 'photo'; imageBase64: string }): Promise<unknown> {
  if (spec.provider === 'cloudflare') return new CloudflareProvider().analyze(input, 'tier1');
  if (spec.provider === 'openrouter') return new OpenRouterProvider().analyze(input, 'tier1');
  return new GeminiProvider().analyze(input, 'tier1');
}

interface Attempt {
  record: Omit<RunRecord, 'match'>;
  quota: Quota | null;
}

async function attempt(model: ModelKey, repeat: number, sample: Sample, imageBase64: string, grounding: Grounding): Promise<Attempt> {
  const spec = SPECS[model];
  // The production settings: schema-constrained decoding, no retry on an invalid reply.
  if (spec.provider === 'cloudflare') {
    process.env['CLOUDFLARE_VLM_MODEL'] = spec.model;
    process.env['CLOUDFLARE_VLM_ESCALATION_MODEL'] = spec.model;
    process.env['CLOUDFLARE_VLM_JSON_MODE'] = 'schema';
    process.env['CLOUDFLARE_VLM_RETRY_INVALID'] = '0';
    process.env['CLOUDFLARE_VLM_TIMEOUT_MS'] = String(OBSERVED_TIMEOUT_MS);
  } else if (spec.provider === 'openrouter') {
    process.env['OPENROUTER_MODEL'] = spec.model;
    process.env['OPENROUTER_ESCALATION_MODEL'] = spec.model;
    process.env['OPENROUTER_TIMEOUT_MS'] = String(OBSERVED_TIMEOUT_MS);
    delete process.env['OPENROUTER_DATA_COLLECTION'];
  } else {
    process.env['GEMINI_MODEL'] = spec.model;
  }

  const seam: Seam = spec.provider === 'cloudflare' ? cloudflareFetch : spec.provider === 'openrouter' ? openRouterFetch : geminiFetch;
  const recording = recorder(spec.provider, spec.model, seam);
  const started = performance.now();
  const at = new Date().toISOString();
  let output: VlmOutput | null = null;
  let error: string | null = null;
  let raw: unknown = undefined;
  try {
    raw = await analyzeWith(spec, { kind: 'photo', imageBase64 });
  } catch (caught) {
    error = `upstream: ${caught instanceof Error ? caught.message : String(caught)}`;
  } finally {
    recording.restore();
  }
  const calls = recording.calls;
  const last = calls[calls.length - 1];
  // A quota refusal is not a measurement of the model: it leaves no record. OpenRouter also carries
  // its 429 inside a 200, and Workers AI answers a spent day with an error, not always a 429.
  const quota = last && (last.http === 429 || (last.error !== null && /quota|rate.?limit|\b429\b|neurons? (?:limit|exceed)/i.test(last.error)))
    ? readQuota(last, Date.now())
    : null;
  if (quota) return { record: blankRecord(model, repeat, sample, at, calls), quota };
  if (error === null) {
    const parsed = VlmOutputSchema.safeParse(raw);
    if (parsed.success) output = parsed.data;
    else {
      const issue = parsed.error.issues[0];
      error = `schema: ${issue ? `${issue.path.join('.')}: ${issue.message}` : 'invalid'}`;
    }
  }
  const latencyMs = Math.round(performance.now() - started);
  const grounded = output ? groundOutput(output, grounding) : { items: [], est: null, ungrounded: 0 };
  return {
    quota: null,
    record: {
      dishId: sample.dishId,
      model,
      repeat,
      at,
      calls,
      latencyMs,
      neurons: calls.reduce((sum, c) => sum + (c.neurons ?? 0), 0),
      ok: output !== null,
      error,
      output,
      escalation: output ? chooseTier(output) : null,
      ...grounded,
    },
  };
}

function blankRecord(model: ModelKey, repeat: number, sample: Sample, at: string, calls: CallRecord[]): Omit<RunRecord, 'match'> {
  return {
    dishId: sample.dishId,
    model,
    repeat,
    at,
    calls,
    latencyMs: 0,
    neurons: 0,
    ok: false,
    error: 'quota',
    output: null,
    escalation: null,
    items: [],
    est: null,
    ungrounded: 0,
  };
}

async function loadResults(out: string): Promise<Results> {
  if (!(await exists(out))) return { generatedAt: new Date().toISOString(), sample: null, groundingSelfCheck: null, records: [] };
  return JSON.parse(await readFile(out, 'utf8')) as Results;
}

async function saveResults(out: string, results: Results): Promise<void> {
  results.generatedAt = new Date().toISOString();
  await writeFile(`${out}.tmp`, JSON.stringify(results, null, 2));
  await rename(`${out}.tmp`, out);
}

const keyOf = (dishId: string, model: ModelKey, repeat: number): string => `${dishId}|${model}|${repeat}`;

async function selfCheck(dir: string): Promise<void> {
  let checked = 0;
  const assert = (condition: boolean, message: string): void => {
    if (!condition) fail(`selfcheck: ${message}`);
    checked++;
  };

  assert(sameFood('scrambled eggs', 'eggs'), 'scrambled eggs and eggs share a food word');
  assert(sameFood('roasted potatoes', 'potatoes'), 'a preparation word does not hide the food');
  assert(!sameFood('mixed greens', 'strawberries'), 'different foods do not match');
  assert(!sameFood('sauce', 'chicken'), 'a label without a food word matches nothing');
  assert(!sameFood('roasted', 'steamed'), 'preparation words alone carry no food identity');
  const output: VlmOutput = {
    isFood: true,
    items: [
      { label: 'scrambled eggs', grams: 100, gramsBasis: 'estimated', confidence: 0.9 },
      { label: 'roasted potatoes', grams: 200, gramsBasis: 'estimated', confidence: 0.9 },
      { label: 'sushi roll', grams: 150, gramsBasis: 'estimated', confidence: 0.5 },
    ],
    scanConfidence: 0.8,
  };
  // 100 g eggs at 2 kcal/g = 200 kcal, 100 g potatoes at 1 kcal/g = 100 kcal, 0 g salt.
  const match = matchOutput(output, [
    { name: 'eggs', gramsG: 100, kcal: 200 },
    { name: 'potatoes', gramsG: 100, kcal: 100 },
    { name: 'salt', gramsG: 0, kcal: 0 },
  ]);
  assert(match.ingredients === 2, 'a sub-gram garnish leaves the denominators');
  assert(match.recallCount === 1, 'both visible ingredients are found');
  assert(match.recallKcal === 1, 'all kcal come from found ingredients');
  assert(match.matchedKcal === 300, 'matched kcal sums the found ingredients');
  assert(match.precisionCount === 2 / 3, 'the hallucinated sushi roll is off target');
  assert(match.precisionGrams === 300 / 450, 'off-target grams are the sushi roll alone');
  assert(match.pairGramApes.length === 2 && match.pairGramApes[0] === 0 && match.pairGramApes[1] === 100, 'gram error uses exclusive pairs');
  assert(match.totalMassError === 1.25, 'total mass error is |450 - 200| / 200');
  assert(match.massRatio === 2.25, 'mass ratio is 450 / 200');
  const empty = matchOutput({ isFood: false, items: [], scanConfidence: 0.9 }, [{ name: 'eggs', gramsG: 100, kcal: 200 }]);
  assert(empty.recallKcal === 0 && empty.precisionCount === null, 'a plate read as not food has zero recall and no precision');

  const quota = readQuota(
    { ...emptyCall('openrouter', 'm', new Date().toISOString(), 10, 429, 'Rate limit exceeded: free-models requests per minute.'), rateLimit: null },
    Date.now(),
  );
  assert(!quota.park && quota.waitMs === 70_000, 'a per-minute 429 waits a minute');
  const daily = readQuota(
    { ...emptyCall('openrouter', 'm', new Date().toISOString(), 10, 429, 'Free-api-users quota exceeded.'), rateLimit: null },
    Date.now(),
  );
  assert(daily.park, 'a daily 429 parks the provider');
  const soon = new Date(Date.now() + 60_000).toISOString();
  const resetSoon = readQuota(
    { ...emptyCall('openrouter', 'm', new Date().toISOString(), 10, 429, 'limited'), rateLimit: { reset: soon } },
    Date.now(),
  );
  assert(!resetSoon.park && resetSoon.waitMs >= 60_000, 'a reset inside ten minutes is short');
  const minute = readQuota(
    { ...emptyCall('gemini', 'm', new Date().toISOString(), 10, 429, 'You exceeded your current quota | GenerateRequestsPerMinutePerProject; retryDelay 17s'), rateLimit: null },
    Date.now(),
  );
  assert(!minute.park && minute.waitMs === 22_000, 'a Gemini retry delay under a minute is short');
  const geminiDay = readQuota(
    { ...emptyCall('gemini', 'm', new Date().toISOString(), 10, 429, 'You exceeded your current quota | generate_content_free_tier_requests'), rateLimit: null },
    Date.now(),
  );
  assert(geminiDay.park, 'a Gemini daily quota parks the provider');

  const groundedRun: RunRecord = {
    dishId: 'dish_1',
    model: 'gemma',
    repeat: 2,
    at: '2026-12-06T04:00:00.000Z',
    latencyMs: 1502,
    neurons: 6.25,
    ok: true,
    error: null,
    escalation: 'tier1',
    ungrounded: 0,
    output: { isFood: true, items: [{ label: 'eggs', grams: 100, gramsBasis: 'estimated', confidence: 0.9 }], scanConfidence: 0.9 },
    calls: [
      {
        provider: 'cloudflare',
        model: '@cf/google/gemma-4-26b-a4b-it',
        at: '2026-12-06T04:00:00.000Z',
        latencyMs: 1500,
        http: 200,
        neurons: 6.25,
        promptTokens: 370,
        completionTokens: 80,
        finishReason: 'stop',
        error: null,
        rateLimit: null,
        text: '{"isFood":true}',
        jsonOk: true,
        schemaOk: true,
        schemaIssue: null,
      },
    ],
    items: [
      {
        label: 'eggs',
        grams: 100,
        confidence: 0.9,
        matched: 'eggs',
        per100g: { kcal: 143, fatG: 9.5, carbG: 0.7, proteinG: 12.6 },
        kcal: 143,
        proteinG: 12.6,
        fatG: 9.5,
        carbG: 0.7,
      },
    ],
    est: { kcal: 143, proteinG: 12.6, fatG: 9.5, carbG: 0.7 },
    match: {
      ingredients: 1,
      ingredientGrams: 100,
      ingredientKcal: 150,
      matchedIngredients: 1,
      matchedGrams: 100,
      matchedKcal: 150,
      recallCount: 1,
      recallGrams: 1,
      recallKcal: 1,
      predictedItems: 1,
      predictedGrams: 100,
      onTargetItems: 1,
      onTargetGrams: 100,
      precisionCount: 1,
      precisionGrams: 1,
      pairGramApes: [0, 12.3456],
      totalMassError: 0,
      massRatio: 1,
      pairs: [],
    },
  };
  const row = exportRow(groundedRun).split('\t');
  assert(row.length === EXPORT_COLUMNS.length, 'an export row has one cell per column');
  const cell = (name: (typeof EXPORT_COLUMNS)[number]): string => row[EXPORT_COLUMNS.indexOf(name)] ?? '';
  assert(cell('model') === 'gemma' && cell('dishId') === 'dish_1' && cell('repeat') === '2', 'an export row names the run');
  assert(cell('ok') === '1' && cell('error') === '', 'a successful run reads ok=1 and no error');
  assert(cell('latencyMs') === '1500' && cell('http') === '200', 'the exported latency is the first call\'s');
  assert(cell('neurons') === '6.25' && cell('promptTokens') === '370' && cell('completionTokens') === '80', 'usage is exported as measured');
  assert(cell('calls') === '1' && cell('jsonOk') === '1' && cell('schemaOk') === '1' && cell('schemaIssue') === '', 'the validity columns of the first call are exported');
  assert(cell('recallKcal') === '1' && cell('recallGrams') === '1' && cell('recallCount') === '1', 'recall is exported');
  assert(cell('pairGramApes') === '0;12.346' && cell('totalMassError') === '0' && cell('massRatio') === '1', 'gram errors keep three decimals');
  assert(cell('itemCount') === '1' && cell('ungrounded') === '0' && cell('estKcal') === '143' && cell('escalation') === 'tier1', 'items and kcal are exported');
  assert(cell('estProteinG') === '12.6' && cell('estFatG') === '9.5' && cell('estCarbG') === '0.7', 'the estimated macros are exported');
  assert(exportRow(groundedRun).indexOf('{"isFood"') === -1, 'the raw reply text is not exported');
  const failedRow = exportRow({ ...groundedRun, ok: false, error: 'upstream: no answer', output: null, items: [], est: null, match: null, escalation: null, neurons: 0, calls: [{ ...groundedRun.calls[0]!, http: null, neurons: null, promptTokens: null, completionTokens: null, jsonOk: false, schemaOk: false }] }).split('\t');
  const failedCell = (name: (typeof EXPORT_COLUMNS)[number]): string => failedRow[EXPORT_COLUMNS.indexOf(name)] ?? '';
  assert(failedCell('ok') === '0' && failedCell('error') === 'upstream: no answer', 'a failed run reads ok=0 with its error');
  assert(failedCell('http') === '' && failedCell('neurons') === '' && failedCell('recallKcal') === '' && failedCell('estKcal') === '', 'what a failed run never measured is an empty cell');
  assert(failedCell('calls') === '1' && failedCell('jsonOk') === '0' && failedCell('schemaOk') === '0', 'a failed run still counts its call and reads as invalid');
  const refused = exportRow({ ...groundedRun, calls: [{ ...groundedRun.calls[0]!, jsonOk: true, schemaOk: false, schemaIssue: 'items.0.grams: too_small' }] }).split('\t');
  assert(refused[EXPORT_COLUMNS.indexOf('schemaIssue')] === 'items.0.grams: too_small', 'the schema issue of a refused reply is exported');

  // 2026-12-06 04:00 UTC is 11:00 in Vietnam: the next wake point is 15:25 that day.
  const wake = nextWake(Date.UTC(2026, 11, 6, 4, 0));
  assert(wake === Date.UTC(2026, 11, 6, 8, 25), 'next wake after 11:00 Vietnam time is 15:25 (08:25 UTC)');
  const wakeLate = nextWake(Date.UTC(2026, 11, 6, 9, 0));
  assert(wakeLate === Date.UTC(2026, 11, 7, 0, 25), 'next wake after 16:00 Vietnam time is 07:25 next day (00:25 UTC)');

  if (dir) {
    const grounding = new Grounding(await readFile(`${dir}/metadata/ingredients_metadata.csv`, 'utf8'));
    const hit = grounding.resolve('scrambled eggs');
    assert(hit !== null && hit.name.toLowerCase() === 'scrambled eggs', 'the dataset table grounds its own ingredient name');
  }
  console.log(`selfcheck: ${checked} assertions passed`);
}

async function runEval(dir: string, out: string, models: ModelKey[], repeats: number, limit: number, maxHours: number, doneFile: string): Promise<void> {
  const manifest = JSON.parse(await readFile(`${dir}/manifest.json`, 'utf8')) as Sample[];
  const sample = limit > 0 ? manifest.slice(0, limit) : manifest;
  const grounding = new Grounding(await readFile(`${dir}/metadata/ingredients_metadata.csv`, 'utf8'));
  const results = await loadResults(out);

  if (!results.sample) {
    const strata: Record<string, number> = {};
    for (const s of manifest) strata[s.stratum] = (strata[s.stratum] ?? 0) + 1;
    results.sample = { count: manifest.length, strata };
  }
  if (!results.groundingSelfCheck) {
    // The dataset's own ingredient names must all ground and rebuild the
    // printed dish kcal; otherwise the matcher, not the model, is the error.
    let matched = 0;
    let total = 0;
    let maxErr = 0;
    for (const s of manifest) {
      let kcal = 0;
      for (const ing of s.ingredients) {
        total++;
        const hit = grounding.resolve(ing.name);
        if (!hit) continue;
        matched++;
        kcal += hit.perGram.kcal * ing.gramsG;
      }
      maxErr = Math.max(maxErr, (Math.abs(kcal - s.truth.kcal) / s.truth.kcal) * 100);
    }
    results.groundingSelfCheck = { matched, total, maxKcalReconstructionErrorPct: Math.round(maxErr * 100) / 100 };
  }

  for (const model of models) {
    if (!SPECS[model]) fail(`unknown model ${model}`);
    const spec = SPECS[model];
    const needed = spec.provider === 'cloudflare' ? ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'] : [`${spec.provider.toUpperCase()}_API_KEY`];
    if (needed.some((key) => !process.env[key])) fail(`--models=${model} needs ${needed.join(' and ')}`);
  }

  // Repeat-major, then plate, then model: every provider sees the same plates in the same order,
  // and the calls of one invocation alternate between providers, so drift favors none.
  const tasks: Array<{ sample: Sample; model: ModelKey; repeat: number }> = [];
  for (let repeat = 1; repeat <= repeats; repeat++) {
    for (const plate of sample) {
      for (const model of models) tasks.push({ sample: plate, model, repeat });
    }
  }
  const has = (task: { sample: Sample; model: ModelKey; repeat: number }): boolean =>
    results.records.some((r) => keyOf(r.dishId, r.model, r.repeat) === keyOf(task.sample.dishId, task.model, task.repeat));
  const images = new Map<string, Promise<string>>();
  const imageOf = (plate: Sample): Promise<string> => {
    let pending = images.get(plate.dishId);
    if (!pending) {
      pending = readFile(plate.image).then((bytes) => bytes.toString('base64'));
      images.set(plate.dishId, pending);
    }
    return pending;
  };

  const parkUntil = new Map<Provider, number>();
  const lastStart = new Map<Provider, number>();
  const deadline = Date.now() + maxHours * 3_600_000;
  log(`run: ${tasks.length} tasks (${sample.length} plates x ${models.length} models x ${repeats} repeats), ${results.records.length} records already present, deadline ${new Date(deadline).toISOString()}`);
  for (;;) {
    let made = 0;
    for (const task of tasks) {
      if (has(task)) continue;
      const spec = SPECS[task.model];
      const parked = parkUntil.get(spec.provider) ?? 0;
      if (parked > Date.now()) continue;
      parkUntil.delete(spec.provider);
      const gap = spec.minGapMs - (Date.now() - (lastStart.get(spec.provider) ?? 0));
      if (gap > 0) await new Promise((resolve) => setTimeout(resolve, gap));
      lastStart.set(spec.provider, Date.now());

      let attemptResult: Attempt | null = null;
      for (let tries = 0; ; tries++) {
        attemptResult = await attempt(task.model, task.repeat, task.sample, await imageOf(task.sample), grounding);
        if (!attemptResult.quota || attemptResult.quota.park || tries >= 3) break;
        log(`${task.sample.dishId} ${task.model} r${task.repeat}: ${attemptResult.quota.detail}; waiting ${Math.round(attemptResult.quota.waitMs / 1000)} s`);
        await new Promise((resolve) => setTimeout(resolve, attemptResult.quota.waitMs));
      }
      const { record, quota } = attemptResult;
      if (quota?.park) {
        parkUntil.set(spec.provider, nextWake(Date.now()));
        log(`${spec.provider} parked until ${new Date(parkUntil.get(spec.provider)!).toISOString()}: ${quota.detail}`);
        continue;
      }
      record.match = record.output ? matchOutput(record.output, task.sample.ingredients) : null;
      results.records = results.records.filter((r) => keyOf(r.dishId, r.model, r.repeat) !== keyOf(record.dishId, record.model, record.repeat));
      results.records.push(record);
      made++;
      await saveResults(out, results);
      const done = results.records.filter((r) => r.model === task.model).length;
      const total = sample.length * repeats;
      log(
        `${task.sample.dishId} ${task.model} r${task.repeat} [${done}/${total}]: ${record.ok ? 'ok' : 'FAIL'} ${record.latencyMs} ms, ${
          record.neurons.toFixed(1)
        } neurons${record.match?.recallKcal !== null && record.match?.recallKcal !== undefined ? `, kcal recall ${(record.match.recallKcal * 100).toFixed(0)}%` : ''}${
          record.error ? ` (${record.error})` : ''
        }`,
      );
    }
    const remaining = tasks.filter((task) => !has(task)).length;
    if (remaining === 0) break;
    const blocked = [...parkUntil.values()].filter((until) => until > Date.now());
    if (made === 0 && blocked.length === 0) fail(`no progress possible: ${remaining} tasks remain and no provider is parked`);
    if (made === 0) {
      if (Math.min(...blocked) > deadline) break;
      const until = Math.min(...blocked);
      log(`all remaining providers parked (${remaining} tasks left); sleeping until ${new Date(until).toISOString()}`);
      await new Promise((resolve) => setTimeout(resolve, until - Date.now()));
      parkUntil.clear();
    }
  }

  const remaining = tasks.filter((task) => !has(task)).length;
  if (remaining === 0) {
    if (doneFile) await writeFile(doneFile, `${new Date().toISOString()} complete: ${tasks.length} records in ${out}\n`);
    log(`complete: ${tasks.length} records in ${out}`);
    return;
  }
  fail(`stopped with ${remaining} of ${tasks.length} tasks undone (deadline ${new Date(deadline).toISOString()})`);
}

async function reground(resultsPath: string, dir: string): Promise<void> {
  const grounding = new Grounding(await readFile(`${dir}/metadata/ingredients_metadata.csv`, 'utf8'));
  const manifest = dir ? (JSON.parse(await readFile(`${dir}/manifest.json`, 'utf8')) as Sample[]) : [];
  const results = await loadResults(resultsPath);
  let changed = 0;
  results.records = results.records.map((record) => {
    if (!record.output) return record;
    const plate = manifest.find((s) => s.dishId === record.dishId) ?? results.plates?.find((s) => s.dishId === record.dishId);
    const next = { ...groundOutput(record.output, grounding), match: plate ? matchOutput(record.output, plate.ingredients) : null };
    const before = JSON.stringify([record.items, record.est, record.ungrounded, record.match]);
    if (JSON.stringify([next.items, next.est, next.ungrounded, next.match]) !== before) changed++;
    return { ...record, ...next };
  });
  await saveResults(resultsPath, results);
  console.log(`regrounded ${results.records.length} records, ${changed} changed`);
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (index - lower);
}

function mean(values: number[]): number {
  return values.length === 0 ? NaN : values.reduce((s, v) => s + v, 0) / values.length;
}

function pct(n: number, d: number): string {
  return d === 0 ? 'n/a' : `${((n / d) * 100).toFixed(0)}%`;
}

function f1(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : 'n/a';
}

function f2s(value: number): string {
  return Number.isFinite(value) ? (value / 1000).toFixed(2) : 'n/a';
}

/** Mean and standard deviation of an empty list are NaN, so an incomplete model never passes by accident. */
function meanSd(values: number[]): { mean: number; sd: number } {
  const m = mean(values);
  return { mean: m, sd: values.length > 1 ? Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1)) : NaN };
}

/**
 * One paired one-sided 95% test per metric: the difference is computed inside each (plate, repeat)
 * pair, so plate difficulty cancels. `candidate` is not worse when
 * mean(candidate - baseline) >= -1.645 x SE(difference).
 */
export function pairedNonInferiority(candidate: number[], baseline: number[]): { pairs: number; difference: number; se: number; limit: number; notWorse: boolean } {
  const pairs = candidate.length;
  const diffs = candidate.map((c, i) => c - (baseline[i] ?? NaN));
  const { mean: difference, sd } = meanSd(diffs);
  const se = pairs > 1 ? sd / Math.sqrt(pairs) : NaN;
  const limit = -1.645 * se;
  return { pairs, difference, se, limit, notWorse: Number.isFinite(limit) ? difference >= limit : false };
}

function report(resultsPaths: string[], dir: string): void {
  if (resultsPaths.length === 0) fail('missing --results');
  const loaded = resultsPaths.map((path) => JSON.parse(readFileSync(path, 'utf8')) as Results);
  const results: Results = {
    generatedAt: loaded.map((file) => file.generatedAt).sort().pop() ?? '',
    plates: loaded.find((file) => file.plates)?.plates,
    sample: loaded.find((file) => file.sample)?.sample ?? null,
    groundingSelfCheck: loaded.find((file) => file.groundingSelfCheck)?.groundingSelfCheck ?? null,
    records: loaded.flatMap((file) => file.records),
  };
  const manifest: Sample[] = results.plates ??
    (dir ? JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')) as Sample[] : fail('report needs --dir when the results file has no plates'));
  const truthOf = (dishId: string): Sample['truth'] => manifest.find((s) => s.dishId === dishId)!.truth;
  const modelKeys = Object.keys(SPECS).filter((model) => results.records.some((r) => r.model === model)) as ModelKey[];
  const records = results.records;

  console.log(`# VLM evaluation: ${records.length} records from ${resultsPaths.length} file(s), latest record file generated ${results.generatedAt}`);
  console.log(`sample: ${results.sample?.count} plates ${JSON.stringify(results.sample?.strata)}`);
  console.log(
    `grounding self-check: ${results.groundingSelfCheck?.matched}/${results.groundingSelfCheck?.total} ingredients matched, max kcal rebuild error ${results.groundingSelfCheck?.maxKcalReconstructionErrorPct}%`,
  );
  for (const model of modelKeys) {
    const times = records.filter((r) => r.model === model).map((r) => r.at).sort();
    console.log(`- ${model} (${SPECS[model].model}): ${times.length} records, ${times[0]} to ${times[times.length - 1]}`);
  }

  console.log('\n## JSON validity');
  console.log('| model | runs | first attempt JSON | first attempt schema-valid | schema-valid output | upstream failures |');
  console.log('|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    const rs = records.filter((r) => r.model === model);
    const first = rs.map((r) => r.calls[0]).filter((c): c is CallRecord => c !== undefined);
    console.log(
      `| ${model} | ${rs.length} | ${pct(first.filter((c) => c.jsonOk).length, rs.length)} | ${pct(first.filter((c) => c.schemaOk).length, rs.length)} | ${
        pct(rs.filter((r) => r.ok).length, rs.length)
      } | ${rs.filter((r) => r.error?.startsWith('upstream')).length} |`,
    );
  }

  console.log('\n## Failure reasons (runs whose output is not schema-valid)');
  const reasons = new Map<string, number>();
  for (const r of records) {
    if (r.ok) continue;
    const key = `${r.model}: ${r.error ?? (r.calls[0] ? r.calls[0].schemaIssue ?? 'unknown' : 'no call')}`;
    reasons.set(key, (reasons.get(key) ?? 0) + 1);
  }
  if (reasons.size === 0) console.log('- none');
  for (const [key, n] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) console.log(`- ${key} x${n}`);

  console.log('\n## Recall of the weighed ingredients (every run; a run with no output counts as 0)');
  console.log('| model | runs | ingredient recall by kcal (mean) | by grams | by count | item grams on target | runs with no item |');
  console.log('|---|---|---|---|---|---|---|');
  // A failed run found nothing: it enters the mean as 0, it is not dropped.
  const runValue = (r: RunRecord, pick: (m: MatchStats) => number | null): number => (r.output && r.match ? pick(r.match) ?? 0 : 0);
  for (const model of modelKeys) {
    const rs = records.filter((r) => r.model === model);
    const withPrediction = rs.filter((r) => r.match && r.match.predictedGrams > 0);
    const onTarget = withPrediction.length > 0
      ? withPrediction.reduce((s, r) => s + r.match!.onTargetGrams, 0) / withPrediction.reduce((s, r) => s + r.match!.predictedGrams, 0)
      : NaN;
    console.log(
      `| ${model} | ${rs.length} | ${f1(mean(rs.map((r) => runValue(r, (m) => m.recallKcal))) * 100)}% | ${
        f1(mean(rs.map((r) => runValue(r, (m) => m.recallGrams))) * 100)
      }% | ${f1(mean(rs.map((r) => runValue(r, (m) => m.recallCount))) * 100)}% | ${f1(onTarget * 100)}% | ${
        rs.filter((r) => r.output && r.output.items.length === 0).length
      } |`,
    );
  }

  console.log('\n## Grams (runs with a schema-valid output)');
  console.log('| model | runs | item gram error, exclusive pairs (median APE, n) | total mass error (median) | predicted / true mass (mean of run ratios) |');
  console.log('|---|---|---|---|---|');
  for (const model of modelKeys) {
    const rs = records.filter((r) => r.model === model && r.match && r.output);
    const apes = rs.flatMap((r) => r.match!.pairGramApes);
    console.log(
      `| ${model} | ${rs.length} | ${f1(percentile(apes, 0.5))}% (n=${apes.length}) | ${f1(percentile(rs.map((r) => r.match!.totalMassError ?? NaN).filter(Number.isFinite), 0.5) * 100)}% | ${
        f1(mean(rs.map((r) => r.match!.massRatio ?? NaN).filter(Number.isFinite)))
      } |`,
    );
  }

  console.log(`\n## Latency (uncapped, to the last byte of the body; ${OBSERVED_TIMEOUT_MS / 1000} s observation cap${records.some((r) => r.model === 'gemini') ? ', the gemini adapter keeps its own 15 s cap' : ''})`);
  console.log(`| model | runs | p50 | p95 | max | over ${PRODUCTION_TIMEOUT_MS / 1000} s (production timeout) | calls without a response |`);
  console.log('|---|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    const first = records.filter((r) => r.model === model).map((r) => r.calls[0]).filter((c): c is CallRecord => c !== undefined);
    const latencies = first.map((c) => c.latencyMs);
    console.log(
      `| ${model} | ${latencies.length} | ${f2s(percentile(latencies, 0.5))} s | ${f2s(percentile(latencies, 0.95))} s | ${f2s(Math.max(...latencies))} s | ${
        pct(latencies.filter((v) => v > PRODUCTION_TIMEOUT_MS).length, latencies.length)
      } | ${first.filter((c) => c.http === null).length} |`,
    );
  }

  console.log('\n## Cost per call');
  console.log('| model | calls | neurons per call (mean) | neurons p95 | prompt tokens (mean) | completion tokens (mean) | plates per day on the free budget |');
  console.log('|---|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    const calls = records.filter((r) => r.model === model).flatMap((r) => r.calls);
    const neurons = calls.map((c) => c.neurons).filter((v): v is number => v !== null);
    const budget = model === 'nemotron' ? '50 requests' : model === 'gemini' ? '20 requests' : '10,000 neurons';
    console.log(
      `| ${model} | ${calls.length} | ${f1(mean(neurons))} | ${f1(percentile(neurons, 0.95))} | ${f1(mean(calls.map((c) => c.promptTokens).filter((v): v is number => v !== null)))} | ${
        f1(mean(calls.map((c) => c.completionTokens).filter((v): v is number => v !== null)))
      } | ${model === 'gemma' || model === 'qwen' ? (mean(neurons) > 0 ? Math.floor(10_000 / mean(neurons)) : 'n/a') : budget} |`,
    );
  }

  console.log('\n## Kcal and macro error vs Nutrition5k truth (schema-valid runs with every item grounded on the dataset table)');
  console.log('| model | runs | kcal MAPE | kcal median APE | kcal MAE | within 20% | within 50% | protein median APE | fat median APE | carb median APE | ungrounded item share |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    const ok = records.filter((r) => r.model === model && r.ok);
    const usable = ok.filter((r) => r.est && r.ungrounded === 0);
    const pairs = usable.map((r) => ({ est: r.est!, truth: truthOf(r.dishId) }));
    const ape = (key: keyof Sample['truth']): number[] =>
      pairs.filter((p) => p.truth[key] > 0).map((p) => (Math.abs(p.est[key as keyof typeof p.est] - p.truth[key]) / p.truth[key]) * 100);
    const kcalErrs = ape('kcal');
    const kcalAbs = pairs.map((p) => Math.abs(p.est.kcal - p.truth.kcal));
    console.log(
      `| ${model} | ${usable.length} | ${f1(mean(kcalErrs))}% | ${f1(percentile(kcalErrs, 0.5))}% | ${f1(mean(kcalAbs))} kcal | ${
        pct(kcalErrs.filter((v) => v <= 20).length, kcalErrs.length)
      } | ${pct(kcalErrs.filter((v) => v <= 50).length, kcalErrs.length)} | ${f1(percentile(ape('proteinG'), 0.5))}% | ${
        f1(percentile(ape('fatG'), 0.5))
      }% | ${f1(percentile(ape('carbG'), 0.5))}% | ${pct(ok.reduce((s, r) => s + r.ungrounded, 0), ok.reduce((s, r) => s + r.items.length, 0))} |`,
    );
  }

  console.log('\n## Gate: gemma against nemotron (the rule was fixed before any data was collected)');
  const byKey = (model: ModelKey): Map<string, RunRecord> => new Map(records.filter((r) => r.model === model).map((r) => [keyOf(r.dishId, r.model, r.repeat), r]));
  const gemma = byKey('gemma');
  const nemotron = byKey('nemotron');
  const pairs = [...gemma.keys()]
    .map((key) => ({ key, other: key.replace('|gemma|', '|nemotron|') }))
    .filter(({ other }) => nemotron.has(other));
  const g = (pick: (r: RunRecord) => number): number[] => pairs.map(({ key }) => pick(gemma.get(key)!));
  const n = (pick: (r: RunRecord) => number): number[] => pairs.map(({ other }) => pick(nemotron.get(other)!));
  const valid = (r: RunRecord): number => (r.ok ? 1 : 0);
  const recall = (r: RunRecord): number => r.match?.recallKcal ?? 0;
  const expected = (results.sample?.count ?? manifest.length) * Math.max(0, ...records.map((r) => r.repeat));
  if (pairs.length === 0) {
    console.log('no paired runs yet.');
  } else {
    const tests = [
      ['schema-valid output', pairedNonInferiority(g(valid), n(valid)), mean(g(valid)), mean(n(valid))],
      ['ingredient recall by kcal', pairedNonInferiority(g(recall), n(recall)), mean(g(recall)), mean(n(recall))],
    ] as const;
    console.log('| metric | paired runs | gemma mean | nemotron mean | difference | lower limit (95%, one-sided) | gemma not worse |');
    console.log('|---|---|---|---|---|---|---|');
    for (const [name, test, gemmaMean, nemotronMean] of tests) {
      console.log(
        `| ${name} | ${test.pairs} | ${f1(gemmaMean * 100)}% | ${f1(nemotronMean * 100)}% | ${f1(test.difference * 100)} pp | ${
          f1(test.limit * 100)
        } pp | ${test.notWorse ? 'yes' : 'no'} |`,
      );
    }
    console.log(
      pairs.length >= expected && expected > 0
        ? 'verdict: complete sample; the gate decides on the two rows above (both must read yes).'
        : `verdict: incomplete (${pairs.length} of ${expected} paired runs); no decision yet.`,
    );
  }
}

const EXPORT_COLUMNS = [
  'model',
  'dishId',
  'repeat',
  'at',
  'ok',
  'error',
  'calls',
  'latencyMs',
  'http',
  'neurons',
  'promptTokens',
  'completionTokens',
  'jsonOk',
  'schemaOk',
  'schemaIssue',
  'recallKcal',
  'recallGrams',
  'recallCount',
  'onTargetGrams',
  'predictedGrams',
  'pairGramApes',
  'totalMassError',
  'massRatio',
  'itemCount',
  'ungrounded',
  'estKcal',
  'estProteinG',
  'estFatG',
  'estCarbG',
  'escalation',
] as const;

function exportCell(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(Math.round(value * 1000) / 1000);
}

/**
 * One run as a tab separated line: every figure the report's tables read, and no reply text and no
 * food label. A full results file is megabytes of model output; this is small enough to commit.
 */
export function exportRow(record: RunRecord): string {
  const first = record.calls[0];
  const match = record.match;
  return [
    record.model,
    record.dishId,
    String(record.repeat),
    record.at,
    record.ok ? '1' : '0',
    (record.error ?? '').replace(/[\t\n\r]+/g, ' '),
    String(record.calls.length),
    first ? String(first.latencyMs) : '',
    first?.http === null || first?.http === undefined ? '' : String(first.http),
    exportCell(first?.neurons),
    exportCell(first?.promptTokens),
    exportCell(first?.completionTokens),
    first?.jsonOk ? '1' : '0',
    first?.schemaOk ? '1' : '0',
    (first?.schemaIssue ?? '').replace(/[\t\n\r]+/g, ' '),
    exportCell(match?.recallKcal),
    exportCell(match?.recallGrams),
    exportCell(match?.recallCount),
    match ? String(match.onTargetGrams) : '',
    match ? String(match.predictedGrams) : '',
    (match?.pairGramApes ?? []).map(exportCell).join(';'),
    exportCell(match?.totalMassError),
    exportCell(match?.massRatio),
    String(record.items.length),
    String(record.ungrounded),
    exportCell(record.est?.kcal),
    exportCell(record.est?.proteinG),
    exportCell(record.est?.fatG),
    exportCell(record.est?.carbG),
    record.escalation ?? '',
  ].join('\t');
}

async function exportTsv(resultsPaths: string[], out: string): Promise<void> {
  if (resultsPaths.length === 0) fail('missing --results');
  const records = (await Promise.all(resultsPaths.map(async (path) => (await loadResults(path)).records))).flat();
  await writeFile(out, `${[EXPORT_COLUMNS.join('\t'), ...records.map(exportRow)].join('\n')}\n`);
  console.log(`exported ${records.length} runs to ${out}`);
}

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command === 'fetch') {
    await fetchSample(arg('dir'), Number(arg('count', '40')));
  } else if (command === 'run') {
    await runEval(
      arg('dir'),
      arg('out'),
      arg('models', 'gemma,qwen,nemotron,gemini').split(',') as ModelKey[],
      Number(arg('repeats', '3')),
      Number(arg('limit', '0')),
      Number(arg('max-hours', '150')),
      arg('done-file', ''),
    );
  } else if (command === 'reground') {
    await reground(arg('out'), arg('dir', ''));
  } else if (command === 'report') {
    report(listArg('results'), arg('dir', ''));
  } else if (command === 'export') {
    await exportTsv(listArg('results'), arg('out'));
  } else if (command === 'selfcheck') {
    await selfCheck(arg('dir', ''));
  } else {
    fail('usage: vlm-eval.ts <fetch|run|reground|report|export|selfcheck> ...');
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
