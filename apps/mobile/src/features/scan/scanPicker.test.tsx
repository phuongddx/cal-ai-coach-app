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

import { act, fireEvent, render, screen, userEvent, waitFor } from '@testing-library/react-native';

import type { GroundedFood, ScanResponse } from '@coachcal/api-contract';

import type { CatalogRepository, CustomFood, Food } from '../../data/repos/catalogRepository';
import { createDiaryDetailRepository } from '../../data/repos/diaryDetailRepository';
import { FoodSearchView } from '../diary/screens/FoodSearchView';
import { rowFromCustom, rowFromFood } from '../diary/foodSearchModel';
import { ReviewSheetView, type ReviewPickerRender } from './ReviewSheetView';
import type { ScanModel } from './scanModel';
import { GateApi, item, makeModel, makeRealPersistence, twoItemResponse, waitUntil } from './scanTestKit';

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

describe('ScanModel.replaceItem (U-95: "Fix it now: search for the right food"; U-110 keeps the grams)', () => {
  it('the picked row takes the place of the item, resolved, keeping the item\'s grams: 320 g stays 320 g', () => {
    const model = reviewModel();
    const id = model.replaceItem(0, rowFromFood(CHICKEN));
    expect(id).toBe(2);
    const items = model.getState().result?.items ?? [];
    expect(items.map((item) => item.source.label)).toEqual(['Chicken Breast', 'house-dressing']);
    expect(items[0]).toMatchObject({ id: 2, grams: 320, isUnresolved: false, correction: null, isPicked: true });
    // The portion is the plate's, only the food was wrong: 165 x 320 / 100 = 528, recomputed from the kept grams.
    expect(model.itemKcal(2)).toBe(528);
    // The old food's 464 kcal is gone from the total: nothing of the replaced item stays under the new name.
    expect(model.mealKcal()).toBe(528 + 86);
  });

  it('an item that is not in the review is left alone', () => {
    const model = reviewModel();
    expect(model.replaceItem(9, rowFromFood(CHICKEN))).toBeNull();
    expect(model.getState().result?.items).toHaveLength(2);
  });

  it('with no result there is nothing to replace', () => {
    const model = makeModel({ api: new GateApi() });
    expect(model.replaceItem(0, rowFromFood(CHICKEN))).toBeNull();
  });
});

