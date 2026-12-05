import {
  parseGroundedFood,
  Per100gSchema,
  type GroundingResult,
  type Per100g,
} from '@coachcal/api-contract';
import { searchCacheKey } from './normalize';

/**
 * Cascade tier 3 — FatSecret Platform API (OAuth 2.0 client credentials, Basic edition, the
 * constant scope `basic`). It is the last tier of the search cascade, so it never throws
 * UpstreamError: a missing key, a refused token, a timeout, a 5xx, a FatSecret error code, a body
 * that is not JSON and a food without a per-100 g figure are all the typed miss, and the caller
 * answers 404 instead of 502. Every failure writes one warn line that names the status or the
 * error code and never the credentials, the token, the URL or the response body or message (the
 * message of error 21 carries the caller's IP).
 *
 * Without FATSECRET_CLIENT_ID and FATSECRET_CLIENT_SECRET the tier is a typed miss and makes no
 * request. FatSecret answers an error as `{ "error": { "code", "message" } }`, usually with HTTP
 * 200 (error 21, IP not whitelisted, included): the body is inspected for an `error` object on
 * EVERY response, whatever the status.
 * The IP whitelist is a deployment fact (docs/engineering/infrastructure.md,
 * docs/rn-migration/findings/U-109.md).
 */

const TOKEN_URL = 'https://oauth.fatsecret.com/connect/token';
const SEARCH_URL = 'https://platform.fatsecret.com/rest/foods/search/v1';
const SCOPE = 'basic';
const MAX_RESULTS = 5;
const REQUEST_TIMEOUT_MS = 5_000;
/** A token is renewed this long before `expires_in` runs out. */
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const INVALID_TOKEN_CODE = 13;

export type FetchSeam = (url: string, init?: RequestInit) => Promise<Response>;
export const fatsecretFetch: { impl: FetchSeam } = { impl: (url, init) => fetch(url, init) };

export interface FatSecretTierOptions {
  /** Defaults to process.env, read on every call. */
  env?: Record<string, string | undefined>;
  /** Milliseconds since the epoch; defaults to Date.now. */
  now?: () => number;
  /** Defaults to the fatsecretFetch seam, read on every call. */
  fetch?: FetchSeam;
}

export interface FatSecretTier {
  resolveBarcode(barcode: string): Promise<GroundingResult>;
  resolveSearch(label: string): Promise<GroundingResult>;
}

interface Credentials {
  id: string;
  secret: string;
}

interface CachedToken {
  /** The credentials the token was issued for: a change of either drops the cache. */
  identity: string;
  value: string;
  expiresAt: number;
}

interface FatSecretServing {
  metric_serving_amount?: unknown;
  metric_serving_unit?: unknown;
  calories?: unknown;
  carbohydrate?: unknown;
  protein?: unknown;
  fat?: unknown;
  fiber?: unknown;
}

interface FatSecretFood {
  food_description?: unknown;
  servings?: { serving?: FatSecretServing | FatSecretServing[] };
}

const NOT_FOUND: GroundingResult = { kind: 'not_found' };

