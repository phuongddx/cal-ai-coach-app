/**
 * The food search of the scan picker (U-110): `POST /v1/foods/search` with the typed query over the
 * caller's own bearer session. The server answers 200 with ONE grounded per-100g food, or a typed
 * 404 `FOOD_NOT_FOUND` — the miss is a `{ kind: 'not_found' }` answer, never an error; every other
 * failure is a typed `FoodSearchError` (the `AccountError` pattern of accountClient.ts).
 */
import { FoodSearchRequestSchema, FoodSearchResponseSchema, type FoodNotFound, type GroundedFood } from '@coachcal/api-contract';

import { apiRequest, isApiFailure, type ApiFailure, type BearerAuth } from './http';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** `ApiFailure` renamed for this boundary, like `AccountError`: the kind plus the status or code. */
export type FoodSearchError = DistributiveOmit<ApiFailure, 'name'> & { name: 'FoodSearchError' };

export function isFoodSearchError(value: unknown): value is FoodSearchError {
  return typeof value === 'object' && value !== null && (value as { name?: unknown }).name === 'FoodSearchError';
}

/** What answers a query: the grounded food, or the typed miss. Errors throw as `FoodSearchError`. */
export type FoodSearchAnswer = GroundedFood | FoodNotFound;

/** The seam the picker's `onSearch` reads; the live client and the fixture both hold it. */
export interface FoodSearchApi {
  searchFood(query: string): Promise<FoodSearchAnswer>;
}

export type SearchFoodOptions = {
  query: string;
  auth: BearerAuth;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
};

export async function searchFood(options: SearchFoodOptions): Promise<FoodSearchAnswer> {
  try {
    const reply = await apiRequest({
      method: 'POST',
      path: '/v1/foods/search',
      body: FoodSearchRequestSchema.parse({ query: options.query }),
      response: FoodSearchResponseSchema,
      auth: options.auth,
      baseUrl: options.baseUrl,
      fetchImpl: options.fetchImpl,
    });
    return reply.results[0];
  } catch (error) {
    if (isApiFailure(error)) {
      if (error.kind === 'envelope' && error.code === 'FOOD_NOT_FOUND') {
        return { kind: 'not_found' };
      }
      const { name: _name, ...failure } = error;
      throw { ...failure, name: 'FoodSearchError' } satisfies FoodSearchError;
    }
    throw error;
  }
}

export function createLiveFoodSearchApi(options: { auth: BearerAuth; baseUrl?: string; fetchImpl?: typeof fetch }): FoodSearchApi {
  return {
    searchFood: (query) => searchFood({ ...options, query }),
  };
}