describe('Report a problem, Wrong food: Fix it now opens the food search to replace the item (U-95)', () => {
  it('Wrong food offers "Fix it now: search for the right food", and the picked food replaces the item', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPicker} />);
    await userEvent.press(screen.getByTestId('scan.fixIssue.0'));
    expect(screen.getByText('Fix it now: search for the right food')).toBeOnTheScreen();
    expect(screen.queryByText(/rename/i)).toBeNull();
    await userEvent.press(screen.getByTestId('scan.correction.fixNow'));
    expect(screen.queryByTestId('scan.correction.sheet')).not.toBeOnTheScreen();
    expect(await screen.findByTestId('search')).toBeOnTheScreen();
    await userEvent.press(await screen.findByLabelText('Add food, Chicken Breast'));

    expect(screen.queryByTestId('search')).not.toBeOnTheScreen();
    expect(model.getState().result?.items.map((item) => item.source.label)).toEqual(['Chicken Breast', 'house-dressing']);
    expect(screen.queryByText('chicken-rice')).not.toBeOnTheScreen();
    // The pick kept the item's 320 g: 165 x 320 / 100 = 528, recomputed from the kept grams.
    expect(screen.getByTestId('scan.itemKcal.2')).toHaveTextContent('528 kcal');
    expect(screen.getByText('2 items · tap grams to type')).toBeOnTheScreen();
  });

  it('closing the picker after Fix it now leaves the item as it was, and the ghost row still adds', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPicker} />);
    await userEvent.press(screen.getByTestId('scan.fixIssue.0'));
    await userEvent.press(screen.getByTestId('scan.correction.fixNow'));
    await userEvent.press(await screen.findByTestId('search.back'));
    expect(model.getState().result?.items.map((item) => item.source.label)).toEqual(['chicken-rice', 'house-dressing']);

    await userEvent.press(screen.getByTestId('scan.addItem'));
    await userEvent.press(await screen.findByLabelText('Add food, Chicken Breast'));
    expect(model.getState().result?.items.map((item) => item.source.label)).toEqual(['chicken-rice', 'house-dressing', 'Chicken Breast']);
  });

  it('without a picker (no route search) the Wrong food reason has no Fix it now link', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    await userEvent.press(screen.getByTestId('scan.fixIssue.0'));
    expect(screen.queryByTestId('scan.correction.fixNow')).not.toBeOnTheScreen();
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

describe('U-110: "Search for this item" on a Review-needed item, through the food search', () => {
  /** The golden 200-unresolved shape: one item "chicken-rice" at 320 g and 464 kcal that needs review. */
  function unresolvedResponse(): ScanResponse {
    return {
      scanId: 'aa000000-0000-4000-8000-00000000aa02',
      kind: 'photo',
      items: [item({ label: 'chicken-rice', grams: 320, per100gKcal: 145, confidence: 0.92, hiddenFatLikely: false, unresolved: true })],
      mealKcal: 464,
      scanConfidence: 0.92,
      note: null,
    };
  }

  function unresolvedModel(): ScanModel {
    const model = makeModel({ api: new GateApi() });
    model.receive(unresolvedResponse());
    return model;
  }

  /** The fixture food search as the picker sees it: a table keyed by the typed query. */
  const CHICKEN_GROUNDED: GroundedFood = {
    source: 'fdc',
    cacheKey: 'fdc:search:chicken',
    per100g: { kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0 },
  };

  const RICE_GROUNDED: GroundedFood = {
    source: 'off',
    cacheKey: 'off:search:rice',
    per100g: { kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3, fiberG: 0.4 },
  };

  const FATSECRET_GROUNDED: GroundedFood = {
    source: 'fatsecret',
    cacheKey: 'fatsecret:search:yogurt',
    per100g: { kcal: 61, proteinG: 3.5, carbsG: 4.7, fatG: 3.3, fiberG: 0 },
  };

  const renderPickerWithSearch =
    (onSearch?: (query: string) => Promise<GroundedFood | null>): ReviewPickerRender =>
    ({ onPick, onDismiss, query }) => (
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
        onSearch={onSearch}
        initialQuery={query}
        onDescribe={onDismiss}
        onSaved={onDismiss}
        onDismiss={onDismiss}
      />
    );

  it('the row shows on the unresolved item', async () => {
    await render(<ReviewSheetView model={unresolvedModel()} onClose={() => {}} renderPicker={renderPickerWithSearch()} />);
    expect(screen.getByTestId('scan.review.searchForItem.0')).toBeOnTheScreen();
  });

  it('the row is not drawn on a resolved item', async () => {
    // Both items of the two-item response are resolved.
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} renderPicker={renderPickerWithSearch()} />);
    expect(screen.queryByTestId('scan.review.searchForItem.0')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('scan.review.searchForItem.1')).not.toBeOnTheScreen();
  });

  it('without a picker (no route search) the row is not drawn', async () => {
    await render(<ReviewSheetView model={unresolvedModel()} onClose={() => {}} />);
    expect(screen.queryByText('Search for this item')).not.toBeOnTheScreen();
  });

  it('tapping the row opens the picker with the item\'s label as the first query', async () => {
    const model = unresolvedModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPickerWithSearch()} />);
    await userEvent.press(screen.getByTestId('scan.review.searchForItem.0'));
    expect(await screen.findByTestId('search')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Search foods').props.value).toBe('chicken-rice');
  });

  it('picking a local row replaces the nutrition and keeps the grams: 320 g stays 320 g, 464 becomes 528, Review needed and the Low pill clear', async () => {
    const model = unresolvedModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPickerWithSearch()} />);
    await userEvent.press(screen.getByTestId('scan.review.searchForItem.0'));
    await userEvent.press(await screen.findByLabelText('Add food, Chicken Breast'));

    expect(screen.queryByTestId('search')).not.toBeOnTheScreen();
    const items = model.getState().result?.items ?? [];
    expect(items.map((candidate) => candidate.source.label)).toEqual(['Chicken Breast']);
    expect(items[0]).toMatchObject({ id: 1, grams: 320, isUnresolved: false, isPicked: true, serving: null });
    expect(model.itemKcal(1)).toBe(528);
    expect(screen.getByTestId('scan.itemKcal.1')).toHaveTextContent('528 kcal');
    expect(screen.queryByText('Review needed')).not.toBeOnTheScreen();
    expect(screen.queryByText('Low')).not.toBeOnTheScreen();
    expect(model.hasUnresolved()).toBe(false);
  });

  it('closing the picker without a pick leaves id, grams and kcal untouched', async () => {
    const model = unresolvedModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPickerWithSearch()} />);
    await userEvent.press(screen.getByTestId('scan.review.searchForItem.0'));
    await userEvent.press(await screen.findByTestId('search.back'));

    expect(screen.queryByTestId('search')).not.toBeOnTheScreen();
    const only = model.getState().result?.items[0];
    expect(only).toMatchObject({ id: 0, grams: 320, isUnresolved: true });
    expect(model.itemKcal(0)).toBe(464);
    expect(screen.getByTestId('scan.reviewNeeded.0')).toBeOnTheScreen();
  });

  it('the server row shows above the local rows for a query the fixture answers, and picking it replaces with the typed query as the label', async () => {
    const search = jest.fn((query: string) => Promise.resolve(query === 'chicken' ? CHICKEN_GROUNDED : null));
    const model = unresolvedModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPickerWithSearch(search)} />);
    await userEvent.press(screen.getByTestId('scan.review.searchForItem.0'));
    const field = await screen.findByPlaceholderText('Search foods');
    expect(field.props.value).toBe('chicken-rice');

    // The typed query replaces the seeded label; the seed itself answers not_found and stays rowless.
    await act(async () => {
      fireEvent.changeText(field, 'chicken');
    });

    expect(await screen.findByTestId('search.serverRow')).toBeOnTheScreen();
    expect(screen.getByText('165 kcal · 31g protein · 100g · FoodData Central')).toBeOnTheScreen();
    // The local rows keep working under it.
    expect(screen.getByLabelText('Add food, Chicken Breast')).toBeOnTheScreen();

    await userEvent.press(screen.getByTestId('search.serverRow'));
    const items = model.getState().result?.items ?? [];
    // The server row's label is the typed query, its per-100g the answer's.
    expect(items.map((candidate) => candidate.source.label)).toEqual(['chicken']);
    expect(items[0]).toMatchObject({ grams: 320, isUnresolved: false, isPicked: true });
    expect(items[0]?.source.per100g).toEqual(CHICKEN_GROUNDED.per100g);
    expect(model.itemKcal(1)).toBe(528);
    expect(search).toHaveBeenCalledWith('chicken');
  });

  it('the server row is absent for not_found and a network error, a one-character query asks nothing, and the local rows still work', async () => {
    const search = jest.fn((query: string) =>
      query === 'rice' ? Promise.reject(new TypeError('network dropped')) : query === 'chickenx' ? Promise.resolve(RICE_GROUNDED) : Promise.resolve(null),
    );
    const model = unresolvedModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPickerWithSearch(search)} />);
    await userEvent.press(screen.getByTestId('scan.review.searchForItem.0'));
    const field = await screen.findByPlaceholderText('Search foods');

    // The seeded label asked the server once its debounce passed; wait it out, then count fresh.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    const seededCalls = search.mock.calls.length;
    expect(seededCalls).toBeGreaterThanOrEqual(1);

    // One character: no ask at all.
    await act(async () => {
      fireEvent.changeText(field, 'c');
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(search).toHaveBeenCalledTimes(seededCalls);
    expect(screen.queryByTestId('search.serverRow')).not.toBeOnTheScreen();

    // not_found: the ask happened, no row, no error text, the local rows carry on.
    await act(async () => {
      fireEvent.changeText(field, 'chicken');
    });
    await waitFor(() => expect(search).toHaveBeenCalledWith('chicken'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByTestId('search.serverRow')).not.toBeOnTheScreen();
    expect(screen.queryByText(/error|failed/i)).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Add food, Chicken Breast')).toBeOnTheScreen();

    // A network error is quiet the same way.
    await act(async () => {
      fireEvent.changeText(field, 'rice');
    });
    await waitFor(() => expect(search).toHaveBeenCalledWith('rice'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByTestId('search.serverRow')).not.toBeOnTheScreen();
  });

  it('a review item grounded from fatsecret carries the official badge attribution', async () => {
    const model = makeModel({ api: new GateApi() });
    model.receive({
      scanId: 'aa000000-0000-4000-8000-00000000aa03',
      kind: 'photo',
      items: [
        { ...item({ label: 'greek-yogurt', grams: 200, per100gKcal: 61, confidence: 0.9, hiddenFatLikely: false, unresolved: false }), source: 'fatsecret' },
      ],
      mealKcal: 122,
      scanConfidence: 0.9,
      note: null,
    });
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    expect(screen.getByTestId('fatsecretAttribution')).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Nutrition information provided by fatsecret Platform API' })).toBeOnTheScreen();
  });

  it('the review card holds no attribution for the other sources (cache)', async () => {
    await render(<ReviewSheetView model={unresolvedModel()} onClose={() => {}} />);
    expect(screen.queryByTestId('fatsecretAttribution')).not.toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Nutrition information provided by fatsecret Platform API' })).not.toBeOnTheScreen();
  });

  it('the server row of a fatsecret answer carries the badge attribution, an fdc answer does not', async () => {
    const search = jest.fn((query: string) => Promise.resolve(query === 'yogurt' ? FATSECRET_GROUNDED : CHICKEN_GROUNDED));
    const model = unresolvedModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPickerWithSearch(search)} />);
    await userEvent.press(screen.getByTestId('scan.review.searchForItem.0'));
    const field = await screen.findByPlaceholderText('Search foods');

    await act(async () => {
      fireEvent.changeText(field, 'yogurt');
    });
    expect(await screen.findByTestId('search.serverRow')).toBeOnTheScreen();
    expect(screen.getByTestId('fatsecretAttribution')).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Nutrition information provided by fatsecret Platform API' })).toBeOnTheScreen();

    await act(async () => {
      fireEvent.changeText(field, 'chicken');
    });
    await waitFor(() => expect(screen.getByText('165 kcal · 31g protein · 100g · FoodData Central')).toBeOnTheScreen());
    expect(screen.queryByTestId('fatsecretAttribution')).not.toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Nutrition information provided by fatsecret Platform API' })).not.toBeOnTheScreen();
  });

  it('the answer of an earlier query is dropped when a newer one has taken over', async () => {
    // 'chi' answers late with kcal 999; every other query answers at once with kcal 130.
    const search = jest.fn((query: string) =>
      query === 'chi'
        ? new Promise<GroundedFood | null>((resolve) => setTimeout(() => resolve({ ...RICE_GROUNDED, per100g: { ...RICE_GROUNDED.per100g, kcal: 999 } }), 500))
        : Promise.resolve(RICE_GROUNDED),
    );
    const model = unresolvedModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} renderPicker={renderPickerWithSearch(search)} />);
    await userEvent.press(screen.getByTestId('scan.review.searchForItem.0'));
    const field = await screen.findByPlaceholderText('Search foods');

    await act(async () => {
      fireEvent.changeText(field, 'chi');
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(search).toHaveBeenCalledWith('chi');
    await act(async () => {
      fireEvent.changeText(field, 'chic');
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    // The newer query's row is up, labelled with the newer query.
    await waitFor(() => expect(screen.getByText('chic')).toBeOnTheScreen());
    expect(screen.getByText('130 kcal · 3g protein · 100g · Open Food Facts')).toBeOnTheScreen();

    // The late answer of 'chi' lands after the newer row is up: the generation token drops it.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(screen.getByText('chic')).toBeOnTheScreen();
    expect(screen.getByText('130 kcal · 3g protein · 100g · Open Food Facts')).toBeOnTheScreen();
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
