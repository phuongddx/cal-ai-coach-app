/**
 * The scan flow route (SC-01). The only file of the feature that touches the app's composition: the data
 * environment, the session store, the debug flags and the sync fan-out (`notifyLocalMutation`). It builds the
 * model's dependencies and hands them to `features/scan`; nothing under that folder opens the database or reads
 * process arguments (standing-order rule 19).
 *
 * The fixture camera is on when the `scanScenario` or `fixtureCapture` flag is set. The scan client is
 * the fixture one only under a named scenario — `scanClientKind` in `platform/appEnvironmentDeps.ts`
 * holds the rule, `--ccFixtureCapture` swaps the camera alone. Launch arguments cannot be read on a
 * device until U-51, so under `__DEV__` the route also takes `scenario` and `capture` query parameters
 * with the same meaning (`coachcal://scan?scenario=402`). U-51 replaces them. `mode` and `meal` choose
 * the opening mode and slot.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';

import { getDataEnvironment } from '../../data/environment';
import { LiveScanApi, resolveBaseUrl, type CoachCalApi, type FoodSearchApi } from '../../data/api';
import { getSessionStore } from '../../data/auth';
import { createDiaryDetailRepository } from '../../data/repos/diaryDetailRepository';
import { fetchDiaryEntry } from '../../data/repos/diaryEntryRepository';
import { DEMO_USER_ID } from '../../data/repos/seedDataManager';
import { notifyLocalMutation } from '../../data/sync/runtime';
import { newUuid } from '../../data/sync/uuid';
import { getDebugFlags } from '../../debug/launchArgs';
import { edSafeMode, useTokens } from '../../design';
import { FoodSearchView } from '../../features/diary/screens/FoodSearchView';
import { ScanFlowView } from '../../features/scan/ScanFlowView';
import { liveScanActivity } from '../../features/scan/scanActivity';
import { createDeviceCaptureService, createFixtureCaptureService, type ScanCaptureService } from '../../features/scan/scanCapture';
import { createScanModel, type ScanModel } from '../../features/scan/scanModel';
import { createScanPersistence } from '../../features/scan/scanPersistence';
import { MEAL_SLOTS, type MealSlot, type ScanMode } from '../../features/scan/scanTypes';
import { createFoodSearchApiFor, scanClientKind, withScanDelay } from '../../platform/appEnvironmentDeps';
import { FixtureScanApi, resolveFixtureScenario } from '../../testing';

const MODES: readonly ScanMode[] = ['photo', 'barcode', 'label', 'text'];

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

type DataEnvironment = Awaited<ReturnType<typeof getDataEnvironment>>;

/** What the review's picker (the diary food search) needs besides the model, from the same environment. */
type PickerDeps = {
  catalog: DataEnvironment['catalog'];
  diaryEntries: DataEnvironment['diaryEntries'];
  diaryDetails: ReturnType<typeof createDiaryDetailRepository>;
  now: DataEnvironment['now'];
  ownerId: string;
  /** U-110: the picker's server search (`POST /v1/foods/search`), fixture or live like the scan client. */
  foodSearch: FoodSearchApi;
};

type Built = { model: ScanModel; fixtureMode: boolean; picker: PickerDeps };

