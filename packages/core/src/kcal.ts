/**
 * KcalArithmetic.swift — the client-side per-100 g arithmetic behind the
 * review sheet. Same rule as the server's canonical `arithmetic.ts`
 * (`roundKcal` / `roundMacro`): half-up rounding, zero grams give zero,
 * never a throw. The displayed kcal after an edit is recomputed from the
 * current grams through these helpers (invariant I6).
 */
export const KcalArithmetic = {
  /** Meal kcal for a food of `per100gKcal` at `grams`, rounded half-up. */
  mealKcal(per100gKcal: number, grams: number): number {
    return Math.round((per100gKcal * grams) / 100);
  },

  /**
   * Meal kcal for a food whose kcal is stated PER SERVING (`kcalPerServing` for `servingGrams`), at `grams`,
   * rounded half-up once at the end: `round(kcalPerServing x grams / servingGrams)`. Reading the serving
   * figures directly keeps an exact n.5 exact (195 kcal per 70 g at 455 g is 1267.5, reads 1268), which the
   * per-100g route can miss by 1 because its per-100g figure is a fraction. A serving of 0 or less (or not a
   * finite number) has no weight to scale by: the result falls back to the per-100g path, `mealKcal`, with
   * `kcalPerServing` read as the per-100g figure (the same as a food saved without a serving weight).
   */
  mealKcalFromServing(kcalPerServing: number, servingGrams: number, grams: number): number {
    if (!(servingGrams > 0) || !Number.isFinite(servingGrams)) return KcalArithmetic.mealKcal(kcalPerServing, grams);
    return Math.round((kcalPerServing * grams) / servingGrams);
  },

  /** Macro grams for `per100g` at `grams`, rounded to one decimal. */
  macroGrams(per100g: number, grams: number): number {
    return Math.round(((per100g * grams) / 100) * 10) / 10;
  },
};
