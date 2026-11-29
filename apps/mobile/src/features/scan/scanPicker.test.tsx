/**
 * U-72c, part 1 (SC-04 + DY-03): "Add a missing item". The ghost row of the review opens the diary's food
 * search as a picker; a picked row becomes one more item of the review with its grams and the per-100g
 * values of the row, its kcal is recomputed from its grams (invariant I6), and on save it is one more detail
 * of the meal. Written before the code: red first, then green under `npm test` and `npm run test:compiler`.
 */
jest.mock('react', () => {
  const rnPath: string = (require as unknown as { resolve: (id: string) => string }).resolve('react-native');
  const root = rnPath.slice(0, rnPath.indexOf('/react-native/'));
  return jest.requireActual(`${root}/react`);
});
jest.mock('react/jsx-runtime', () => {
  const rnPath: string = (require as unknown as { resolve: (id: string) => string }).resolve('react-native');
  const root = rnPath.slice(0, rnPath.indexOf('/react-native/'));
  return jest.requireActual(`${root}/react/jsx-runtime`);
});

import { act, render, screen, userEvent } from '@testing-library/react-native';

import type { CatalogRepository, CustomFood, Food } from '../../data/repos/catalogRepository';
import { createDiaryDetailRepository } from '../../data/repos/diaryDetailRepository';
import { FoodSearchView } from '../diary/screens/FoodSearchView';
import { rowFromCustom, rowFromFood } from '../diary/foodSearchModel';
import { ReviewSheetView, type ReviewPickerRender } from './ReviewSheetView';
import type { ScanModel } from './scanModel';
import { GateApi, makeModel, makeRealPersistence, twoItemResponse, waitUntil } from './scanTestKit';

const STAMP = new Date(2026, 8, 12, 9, 0, 0, 0);

const CHICKEN: Food = {
  id: 'food-1',
  name: 'Chicken Breast',
  brand: null,
  per100gKcal: 165,
  proteinG: 31,
  carbsG: 0,
  fatG: 3.6,
  fiberG: 0,
  servingGrams: 150,
  isCustom: false,
  createdAt: STAMP,
};

const PUNCH: CustomFood = {
  id: 'custom-1',
  userId: 'user-1',
  name: 'Mila Punch',
  basis: 'per_serving',
  kcal: 120,
  proteinG: 0,
  carbsG: 20,
  fatG: 0,
  fiberG: 0,
  servingGrams: 330,
  createdAt: STAMP,
};

const catalog = {
  searchFoods: async () => [CHICKEN],
  recentFoods: async () => [CHICKEN],
  customFoods: async () => [PUNCH],
  saveCustomFood: async () => undefined,
} as unknown as CatalogRepository;

/** The route's job: the real FoodSearchView over a catalog, in picker mode. */
const renderPicker: ReviewPickerRender = ({ onPick, onDismiss }) => (
  <FoodSearchView
    mealSlot="lunch"
    catalog={catalog}
    userId="user-1"
    diaryEntries={{} as never}
    diaryDetails={{} as never}
    notify={() => undefined}
    now={() => STAMP}
    newId={() => '00000000-0000-4000-8000-000000000001'}
    onPickRow={onPick}
    onDescribe={onDismiss}
    onSaved={onDismiss}
    onDismiss={onDismiss}
  />
);

function reviewModel(options: Parameters<typeof makeModel>[0] = {}): ScanModel {
  const model = makeModel({ api: new GateApi(), ...options });
  model.receive(twoItemResponse());
  return model;
}

describe('ScanModel.addItem (the picked row becomes an item of the review)', () => {
  it('a catalog food joins the review at its serving grams with the per-100g values of the row', () => {
    const model = reviewModel();
    const id = model.addItem(rowFromFood(CHICKEN));
    expect(id).toBe(2);
    const added = model.getState().result?.items[2];
    expect(added?.grams).toBe(150);
    expect(added?.source.label).toBe('Chicken Breast');
    expect(added?.source.per100g).toEqual({ kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0 });
    // 165 x 150 / 100 = 247.5 -> 248, recomputed from the grams (never a stored figure).
    expect(model.itemKcal(2)).toBe(248);
    expect(model.mealKcal()).toBe(464 + 86 + 248);
  });

  it('a food without a serving starts at 100 g', () => {
    const model = reviewModel();
    model.addItem({ ...rowFromFood(CHICKEN), servingGrams: null });
    expect(model.getState().result?.items[2].grams).toBe(100);
    expect(model.itemKcal(2)).toBe(165);
  });

  it('a per-serving custom food is converted to per 100 g, so its serving still reads the kcal of the serving', () => {
    const model = reviewModel();
    model.addItem(rowFromCustom(PUNCH));
    expect(model.getState().result?.items[2].grams).toBe(330);
    expect(model.itemKcal(2)).toBe(120);
  });

  it('a per-serving custom food reads its kcal from the serving figures: 195 kcal per 70 g at 455 g is 1268, not 1267', () => {
    const model = reviewModel();
    const id = model.addItem(rowFromCustom({ ...PUNCH, name: 'Rice bowl', kcal: 195, carbsG: 0, servingGrams: 70 }));
    expect(id).toBe(2);
    expect(model.itemKcal(2)).toBe(195);
    model.setGrams(455, 2);
    // 195 x 455 / 70 = 1267.5 exactly; the per-100g route (278.571... x 455 / 100) lands on 1267.4999...
    expect(model.itemKcal(2)).toBe(1268);
    expect(model.mealKcal()).toBe(464 + 86 + 1268);
    expect(model.getState().review.itemKcal[2]).toBe(1268);
  });

  it.each([
    ['null', null],
    ['0', 0],
  ])('a per-serving custom food with a serving of %s grams starts at 100 g and reads its kcal as per 100 g', (_label, servingGrams) => {
    const model = reviewModel();
    model.addItem(rowFromCustom({ ...PUNCH, servingGrams }));
    expect(model.getState().result?.items[2].grams).toBe(100);
    expect(model.itemKcal(2)).toBe(120);
    model.setGrams(200, 2);
    // No serving weight, so the figure of the row is the figure of 100 g: 120 x 200 / 100.
    expect(model.itemKcal(2)).toBe(240);
  });

  it('a catalog food (per 100 g) keeps the per-100g rule at edited grams', () => {
    const model = reviewModel();
    model.addItem(rowFromFood(CHICKEN));
    model.setGrams(455, 2);
    // 165 x 455 / 100 = 750.75 -> 751.
    expect(model.itemKcal(2)).toBe(751);
  });

  it('the total follows the grams of the picked item and the other items stay as they were', () => {
    const model = reviewModel();
    model.addItem(rowFromFood(CHICKEN));
    model.setGrams(180, 2);
    expect(model.itemKcal(2)).toBe(297);
    expect(model.itemKcal(0)).toBe(464);
    expect(model.mealKcal()).toBe(464 + 86 + 297);
  });

  it('an id never repeats after a removal', () => {
    const model = reviewModel();
    model.removeItem(1);
    expect(model.addItem(rowFromFood(CHICKEN))).toBe(2);
    model.removeItem(0);
    expect(model.addItem(rowFromFood(CHICKEN))).toBe(3);
  });

  it('with no result there is nothing to add to', () => {
    const model = makeModel({ api: new GateApi() });
    expect(model.addItem(rowFromFood(CHICKEN))).toBeNull();
    expect(model.getState().result).toBeNull();
  });
});