export function createFatSecretTier(options: FatSecretTierOptions = {}): FatSecretTier {
  const readEnv = () => options.env ?? process.env;
  const now = options.now ?? Date.now;
  const send: FetchSeam = options.fetch ?? ((url, init) => fatsecretFetch.impl(url, init));

  let cached: CachedToken | null = null;
  let inFlight: { identity: string; promise: Promise<string | null> } | null = null;

  function credentials(): Credentials | null {
    const env = readEnv();
    const id = env.FATSECRET_CLIENT_ID;
    const secret = env.FATSECRET_CLIENT_SECRET;
    if (!id || !secret) return null;
    return { id, secret };
  }

  async function requestToken(creds: Credentials, identity: string): Promise<string | null> {
    let response: Response;
    try {
      response = await send(TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${creds.id}:${creds.secret}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ grant_type: 'client_credentials', scope: SCOPE }).toString(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      console.warn('fatsecret token request failed');
      return null;
    }
    let body: { access_token?: unknown; expires_in?: unknown };
    try {
      body = (await response.json()) as typeof body;
    } catch {
      console.warn(
        response.ok
          ? 'fatsecret token request returned a non-JSON body'
          : `fatsecret token request returned status ${response.status}`,
      );
      return null;
    }
    const code = errorCode(body);
    if (code !== null) {
      console.warn(`fatsecret token request returned error code ${code}`);
      return null;
    }
    if (!response.ok) {
      console.warn(`fatsecret token request returned status ${response.status}`);
      return null;
    }
    const expiresIn = Number(body.expires_in);
    if (typeof body.access_token !== 'string' || !body.access_token || !(expiresIn > 0)) {
      console.warn('fatsecret token request returned no usable token');
      return null;
    }
    cached = { identity, value: body.access_token, expiresAt: now() + expiresIn * 1000 };
    return body.access_token;
  }

  /** The cached token, or one request shared by every caller that asks while it is in flight. */
  function token(creds: Credentials): Promise<string | null> {
    const identity = `${creds.id}\n${creds.secret}`;
    if (cached?.identity === identity && now() + TOKEN_REFRESH_MARGIN_MS < cached.expiresAt) {
      return Promise.resolve(cached.value);
    }
    if (inFlight?.identity === identity) return inFlight.promise;
    const promise = requestToken(creds, identity).finally(() => {
      if (inFlight?.promise === promise) inFlight = null;
    });
    inFlight = { identity, promise };
    return promise;
  }

  /** The parsed body of one authorized GET, or null (already warned) for every failure. */
  async function authorizedGet(creds: Credentials, url: string): Promise<unknown | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const bearer = await token(creds);
      if (bearer === null) return null;
      let response: Response;
      try {
        response = await send(url, {
          headers: { Authorization: `Bearer ${bearer}` },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch {
        console.warn('fatsecret request failed');
        return null;
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        console.warn(
          response.ok
            ? 'fatsecret request returned a non-JSON body'
            : `fatsecret request returned status ${response.status}`,
        );
        return null;
      }
      const code = errorCode(body);
      if (code === null) {
        if (response.ok) return body;
        console.warn(`fatsecret request returned status ${response.status}`);
        return null;
      }
      if (code === INVALID_TOKEN_CODE && attempt === 0) {
        if (cached?.value === bearer) cached = null; // a concurrent caller may already hold a newer one
        continue;
      }
      console.warn(`fatsecret returned error code ${code}`);
      return null;
    }
    return null;
  }

  return {
    async resolveSearch(label) {
      const creds = credentials();
      const query = label.trim();
      if (!creds || !query) return NOT_FOUND;
      const params = new URLSearchParams({
        search_expression: query,
        max_results: String(MAX_RESULTS),
        format: 'json',
      });
      const body = await authorizedGet(creds, `${SEARCH_URL}?${params}`);
      if (body === null) return NOT_FOUND;
      for (const food of asArray(searchFoods(body) as FatSecretFood | FatSecretFood[] | undefined)) {
        const per100g = foodPer100g(food);
        if (!per100g) continue;
        const grounded = parseGroundedFood({
          source: 'fatsecret',
          cacheKey: searchCacheKey(label),
          per100g,
        });
        if (grounded) return grounded;
      }
      return NOT_FOUND;
    },

    /**
     * Always a typed miss, and never a request. FatSecret's barcode endpoints
     * (food.find_id_for_barcode v1 and v3) are "Premier Exclusive" with the OAuth scopes
     * `premier barcode`; the Basic edition cannot call them, so a request would only spend part of
     * the 5,000-calls-a-day limit to learn a refusal. Docs:
     * https://platform.fatsecret.com/docs/v3/food.find_id_for_barcode and
     * https://platform.fatsecret.com/api-editions (docs/rn-migration/findings/U-109.md).
     */
    async resolveBarcode(_barcode) {
      return NOT_FOUND;
    },
  };
}

/** The tier the cascade uses by default: process.env and the fatsecretFetch seam. */
const defaultTier = createFatSecretTier();

export const resolveBarcode = (barcode: string): Promise<GroundingResult> =>
  defaultTier.resolveBarcode(barcode);

export const resolveSearch = (label: string): Promise<GroundingResult> =>
  defaultTier.resolveSearch(label);

/** FatSecret answers an error with HTTP 200 and `{ error: { code, message } }`. */
function errorCode(body: unknown): number | string | null {
  if (typeof body !== 'object' || body === null) return null;
  const error = (body as { error?: { code?: unknown } }).error;
  if (typeof error !== 'object' || error === null) return null;
  const code = Number(error.code);
  return Number.isFinite(code) ? code : 'unknown';
}

/** foods_search.results.food[] (v1), with the older foods.food[] shape accepted too. */
function searchFoods(body: unknown): unknown {
  const root = body as {
    foods_search?: { results?: { food?: unknown } };
    foods?: { food?: unknown };
  };
  return root?.foods_search?.results?.food ?? root?.foods?.food;
}

/** FatSecret's JSON collapses a one-element list to the bare object. */
function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** The first serving measured in grams that yields a finite, valid per-100 g figure. */
function foodPer100g(food: FatSecretFood | undefined | null): Per100g | null {
  if (typeof food !== 'object' || food === null) return null;
  for (const serving of asArray(food.servings?.serving)) {
    const per100g = servingPer100g(serving);
    if (per100g) return per100g;
  }
  return descriptionPer100g(food.food_description);
}

const PER_100G_DESCRIPTION =
  /^Per 100g - Calories: ([\d.]+)kcal \| Fat: ([\d.]+)g \| Carbs: ([\d.]+)g \| Protein: ([\d.]+)g$/;

/**
 * The v1 search answers `food_description` only (no servings array, per the official page):
 * "Per 100g - Calories: 22kcal | Fat: 0.34g | Carbs: 3.28g | Protein: 3.09g". Only the 100 g form
 * is read; "Per 1 serving" has no gram weight. The description carries no fiber, so fiberG is 0.
 */
function descriptionPer100g(description: unknown): Per100g | null {
  if (typeof description !== 'string') return null;
  const match = PER_100G_DESCRIPTION.exec(description.trim());
  if (!match) return null;
  const [kcal, fatG, carbsG, proteinG] = match.slice(1).map(Number);
  const parsed = Per100gSchema.safeParse({
    kcal: Math.round(kcal ?? NaN),
    proteinG,
    carbsG,
    fatG,
    fiberG: 0,
  });
  return parsed.success ? parsed.data : null;
}

function servingPer100g(serving: FatSecretServing): Per100g | null {
  if (typeof serving !== 'object' || serving === null) return null;
  if (serving.metric_serving_unit !== 'g') return null; // ml and oz have no safe gram conversion
  const amount = finite(serving.metric_serving_amount);
  if (amount === null || amount <= 0) return null;
  const per100 = (value: unknown): number | null => {
    const n = finite(value);
    return n === null ? null : Math.round((n * 100 * 100) / amount) / 100;
  };
  const kcal = per100(serving.calories);
  const carbsG = per100(serving.carbohydrate);
  const proteinG = per100(serving.protein);
  const fatG = per100(serving.fat);
  if (kcal === null || carbsG === null || proteinG === null || fatG === null) return null;
  const parsed = Per100gSchema.safeParse({
    kcal: Math.round(kcal),
    proteinG,
    carbsG,
    fatG,
    fiberG: per100(serving.fiber) ?? 0, // FatSecret omits fiber for some foods
  });
  return parsed.success ? parsed.data : null;
}

/** A finite number from a number or a numeric string; null for anything else, "" included. */
function finite(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
