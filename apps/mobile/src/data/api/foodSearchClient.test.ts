/**
 * U-110: the typed client of the picker's server search. A 200 body parses through the strict
 * `FoodSearchResponseSchema`, an empty `results` or an unknown key is an invalidResponse, and the
 * typed 404 `FOOD_NOT_FOUND` is the `{ kind: 'not_found' }` miss, never an error.
 */
import { createMockFetch } from '../../testing/mockFetch';
import { isFoodSearchError, searchFood } from './foodSearchClient';

const AUTH = { token: async () => 'token-1' };

const GROUNDED = {
  source: 'fdc',
  cacheKey: 'fdc:search:chicken',
  per100g: { kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0 },
};

const NOT_FOUND_ENVELOPE = {
  error: { code: 'FOOD_NOT_FOUND', details: ['no grounding source resolved this query'] },
};

describe('searchFood (the picker\'s server ask)', () => {
  it('asks POST /v1/foods/search with the query and answers the grounded food', async () => {
    const fetchImpl = createMockFetch({ json: { results: [GROUNDED] } });
    const answer = await searchFood({ query: 'chicken', auth: AUTH, baseUrl: 'http://127.0.0.1:8787', fetchImpl });

    expect(fetchImpl.calls).toHaveLength(1);
    expect(fetchImpl.calls[0]).toMatchObject({ method: 'POST', path: '/v1/foods/search' });
    expect(fetchImpl.calls[0].headers.authorization).toBe('Bearer token-1');
    expect(fetchImpl.calls[0].body).toEqual({ query: 'chicken' });
    expect(answer).toEqual(GROUNDED);
  });

  it('maps the typed 404 FOOD_NOT_FOUND to the not_found miss', async () => {
    const fetchImpl = createMockFetch({ status: 404, json: NOT_FOUND_ENVELOPE });
    await expect(searchFood({ query: 'zzz-none', auth: AUTH, baseUrl: 'http://127.0.0.1:8787', fetchImpl })).resolves.toEqual({
      kind: 'not_found',
    });
  });

  it('rejects an empty results array as an invalid response', async () => {
    const fetchImpl = createMockFetch({ json: { results: [] } });
    const failure = await searchFood({ query: 'chicken', auth: AUTH, baseUrl: 'http://127.0.0.1:8787', fetchImpl }).catch(
      (error: unknown) => error,
    );
    expect(isFoodSearchError(failure)).toBe(true);
    expect(failure).toMatchObject({ name: 'FoodSearchError', kind: 'invalidResponse' });
  });

  it('rejects an unknown key in the answer as an invalid response (strict contract)', async () => {
    const fetchImpl = createMockFetch({ json: { results: [{ ...GROUNDED, label: 'chicken' }] } });
    const failure = await searchFood({ query: 'chicken', auth: AUTH, baseUrl: 'http://127.0.0.1:8787', fetchImpl }).catch(
      (error: unknown) => error,
    );
    expect(isFoodSearchError(failure)).toBe(true);
    expect(failure).toMatchObject({ name: 'FoodSearchError', kind: 'invalidResponse' });
  });

  it('a network failure is a typed FoodSearchError, not a throw of the transport', async () => {
    const fetchImpl = createMockFetch({ networkError: 'dropped' });
    const failure = await searchFood({ query: 'chicken', auth: AUTH, baseUrl: 'http://127.0.0.1:8787', fetchImpl }).catch(
      (error: unknown) => error,
    );
    expect(isFoodSearchError(failure)).toBe(true);
    expect(failure).toMatchObject({ name: 'FoodSearchError', kind: 'network' });
  });
});
