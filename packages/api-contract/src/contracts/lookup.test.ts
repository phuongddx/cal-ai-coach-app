import { FoodSearchRequestSchema, FoodSearchResponseSchema } from './lookup';

const grounded = {
  source: 'fdc',
  cacheKey: 'search:cheddar',
  per100g: { kcal: 402, proteinG: 24.9, carbsG: 3.1, fatG: 33.1, fiberG: 0 },
};

describe('lookup wire contracts', () => {
  it('accepts a search request and rejects a blank one', () => {
    expect(FoodSearchRequestSchema.parse({ query: 'cheddar' })).toEqual({ query: 'cheddar' });
    expect(FoodSearchRequestSchema.safeParse({ query: '   ' }).success).toBe(false);
    expect(FoodSearchRequestSchema.safeParse({ query: '' }).success).toBe(false);
  });

  it('accepts a search response of one grounded food and rejects an unknown key', () => {
    expect(FoodSearchResponseSchema.parse({ results: [grounded] }).results).toHaveLength(1);
    expect(FoodSearchResponseSchema.safeParse({ results: [grounded], total: 1 }).success).toBe(false);
    expect(FoodSearchResponseSchema.safeParse({ results: [grounded, { source: 'x' }] }).success).toBe(false);
  });

  it('rejects an empty results array (a zero-hit query is a 404, never an empty 200)', () => {
    expect(FoodSearchResponseSchema.safeParse({ results: [] }).success).toBe(false);
  });
});
