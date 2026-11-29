/**
 * Spike harness — Cloudflare Workers AI as the scan VLM.
 * Report: docs/rn-migration/spike-vlm-cloudflare.md
 *
 *   fetch    download a deterministic Nutrition5k overhead sample (CC BY 4.0) and
 *            convert each plate to a JPEG no wider than 1024 px (the upload size
 *            of apps/mobile/src/features/scan/scanCapture.ts). macOS only (sips).
 *   run      push every image through the CloudflareProvider adapter (the real
 *            seam in apps/api/src/vlm/cloudflare.ts) in each JSON mode, ground the
 *            labels offline, compute kcal with the canonical arithmetic, and
 *            append one record per plate to the results file. Re-running skips
 *            records that already exist.
 *   reground re-run only the offline grounding over the stored model outputs
 *            (no network): the matcher can be improved without spending neurons.
 *   report   print the summary tables from a results file (no network).
 *
 * --models=gemini pushes the same plates through the existing GeminiProvider
 * (GEMINI_API_KEY, tier-1 model gemini-3.5-flash-lite) so the same tables get
 * a Gemini column.
 *
 * Credentials arrive from the environment (CLOUDFLARE_ACCOUNT_ID,
 * CLOUDFLARE_API_TOKEN); `op run --env-file=<file>` is the intended source.
 * The harness never stores request headers or the account id.
 *
 * Grounding here is NOT the production FDC cascade: labels are matched against
 * the dataset's own per-gram USDA table (ingredients_metadata.csv), so the kcal
 * error isolates the model's item identification and gram estimate.
 *
 * Run from the repository root after `npm ci`:
 *   npx tsx scripts/rn/spike-vlm-cloudflare.ts fetch --dir <images-dir> [--count 40]
 *   op run --env-file=<env> -- npx tsx scripts/rn/spike-vlm-cloudflare.ts run --dir <images-dir> --out <results.json> [--models gemma,scout] [--limit 1] [--force]
 *   npx tsx scripts/rn/spike-vlm-cloudflare.ts reground --dir <images-dir> --out <results.json>
 *   npx tsx scripts/rn/spike-vlm-cloudflare.ts report --results <results.json> [--dir <images-dir>]
 */

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';

import { VlmOutputSchema, type VlmOutput } from '../../packages/api-contract/src/index';
import { roundKcal, roundMacro, sumItemKcal } from '../../packages/core/src/arithmetic';
import { chooseTier } from '../../apps/api/src/routing';
import { CloudflareProvider, cloudflareFetch, extractJsonText } from '../../apps/api/src/vlm/cloudflare';
import { GeminiProvider, geminiFetch } from '../../apps/api/src/vlm/gemini';

const runCommand = promisify(execFile);

const DATASET = 'https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset';
const UPLOAD_WIDTH = 1024;
const JPEG_QUALITY = 70;

const MODELS = {
  gemma: { provider: 'cloudflare', model: '@cf/google/gemma-4-26b-a4b-it' },
  scout: { provider: 'cloudflare', model: '@cf/meta/llama-4-scout-17b-16e-instruct' },
  gemini: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
} as const;
type ModelKey = keyof typeof MODELS;
type Provider = (typeof MODELS)[ModelKey]['provider'];
type Mode = 'schema' | 'prompt';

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
  model: string;
  latencyMs: number;
  http: number | null;
  neurons: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  finishReason: string | null;
  errorCode: number | null;
  error: string | null;
  text: string | null;
  jsonOk: boolean;
  schemaOk: boolean;
  schemaIssue: string | null;
  parsed: unknown;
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

interface RunRecord {
  dishId: string;
  model: ModelKey;
  mode: Mode;
  calls: CallRecord[];
  latencyMs: number;
  neurons: number;
  ok: boolean;
  error: string | null;
  output: VlmOutput | null;
  escalation: 'tier1' | 'tier2' | null;
  items: GroundedItem[];
  est: { kcal: number; proteinG: number; fatG: number; carbG: number } | null;
  ungrounded: number;
}

