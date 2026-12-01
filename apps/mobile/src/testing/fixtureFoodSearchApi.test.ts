/**
 * U-110: the fixture food search answers its table exactly — `chicken` and `rice` ground one food
 * each, every other query is the typed miss.
 */
import { GroundedFoodSchema } from '@coachcal/api-contract';

import { FixtureFoodSearchApi } from './fixtureFoodSearchApi';

describe('FixtureFoodSearchApi', () => {
  it('chicken grounds the fdc food of the table', async () => {
    const answer = await new FixtureFoodSearchApi().searchFood('chicken');
    expect(answer).toEqual({
      source: 'fdc',
      cacheKey: 'fdc:search:chicken',
      per100g: { kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0 },
    });
    // The answer is a contract-valid GroundedFood.
    expect(GroundedFoodSchema.parse(answer).source).toBe('fdc');
  });

  it('rice grounds the second row of the table', async () => {
    const answer = await new FixtureFoodSearchApi().searchFood('rice');
    expect(answer).toMatchObject({ source: 'off', cacheKey: 'off:search:rice', per100g: { kcal: 130 } });
  });

  it('yogurt grounds the fatsecret row of the table (the attribution case)', async () => {
    const answer = await new FixtureFoodSearchApi().searchFood('yogurt');
    expect(answer).toMatchObject({ source: 'fatsecret', cacheKey: 'fatsecret:search:yogurt', per100g: { kcal: 61 } });
  });

  it('any other query is the typed not_found, never an error', async () => {
    await expect(new FixtureFoodSearchApi().searchFood('chicken-rice')).resolves.toEqual({ kind: 'not_found' });
    await expect(new FixtureFoodSearchApi().searchFood('  CHICKEN  ')).resolves.toMatchObject({ per100g: { kcal: 165 } });
  });
});
