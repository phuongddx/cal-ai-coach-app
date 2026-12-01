/**
 * The fixture food search (U-110): answers a small table so the evidence flows and Jest never reach
 * the network. `chicken` and `rice` each ground one food; every other query is the typed miss the
 * server would answer with 404 FOOD_NOT_FOUND. Selected next to the fixture scan API under
 * `--ccScanScenario` (a scan scenario makes the search a fixture too — no new flag).
 */
import type { GroundedFood } from '@coachcal/api-contract';

import type { FoodSearchAnswer, FoodSearchApi } from '../data/api/foodSearchClient';

/** The table the brief fixes; `fiberG` is required by the strict Per100g contract. `yogurt` carries the FatSecret attribution case (U-110 amendment). */
const TABLE: Record<string, GroundedFood> = {
  chicken: {
    source: 'fdc',
    cacheKey: 'fdc:search:chicken',
    per100g: { kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0 },
  },
  rice: {
    source: 'off',
    cacheKey: 'off:search:rice',
    per100g: { kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3, fiberG: 0.4 },
  },
  yogurt: {
    source: 'fatsecret',
    cacheKey: 'fatsecret:search:yogurt',
    per100g: { kcal: 61, proteinG: 3.5, carbsG: 4.7, fatG: 3.3, fiberG: 0 },
  },
};

export class FixtureFoodSearchApi implements FoodSearchApi {
  /** Test seam: where an answer comes from. */
  constructor(
    private readonly source: { read: (query: string) => GroundedFood | undefined } = {
      read: (query) => TABLE[query.trim().toLowerCase()],
    },
  ) {}

  async searchFood(query: string): Promise<FoodSearchAnswer> {
    const food = this.source.read(query);
    return food ?? { kind: 'not_found' };
  }
}
