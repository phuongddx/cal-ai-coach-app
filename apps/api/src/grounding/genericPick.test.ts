import { pickGenericFood, tokens } from './genericPick';

// Rows and kcal copied from live FDC searches (dataType Foundation,SR Legacy) on 2026-12-05.
function row(description: string, kcal: number) {
  return { description, per100g: { kcal, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 } };
}

const WHITE_RICE = [
  row('Rice, white, puffed', 371),
  row('Flour, rice, white, unenriched', 359),
  row('Rice flour, white, unenriched', 366),
  row('Rice, white, glutinous, unenriched, cooked', 97),
  row('Rice, white, glutinous, unenriched, uncooked', 370),
  row('Rice, white, steamed, Chinese restaurant', 151),
  row('Rice mix, white and wild, flavored, unprepared', 142),
  row('Rice, white, medium-grain, cooked, unenriched', 130),
  row('Rice, white, medium-grain, enriched, cooked', 130),
  row('Rice, white, short-grain, cooked, unenriched', 130),
  row('Rice, white, short-grain, enriched, cooked', 130),
];

describe('pickGenericFood', () => {
  it('white rice resolves to cooked rice (130 kcal), not dry, puffed or flour', () => {
    expect(pickGenericFood('white rice', WHITE_RICE)?.per100g.kcal).toBe(130);
  });

  it('a label naming a state narrows to rows in that state', () => {
    const eggs = [
      row('Egg, whole, raw, fresh', 143),
      row('Egg, whole, cooked, hard-boiled', 155),
      row('Egg, whole, cooked, fried', 196),
      row('Egg, whole, cooked, scrambled', 149),
      row('Tofu, fried', 270),
    ];
    expect(pickGenericFood('fried eggs', eggs)?.description).toBe('Egg, whole, cooked, fried');
    expect(pickGenericFood('raw egg', eggs)?.description).toBe('Egg, whole, raw, fresh');
  });

  it('a food with no cooked row keeps its raw rows (banana)', () => {
    const bananas = [
      row('Bananas, dehydrated, or banana powder', 346),
      row('Bananas, raw', 89),
      row('Bananas, overripe, raw', 85),
      row('Snacks, banana chips', 519),
    ];
    expect(pickGenericFood('banana', bananas)?.per100g.kcal).toBe(85);
  });

  it('the food itself wins over foods that only contain it (butter, not peanut butter)', () => {
    const butter = [
      row('Butter, Clarified butter (ghee)', 900),
      row('Butter, salted', 717),
      row('Croissants, butter', 406),
      row('Almond butter, creamy', 645),
      row('Butter, whipped, with salt', 731),
      row('Butter, without salt', 717),
      row('Peanut butter, creamy', 632),
      row('Butter, light, stick, with salt', 499),
      row('Peanut butter, reduced sodium', 590),
      row('Seeds, sesame butter, paste', 586),
    ];
    expect(pickGenericFood('butter', butter)?.per100g.kcal).toBe(717);
  });

  it('fish cooked with "dry heat" is cooked fish, not a dry form (salmon)', () => {
    const salmon = [
      row('Fish oil, salmon', 902),
      row('Salmon nuggets, breaded, frozen, heated', 212),
      row('Fish, salmon, chinook, cooked, dry heat', 231),
      row('Fish, salmon, pink, cooked, dry heat', 153),
      row('Fish, salmon, sockeye, cooked, dry heat', 156),
      row('Fish, salmon, Atlantic, farmed, cooked, dry heat', 206),
      row('Fish, salmon, Atlantic, wild, cooked, dry heat', 182),
      row('Fish, salmon, Atlantic, wild, raw', 142),
      row('Salmon, sockeye, canned, total can contents', 153),
      row('Salmon, red (sockeye), filets with skin, smoked (Alaska Native)', 345),
    ];
    expect(pickGenericFood('salmon', salmon)?.per100g.kcal).toBe(182);
  });

  it('oatmeal cookies are not oatmeal', () => {
    expect(
      pickGenericFood('oatmeal', [row('Cookies, oatmeal, soft, with raisins', 430), row('Bread, oatmeal', 269)]),
    ).toBeUndefined();
  });

  it('a processed form the label names itself stays eligible', () => {
    expect(pickGenericFood('rice flour', WHITE_RICE)?.description).toMatch(/flour/i);
  });

  it('no row naming every word of the label is a miss (the caller falls back)', () => {
    expect(pickGenericFood('kerrygold butter', [row('Butter, without salt', 717)])).toBeUndefined();
    expect(pickGenericFood('', WHITE_RICE)).toBeUndefined();
  });

  it('tokens drop filler words and fold plurals', () => {
    expect(tokens('A bowl of Potatoes, berries and eggs')).toEqual(['potato', 'berry', 'egg']);
  });
});