describe('ReviewSheetView ghost row (scan.addItem)', () => {
  it('shows no ghost row when the route supplies no picker', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    expect(screen.queryByTestId('scan.addItem')).not.toBeOnTheScreen();
  });

  it('opens the food search as a picker, and the picked food joins the review with its kcal recomputed', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPicker} />);
    expect(screen.getByText('Add a missing item')).toBeOnTheScreen();
    expect(screen.queryByTestId('search')).not.toBeOnTheScreen();

    await userEvent.press(screen.getByTestId('scan.addItem'));
    expect(await screen.findByTestId('search')).toBeOnTheScreen();
    await userEvent.press(await screen.findByLabelText('Add food, Chicken Breast'));

    // The picker closes, the item is on the review, opened for editing.
    expect(screen.queryByTestId('search')).not.toBeOnTheScreen();
    expect(screen.getByTestId('scan.item.2')).toBeOnTheScreen();
    expect(screen.getByText('Chicken Breast')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.itemKcal.2')).toHaveTextContent('248 kcal');
    expect(screen.getByTestId('scan.totalKcal')).toHaveTextContent('798');
    expect(screen.getByText('3 items · tap grams to type')).toBeOnTheScreen();

    for (let i = 0; i < 3; i += 1) {
      await userEvent.press(screen.getByTestId('scan.grams.2.increment'));
    }
    // 165 x 180 / 100 = 297; the first item still reads 464.
    expect(screen.getByTestId('scan.itemKcal.2')).toHaveTextContent('297 kcal');
    expect(screen.getByTestId('scan.itemKcal.0')).toHaveTextContent('464 kcal');
    expect(screen.getByTestId('scan.totalKcal')).toHaveTextContent('847');
  });

  it('closing the picker adds nothing', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPicker} />);
    await userEvent.press(screen.getByTestId('scan.addItem'));
    await userEvent.press(await screen.findByTestId('search.back'));
    expect(screen.queryByTestId('search')).not.toBeOnTheScreen();
    expect(model.getState().result?.items).toHaveLength(2);
  });
});

describe('Save with a picked item', () => {
  it('writes one more detail of the meal: the picked food, its grams and the recomputed kcal', async () => {
    const real = await makeRealPersistence();
    const model = reviewModel({ persistence: real.persistence, notify: real.notify });
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPicker} />);
    await userEvent.press(screen.getByTestId('scan.addItem'));
    await userEvent.press(await screen.findByLabelText('Add food, Chicken Breast'));
    // A per-serving row too (195 kcal per 70 g), at 455 g: 1268, not the 1267 of the per-100g figure.
    await act(async () => {
      model.addItem(rowFromCustom({ ...PUNCH, name: 'Rice bowl', kcal: 195, carbsG: 0, servingGrams: 70 }));
      model.setGrams(455, 3);
    });
    await userEvent.press(screen.getByTestId('scan.save'));
    await waitUntil(() => model.getState().phase.kind === 'saved');

    const ids = model.getState().savedEntryIds;
    expect(ids).toHaveLength(4);
    const details = createDiaryDetailRepository(real.fixture.db);
    const picked = await details.detail(ids[2]);
    expect(picked).toMatchObject({
      title: 'Chicken Breast',
      grams: 150,
      kcal: 248,
      mealSlot: 'lunch',
      source: 'manual',
      unresolved: false,
      confidence: null,
      scanId: null,
    });
    expect(await details.detail(ids[3])).toMatchObject({ title: 'Rice bowl', grams: 455, kcal: 1268, source: 'manual' });
    expect(real.save).toHaveBeenCalledTimes(1);
    expect(await details.detail(ids[0])).toMatchObject({ title: 'Scanned meal', grams: 320, kcal: 464, source: 'scan' });
    expect(model.getState().savedKcal).toBe(798 + 1268);
  });
});