interface Results {
  generatedAt: string;
  /** Present in the committed copy, so `report` needs no image directory. */
  plates?: Sample[];
  sample: { count: number; strata: Record<string, number> } | null;
  groundingSelfCheck: { matched: number; total: number; maxKcalReconstructionErrorPct: number } | null;
  records: RunRecord[];
}

function fail(message: string): never {
  console.error(`FAIL: ${message}`);
  process.exit(1);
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

// ---------------------------------------------------------------- grounding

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

// ------------------------------------------------------------------- fetch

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

// --------------------------------------------------------------------- run

function classifyCall(text: string | null): { jsonOk: boolean; schemaOk: boolean; schemaIssue: string | null; parsed: unknown } {
  if (text === null) return { jsonOk: false, schemaOk: false, schemaIssue: 'no text', parsed: undefined };
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(text));
  } catch {
    return { jsonOk: false, schemaOk: false, schemaIssue: 'not JSON', parsed: undefined };
  }
  const result = VlmOutputSchema.safeParse(parsed);
  if (result.success) return { jsonOk: true, schemaOk: true, schemaIssue: null, parsed };
  const issue = result.error.issues[0];
  return {
    jsonOk: true,
    schemaOk: false,
    schemaIssue: issue ? `${issue.path.join('.') || '<root>'}: ${issue.message}` : 'schema',
    parsed,
  };
}

type Seam = { impl: (url: string, init?: RequestInit) => Promise<Response> };

interface Usage {
  text: string | null;
  neurons: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  finishReason: string | null;
}