async function buildModel(mealSlot: MealSlot, scenarioParam: string | undefined, forceFixture: boolean): Promise<Built> {
  const env = await getDataEnvironment();
  const flags = getDebugFlags();
  const store = getSessionStore();
  const ownerId = store.getSession()?.user.id ?? DEMO_USER_ID;
  const scenario = flags.scanScenario ?? scenarioParam ?? null;
  // `fixtureMode` is the camera seam (the capture service below); the scan client follows the
  // scenario alone — the rule lives in `scanClientKind`, shared with the composition root.
  const fixtureMode = scenario !== null || flags.fixtureCapture || forceFixture;
  const base: CoachCalApi =
    scanClientKind({ scenario }) === 'fixture'
      ? new FixtureScanApi(resolveFixtureScenario(scenario === null ? [] : ['--ccScanScenario', scenario]))
      : new LiveScanApi({ auth: store.bearer, baseUrl: resolveBaseUrl() });
  // This route builds its own seam (it also reads the `scenario`/`capture` query parameters), so it applies
  // `--ccScanDelayMs` itself: the composition root's `createScanApi` is not on this path (found on the machine, U-93b).
  const api: CoachCalApi = flags.scanDelayMs === null ? base : withScanDelay(base, flags.scanDelayMs);
  // U-110: the picker's server search follows the same scenario rule as the scan client above.
  const foodSearch: FoodSearchApi = createFoodSearchApiFor(scenario);
  const diaryDetails = createDiaryDetailRepository(env.db);
  const persistence = createScanPersistence({
    entries: env.diaryEntries,
    details: diaryDetails,
    catalog: env.catalog,
    targets: env.targets,
    engagement: env.engagement,
    fetchEntry: (id) => fetchDiaryEntry(env.db, id),
    ownerId,
  });
  const model = createScanModel({
    api,
    ownerId,
    now: env.now,
    mealSlot,
    persistence,
    notify: notifyLocalMutation,
    activity: liveScanActivity,
    readIsEdSafe: edSafeMode,
  });
  return { model, fixtureMode, picker: { catalog: env.catalog, diaryEntries: env.diaryEntries, diaryDetails, now: env.now, ownerId, foodSearch } };
}

export default function ScanRoute() {
  const router = useRouter();
  const { colors } = useTokens();
  const params = useLocalSearchParams<{ mode?: string; meal?: string; scenario?: string; capture?: string }>();
  const modeParam = firstParam(params.mode);
  const mealParam = firstParam(params.meal);
  const initialMode: ScanMode = MODES.find((mode) => mode === modeParam) ?? 'photo';
  const mealSlot: MealSlot = MEAL_SLOTS.find((slot) => slot === mealParam) ?? 'lunch';
  // The query parameters are a development convenience only; a release build ignores them.
  const scenarioParam = __DEV__ ? firstParam(params.scenario) : undefined;
  const forceFixture = __DEV__ && firstParam(params.capture) === 'fixture';

  const [built, setBuilt] = useState<Built | null>(null);
  useEffect(() => {
    let live = true;
    void buildModel(mealSlot, scenarioParam, forceFixture).then((result) => {
      if (live) setBuilt(result);
    });
    return () => {
      live = false;
    };
  }, [mealSlot, scenarioParam, forceFixture]);

  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  const createCapture = useCallback(
    (mode: ScanMode): ScanCaptureService => {
      const captureMode = mode === 'text' ? 'photo' : mode;
      return built?.fixtureMode ? createFixtureCaptureService(captureMode) : createDeviceCaptureService(captureMode);
    },
    [built],
  );

  if (built === null) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ScanFlowView
      model={built.model}
      initialMode={initialMode}
      createCapture={createCapture}
      onClose={close}
      // FoodSearchRoute and AddFoodSheetRoute belong to other units; until they land both escapes close the flow.
      onSearchManually={close}
      // The ghost row of the review: the diary's food search as a picker. ReviewSheetView calls this closure in its own
      // render, and the React Compiler memoizes that call on isPickerOpen, model and renderPicker. Every opening flips
      // isPickerOpen, so the closure runs again and reads the slot as it is then; while the picker is open its modal
      // covers the dock, so the slot cannot change under it.
      renderPicker={({ onPick, onDismiss, query }) => (
        <FoodSearchView
          mealSlot={built.model.getState().mealSlot}
          catalog={built.picker.catalog}
          userId={built.picker.ownerId}
          diaryEntries={built.picker.diaryEntries}
          diaryDetails={built.picker.diaryDetails}
          notify={notifyLocalMutation}
          now={built.picker.now}
          newId={() => newUuid().toLowerCase()}
          onPickRow={onPick}
          // U-110: the grounded answer above the local rows; every failure is quiet (null), like not_found.
          onSearch={(searched) =>
            built.picker.foodSearch
              .searchFood(searched)
              .then((answer) => ('per100g' in answer ? answer : null))
              .catch(() => null)
          }
          initialQuery={query}
          onDescribe={onDismiss}
          onSaved={onDismiss}
          onDismiss={onDismiss}
        />
      )}
      onLogManually={close}
      onSeePlans={() => router.push('/plans')}
      onOpenSettings={() => void Linking.openSettings()}
      animationsDisabled={getDebugFlags().disableAnimations}
    />
  );
}
