import type { Per100g } from '@coachcal/api-contract';

/**
 * Picks the USDA generic row (Foundation / SR Legacy) that best stands for a plain food label
 * such as "white rice". FDC's own relevance order puts branded packages and processed forms
 * first ("WHITE RICE" dry at 333 kcal, "Rice, white, puffed", "Bread, potato"), and a meal on
 * a plate is almost always the cooked food, so the first hit overstates a cooked staple by up
 * to 2.5x. The rule, in order:
 *
 * 1. a row must contain every word of the label (state words such as "fried" aside);
 * 2. a row naming a processed form the label does not name (flour, dry, mix, cookies,
 *    babyfood, ...) is dropped;
 * 3. the label's own state words ("fried", "raw") narrow the rows when some match; with no
 *    state word, cooked rows win over raw ones when any exist;
 * 3b. within those, rows whose main item (USDA's name before the first comma) is the label's
 *    own food win over rows where it is only a part ("Butter, salted" over "Peanut butter");
 * 4. the row with the median kcal of what is left is returned (lower median), so one odd
 *    variant (glutinous rice, breaded tenders) does not set the number.
 *
 * Pure: no I/O, so the rule is unit-tested without the FDC seam.
 */

export interface GenericCandidate {
  description: string;
  per100g: Per100g;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'with', 'and', 'or', 'in', 'on', 'some', 'plain', 'serving',
  'bowl', 'plate', 'cup', 'piece', 'slice', 'portion',
]);

const COOKED_WORDS = new Set([
  'cooked', 'boiled', 'baked', 'roasted', 'grilled', 'steamed', 'fried', 'broiled', 'stewed',
  'braised', 'poached', 'scrambled', 'microwaved', 'sauteed', 'toasted', 'heated',
]);

const RAW_WORDS = new Set(['raw', 'fresh']);

/**
 * Forms that change kcal per 100 g a lot; a row naming one is dropped unless the label does.
 * Words are stemmed first, so "cookies" arrives as "cooky".
 */
const PROCESSED_WORDS = new Set([
  'babyfood', 'bread', 'breaded', 'candy', 'cereal', 'chip', 'cookie', 'cooky', 'cracker', 'dehydrated',
  'dried', 'dry', 'flour', 'juice', 'mix', 'oil', 'powder', 'puffed', 'restaurant', 'salad',
  'sauce', 'snack', 'soup', 'uncooked', 'unprepared', 'frozen', 'canned', 'dough', 'fast',
]);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    // USDA's cooking method "cooked, dry heat" is not the dry (uncooked) form of a food
    .replace(/\b(dry|moist) heat\b/g, 'heat')
    .split(/[^a-z]+/)
    .filter((word) => word.length > 0 && !STOPWORDS.has(word))
    .map(stem);
}

function stem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('oes')) return word.slice(0, -2);
  if (/(ss|us|is)$/.test(word)) return word;
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

export function pickGenericFood<T extends GenericCandidate>(
  label: string,
  rows: readonly T[],
): T | undefined {
  const labelWords = new Set(tokens(label));
  const stateWords = [...labelWords].filter((w) => COOKED_WORDS.has(w) || RAW_WORDS.has(w));
  const required = [...labelWords].filter((w) => !COOKED_WORDS.has(w) && !RAW_WORDS.has(w));
  if (required.length === 0) return undefined;

  const matching = rows
    .map((row) => ({
      row,
      words: new Set(tokens(row.description)),
      head: tokens(row.description.split(',')[0] ?? ''),
    }))
    .filter(({ words }) => required.every((w) => words.has(w)))
    .filter(({ words }) => ![...words].some((w) => PROCESSED_WORDS.has(w) && !labelWords.has(w)));
  if (matching.length === 0) return undefined;

  const isCooked = (words: Set<string>) => [...words].some((w) => COOKED_WORDS.has(w));
  let byStatePool = matching;
  const byState = matching.filter(({ words }) => stateWords.every((w) => words.has(w)));
  if (stateWords.length > 0 && byState.length > 0) {
    byStatePool = byState;
  } else if (!stateWords.some((w) => RAW_WORDS.has(w))) {
    const cooked = matching.filter(({ words }) => isCooked(words));
    if (cooked.length > 0) byStatePool = cooked;
  }
  const mainItem = byStatePool.filter(({ head }) => head.length > 0 && head.every((w) => labelWords.has(w)));
  const pool = mainItem.length > 0 ? mainItem : byStatePool;

  const sorted = [...pool].sort((a, b) => a.row.per100g.kcal - b.row.per100g.kcal);
  return sorted[Math.floor((sorted.length - 1) / 2)]?.row;
}
