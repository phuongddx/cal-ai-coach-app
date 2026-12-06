import {
  parseGroundedFood,
  UpstreamError,
  type GroundingResult,
} from '@coachcal/api-contract';
import { Per100gSchema, type Per100g } from '@coachcal/api-contract';
import { pickGenericFood } from './genericPick';
import { barcodeCacheKey, searchCacheKey, toEan13, toUpca } from './normalize';

/**
 * Cascade tier 1 — USDA FDC. Energy is mapped by preference 1008 → 2047 →
 * 2048 restricted to unitName KCAL: Foundation foods (the best data) carry
 * only the Atwater ids 2047/2048, so a 1008-only lookup silently zeroes
 * whole foods (research Pitfall 1). Barcode queries are tried in both
 * UPC-A and EAN-13 forms because raw EAN-13 strings miss Branded rows
 * whose gtinUpc is UPC-A (research Pitfall 2). All fetches flow through
 * the fdcFetch seam so tests stub one place.
 */

const FDC_SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const ENERGY_NUTRIENT_IDS = [1008, 2047, 2048] as const;
const MACRO_NUTRIENT_IDS = { proteinG: 1003, carbsG: 1005, fatG: 1004, fiberG: 1079 } as const;

export type FetchSeam = (url: string, init?: RequestInit) => Promise<Response>;
export const fdcFetch: { impl: FetchSeam } = { impl: (url, init) => fetch(url, init) };

export interface FdcNutrient {
  value: number;
  unitName?: string;
  nutrientId?: number;
  nutrient?: { id?: number };
}

export interface FdcFood {
  fdcId?: number;
  description?: string;
  dataType?: string;
  gtinUpc?: string | null;
  foodNutrients?: FdcNutrient[];
}

interface FdcSearchResponse {
  foods?: FdcFood[];
}

export function mapFdcNutrients(food: FdcFood): Per100g | null {
  let kcal: number | null = null;
  for (const id of ENERGY_NUTRIENT_IDS) {
    const nutrient = nutrientValue(food, id);
    if (nutrient && nutrient.unitName?.toUpperCase() === 'KCAL') {
      kcal = Math.round(nutrient.value);
      break;
    }
  }
  if (kcal === null) return null;
  const grams = (id: number) => nutrientValue(food, id)?.value ?? 0;
  const parsed = Per100gSchema.safeParse({
    kcal,
    proteinG: grams(MACRO_NUTRIENT_IDS.proteinG),
    carbsG: grams(MACRO_NUTRIENT_IDS.carbsG),
    fatG: grams(MACRO_NUTRIENT_IDS.fatG),
    fiberG: grams(MACRO_NUTRIENT_IDS.fiberG),
  });
  return parsed.success ? parsed.data : null;
}

function nutrientValue(food: FdcFood, id: number): FdcNutrient | undefined {
  return food.foodNutrients?.find((n) => (n.nutrientId ?? n.nutrient?.id) === id);
}

/** The search refused the query itself (HTTP 400), as opposed to failing: not an outage. */
class RejectedQueryError extends Error {
  constructor() {
    super('fdc search rejected the query');
    this.name = 'RejectedQueryError';
  }
}