/** The text and token counts of one Workers AI or Gemini response body. */
function readBody(provider: Provider, body: Record<string, any>): Usage {
  if (provider === 'gemini') {
    const candidate = body.candidates?.[0] ?? {};
    const part = candidate.content?.parts?.[0];
    return {
      text: typeof part?.text === 'string' ? part.text : null,
      neurons: null,
      promptTokens: body.usageMetadata?.promptTokenCount ?? null,
      completionTokens: body.usageMetadata?.candidatesTokenCount ?? null,
      finishReason: candidate.finishReason ?? null,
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
  };
}

function emptyCall(model: string, latencyMs: number, http: number | null, error: string | null, errorCode: number | null = null): CallRecord {
  return {
    model,
    latencyMs: Math.round(latencyMs),
    http,
    neurons: null,
    promptTokens: null,
    completionTokens: null,
    finishReason: null,
    errorCode,
    error,
    text: null,
    jsonOk: false,
    schemaOk: false,
    schemaIssue: error ?? 'http error',
    parsed: undefined,
  };
}

// Wraps the provider's fetch seam: every call is timed to the last byte of the
// body and its usage recorded. Request headers are never read.
function recorder(model: ModelKey, seam: Seam): { calls: CallRecord[]; restore(): void } {
  const calls: CallRecord[] = [];
  const provider: Provider = MODELS[model].provider;
  const original = seam.impl;
  seam.impl = async (url, init) => {
    const started = performance.now();
    let response: Response;
    try {
      response = await original(url, init);
    } catch (error) {
      calls.push(emptyCall(MODELS[model].model, performance.now() - started, null, String(error)));
      throw error;
    }
    const bodyText = await response.text();
    const latencyMs = performance.now() - started;
    if (!response.ok) {
      let errorCode: number | null = null;
      try {
        errorCode = JSON.parse(bodyText).errors?.[0]?.code ?? null;
      } catch {
        // a non-JSON error body still counts as a failed call
      }
      calls.push(emptyCall(MODELS[model].model, latencyMs, response.status, null, errorCode));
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
      model: MODELS[model].model,
      latencyMs: Math.round(latencyMs),
      http: response.status,
      neurons: usage.neurons,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      finishReason: usage.finishReason,
      errorCode: null,
      error: null,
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

async function runOne(sample: Sample, model: ModelKey, mode: Mode, grounding: Grounding): Promise<RunRecord> {
  const spec = MODELS[model];
  if (spec.provider === 'cloudflare') process.env['CLOUDFLARE_VLM_MODEL'] = spec.model;
  else process.env['GEMINI_MODEL'] = spec.model;
  process.env['CLOUDFLARE_VLM_JSON_MODE'] = mode;
  // The prompt mode is the documented fallback: one retry on an invalid reply.
  process.env['CLOUDFLARE_VLM_RETRY_INVALID'] = mode === 'prompt' ? '1' : '0';
  // Observe the uncapped latency; the report applies the production timeout.
  process.env['CLOUDFLARE_VLM_TIMEOUT_MS'] = '60000';

  const imageBase64 = Buffer.from(await readFile(sample.image)).toString('base64');
  const recording = recorder(model, spec.provider === 'gemini' ? geminiFetch : cloudflareFetch);
  const started = performance.now();
  let output: VlmOutput | null = null;
  let error: string | null = null;
  try {
    const input = { kind: 'photo' as const, imageBase64 };
    const raw = spec.provider === 'gemini'
      ? await new GeminiProvider().analyze(input, 'tier1')
      : await new CloudflareProvider().analyze(input, 'tier1');
    const parsed = VlmOutputSchema.safeParse(raw);
    if (parsed.success) output = parsed.data;
    else {
      const issue = parsed.error.issues[0];
      error = `schema: ${issue ? `${issue.path.join('.')}: ${issue.message}` : 'invalid'}`;
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    recording.restore();
  }
  const latencyMs = Math.round(performance.now() - started);
  const neurons = recording.calls.reduce((sum, c) => sum + (c.neurons ?? 0), 0);

  return {
    dishId: sample.dishId,
    model,
    mode,
    calls: recording.calls,
    latencyMs,
    neurons,
    ok: output !== null,
    error,
    output,
    escalation: output ? chooseTier(output) : null,
    ...(output ? groundOutput(output, grounding) : { items: [], est: null, ungrounded: 0 }),
  };
}

async function loadResults(out: string): Promise<Results> {
  if (!(await exists(out))) return { generatedAt: new Date().toISOString(), sample: null, groundingSelfCheck: null, records: [] };
  return JSON.parse(await readFile(out, 'utf8')) as Results;
}

async function runSpike(dir: string, out: string, models: ModelKey[], modes: Mode[], limit: number): Promise<void> {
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

  if (models.includes('gemini') && !process.env['GEMINI_API_KEY']) {
    fail('--models=gemini needs GEMINI_API_KEY (the harness never reads a key from anywhere else)');
  }
  const force = hasFlag('force');
  for (const s of sample) {
    for (const model of models) {
      // GeminiProvider always sends its responseSchema; there is no prompt-only mode.
      const modelModes: Mode[] = MODELS[model].provider === 'gemini' ? ['schema'] : modes;
      for (const mode of modelModes) {
        const key = (r: RunRecord) => `${r.dishId}|${r.model}|${r.mode}`;
        const at = results.records.findIndex((r) => key(r) === `${s.dishId}|${model}|${mode}`);
        if (at !== -1 && !force) continue;
        const record = await runOne(s, model, mode, grounding);
        if (at !== -1) results.records[at] = record;
        else results.records.push(record);
        results.generatedAt = new Date().toISOString();
        await writeFile(out, JSON.stringify(results, null, 2));
        console.log(
          `${s.dishId} ${model}/${mode}: ${record.ok ? 'ok' : 'FAIL'} ${record.latencyMs} ms ${
            record.neurons.toFixed(1)
          } neurons${record.error ? ` (${record.error})` : ''}`,
        );
      }
    }
  }
}

async function reground(resultsPath: string, dir: string): Promise<void> {
  const grounding = new Grounding(await readFile(`${dir}/metadata/ingredients_metadata.csv`, 'utf8'));
  const results = await loadResults(resultsPath);
  let changed = 0;
  results.records = results.records.map((record) => {
    if (!record.output) return record;
    const next = groundOutput(record.output, grounding);
    const before = JSON.stringify([record.items, record.est, record.ungrounded]);
    if (JSON.stringify([next.items, next.est, next.ungrounded]) !== before) changed++;
    return { ...record, ...next };
  });
  await writeFile(resultsPath, JSON.stringify(results, null, 2));
  console.log(`regrounded ${results.records.length} records, ${changed} changed`);
}

// ----------------------------------------------------------------- report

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

function report(resultsPath: string, dir: string): void {
  const results = JSON.parse(readFileSync(resultsPath, 'utf8')) as Results;
  const manifest: Sample[] = results.plates ??
    (dir ? JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')) as Sample[] : fail('report needs --dir when the results file has no plates'));
  const records = results.records;
  const truthOf = (dishId: string): Sample['truth'] => manifest.find((s) => s.dishId === dishId)!.truth;
  const modelKeys = Object.keys(MODELS) as ModelKey[];

  console.log(`# Cloudflare Workers AI spike — ${records.length} records, generated ${results.generatedAt}`);
  console.log(`sample: ${results.sample?.count} plates ${JSON.stringify(results.sample?.strata)}`);
  console.log(
    `grounding self-check: ${results.groundingSelfCheck?.matched}/${results.groundingSelfCheck?.total} ingredients matched, max kcal rebuild error ${results.groundingSelfCheck?.maxKcalReconstructionErrorPct}%`,
  );

  console.log('\n## JSON validity');
  console.log('| model | mode | plates | first attempt JSON | first attempt schema-valid | final schema-valid | retries used |');
  console.log('|---|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    for (const mode of ['schema', 'prompt'] as Mode[]) {
      const rs = records.filter((r) => r.model === model && r.mode === mode);
      if (rs.length === 0) continue;
      const first = rs.map((r) => r.calls[0]).filter((c): c is CallRecord => c !== undefined);
      console.log(
        `| ${model} | ${mode} | ${rs.length} | ${pct(first.filter((c) => c.jsonOk).length, rs.length)} | ${
          pct(first.filter((c) => c.schemaOk).length, rs.length)
        } | ${pct(rs.filter((r) => r.ok).length, rs.length)} | ${rs.filter((r) => r.calls.length > 1).length} |`,
      );
    }
  }

  console.log('\n## Failure reasons (first attempts that are not schema-valid)');
  const reasons = new Map<string, number>();
  for (const r of records) {
    const c = r.calls[0];
    if (!c || c.schemaOk) continue;
    const key = `${r.model}/${r.mode}: ${c.schemaIssue ?? 'unknown'}`;
    reasons.set(key, (reasons.get(key) ?? 0) + 1);
  }
  for (const [key, n] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) console.log(`- ${key} ×${n}`);

  console.log('\n## Latency (ms, uncapped)');
  console.log('| model | mode | p50 first attempt | p95 first attempt | max | p50 per plate (with retries) | p95 per plate | >5 s | >15 s (production timeout) |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    for (const mode of ['schema', 'prompt'] as Mode[]) {
      const rs = records.filter((r) => r.model === model && r.mode === mode);
      if (rs.length === 0) continue;
      const first = rs.map((r) => r.calls[0]?.latencyMs).filter((v): v is number => v !== undefined);
      const plate = rs.map((r) => r.latencyMs);
      console.log(
        `| ${model} | ${mode} | ${f1(percentile(first, 0.5))} | ${f1(percentile(first, 0.95))} | ${f1(Math.max(...first))} | ${
          f1(percentile(plate, 0.5))
        } | ${f1(percentile(plate, 0.95))} | ${pct(plate.filter((v) => v > 5000).length, plate.length)} | ${
          pct(plate.filter((v) => v > 15000).length, plate.length)
        } |`,
      );
    }
  }

  console.log('\n## Kcal / macro error vs Nutrition5k truth (schema-valid plates with every item grounded)');
  console.log('| model | mode | plates | kcal MAPE | kcal median APE | kcal MAE | within ±20% | within ±50% | protein median APE | fat median APE | carb median APE | ungrounded item share |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    for (const mode of ['schema', 'prompt'] as Mode[]) {
      const rs = records.filter((r) => r.model === model && r.mode === mode);
      if (rs.length === 0) continue;
      const ok = rs.filter((r) => r.ok);
      const usable = ok.filter((r) => r.est && r.ungrounded === 0);
      const totalItems = ok.reduce((s, r) => s + r.items.length, 0);
      const ungroundedItems = ok.reduce((s, r) => s + r.ungrounded, 0);
      const pairs = usable.map((r) => ({ est: r.est!, truth: truthOf(r.dishId) }));
      const ape = (key: keyof Sample['truth']): number[] =>
        pairs.filter((p) => p.truth[key] > 0).map((p) => (Math.abs(p.est[key as keyof typeof p.est] - p.truth[key]) / p.truth[key]) * 100);
      const kcalErrs = ape('kcal');
      const kcalAbs = pairs.map((p) => Math.abs(p.est.kcal - p.truth.kcal));
      console.log(
        `| ${model} | ${mode} | ${usable.length} | ${f1(mean(kcalErrs))}% | ${f1(percentile(kcalErrs, 0.5))}% | ${f1(mean(kcalAbs))} kcal | ${
          pct(kcalErrs.filter((v) => v <= 20).length, kcalErrs.length)
        } | ${pct(kcalErrs.filter((v) => v <= 50).length, kcalErrs.length)} | ${f1(percentile(ape('proteinG'), 0.5))}% | ${
          f1(percentile(ape('fatG'), 0.5))
        }% | ${f1(percentile(ape('carbG'), 0.5))}% | ${pct(ungroundedItems, totalItems)} |`,
      );
    }
  }

  console.log('\n## Kcal error by stratum');
  console.log('| model | mode | stratum | plates | kcal MAPE | median APE |');
  console.log('|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    for (const mode of ['schema', 'prompt'] as Mode[]) {
      const byStratum = new Map<string, number[]>();
      for (const r of records.filter((r) => r.model === model && r.mode === mode && r.ok && r.ungrounded === 0)) {
        if (!r.est) continue;
        const s = manifest.find((m) => m.dishId === r.dishId)!;
        const err = (Math.abs(r.est.kcal - s.truth.kcal) / s.truth.kcal) * 100;
        byStratum.set(s.stratum, [...(byStratum.get(s.stratum) ?? []), err]);
      }
      for (const [stratum, errs] of byStratum) {
        console.log(`| ${model} | ${mode} | ${stratum} | ${errs.length} | ${f1(mean(errs))}% | ${f1(percentile(errs, 0.5))}% |`);
      }
    }
  }

  console.log('\n## Neurons');
  console.log('| model | mode | calls | per call mean | per call p95 | per plate mean (with retries) | plates within 10,000/day | escalation to tier 2 |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const model of modelKeys) {
    for (const mode of ['schema', 'prompt'] as Mode[]) {
      const rs = records.filter((r) => r.model === model && r.mode === mode);
      if (rs.length === 0) continue;
      const calls = rs.flatMap((r) => r.calls).filter((c) => c.neurons !== null).map((c) => c.neurons!);
      const perPlate = rs.map((r) => r.neurons);
      console.log(
        `| ${model} | ${mode} | ${calls.length} | ${f1(mean(calls))} | ${f1(percentile(calls, 0.95))} | ${f1(mean(perPlate))} | ${
          Number.isFinite(mean(perPlate)) && mean(perPlate) > 0 ? Math.floor(10000 / mean(perPlate)) : 'n/a'
        } | ${pct(rs.filter((r) => r.escalation === 'tier2').length, rs.filter((r) => r.escalation !== null).length)} |`,
      );
    }
  }
}

// ------------------------------------------------------------------- main

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command === 'fetch') {
    await fetchSample(arg('dir'), Number(arg('count', '40')));
  } else if (command === 'run') {
    await runSpike(
      arg('dir'),
      arg('out'),
      arg('models', 'gemma,scout').split(',') as ModelKey[],
      arg('modes', 'schema,prompt').split(',') as Mode[],
      Number(arg('limit', '0')),
    );
  } else if (command === 'reground') {
    await reground(arg('out'), arg('dir'));
  } else if (command === 'report') {
    report(arg('results'), arg('dir', ''));
  } else {
    fail('usage: spike-vlm-cloudflare.ts <fetch|run|reground|report> …');
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