function plainQuery(label: string): string {
  return label.replace(/[^a-z0-9 '&]+/gi, ' ').replace(/\s+/g, ' ').trim();
}

export async function resolveBarcode(barcode: string): Promise<GroundingResult> {
  const key = barcodeCacheKey(toEan13(barcode));
  const variants = barcodeVariants(barcode);
  for (const variant of variants) {
    let response: FdcSearchResponse;
    try {
      response = await fdcSearch({ query: variant, dataType: 'Branded' });
    } catch (error) {
      // A barcode is digits: a refused query is never about this label, and the next tier decides.
      if (error instanceof RejectedQueryError) return { kind: 'not_found' };
      throw error;
    }
    const match = findGtinMatch(response, variants);
    if (!match) continue;
    const per100g = mapFdcNutrients(match);
    if (!per100g) continue;
    const grounded = parseGroundedFood({ source: 'fdc', cacheKey: key, per100g });
    if (grounded) return grounded;
  }
  return { kind: 'not_found' };
}

/**
 * FDC parses a query with Lucene syntax, so a label that carries one of its special characters
 * ("arugula/leafy greens", "eggs (bacon)") is refused with a 400. Vision models write such labels
 * often (10 of 40 test plates on 2026-12-06). This is the label as written and, on a refusal, once
 * more with only words left. Null when the label stays refused or has nothing left to retry.
 */
async function searchLabel(label: string, params: Record<string, string>): Promise<FdcSearchResponse | null> {
  try {
    return await fdcSearch({ query: label, ...params });
  } catch (error) {
    if (!(error instanceof RejectedQueryError)) throw error;
  }
  const plain = plainQuery(label);
  if (plain === '' || plain === label) return null;
  // The label is meal content: the log names the refusal, never the label.
  console.warn('[grounding] fdc search refused a query (HTTP 400); searching once more without punctuation');
  try {
    return await fdcSearch({ query: plain, ...params });
  } catch (error) {
    if (!(error instanceof RejectedQueryError)) throw error;
    return null;
  }
}

export async function resolveSearch(label: string): Promise<GroundingResult> {
  const query = label.trim();
  // Plain USDA rows first: a plate holds the generic (usually cooked) food, and FDC's own
  // order puts dry branded packages ahead of it (genericPick.ts holds the rule).
  const generic = await searchLabel(query, { dataType: 'Foundation,SR Legacy', pageSize: '50' });
  const rows = (generic?.foods ?? []).flatMap((food) => {
    const per100g = mapFdcNutrients(food);
    return per100g && food.description ? [{ description: food.description, per100g }] : [];
  });
  const picked = pickGenericFood(query, rows);
  if (picked) {
    const grounded = parseGroundedFood({
      source: 'fdc',
      cacheKey: searchCacheKey(label),
      per100g: picked.per100g,
    });
    if (grounded) return grounded;
  }

  // No generic row names this food (a brand, a dish): the earlier first-hit rule.
  const response = (await searchLabel(query, { dataType: 'Foundation,SR Legacy,Branded' })) ?? { foods: [] };
  for (const food of response.foods ?? []) {
    const per100g = mapFdcNutrients(food);
    if (!per100g) continue;
    const grounded = parseGroundedFood({
      source: 'fdc',
      cacheKey: searchCacheKey(label),
      per100g,
    });
    if (grounded) return grounded;
  }
  return { kind: 'not_found' };
}

async function fdcSearch(params: Record<string, string>): Promise<FdcSearchResponse> {
  const search = new URLSearchParams({
    api_key: process.env.USDA_FDC_API_KEY ?? 'DEMO_KEY',
    ...params,
  });
  let response: Response;
  try {
    // A hung provider must not hold the request (and an already-claimed
    // scan credit) until the platform wall clock kills the function.
    response = await fdcFetch.impl(`${FDC_SEARCH_URL}?${search}`, {
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new UpstreamError('fdc search request failed');
  }
  if (response.status === 400) throw new RejectedQueryError();
  if (!response.ok) throw new UpstreamError('fdc search returned a non-OK status');
  let body: FdcSearchResponse;
  try {
    body = await response.json() as FdcSearchResponse;
  } catch {
    throw new UpstreamError('fdc search returned a non-JSON body');
  }
  return body;
}

function barcodeVariants(barcode: string): string[] {
  const variants: string[] = [];
  for (const toVariant of [toUpca, toEan13]) {
    try {
      variants.push(toVariant(barcode));
    } catch {
      // a length without that GTIN form simply contributes no variant
    }
  }
  return [...new Set(variants)];
}

function findGtinMatch(response: FdcSearchResponse, variants: string[]): FdcFood | undefined {
  const wanted = new Set(variants);
  return response.foods?.find((food) => {
    const gtin = food.gtinUpc?.replace(/\D/g, '');
    return gtin !== undefined && gtin !== '' && wanted.has(gtin);
  });
}
