/**
 * ScanModel.swift — the scan flow state machine (RESEARCH Pattern 1): capture → analyzing →
 * review / saved / quota / failed. A framework-free store with injected dependencies, the way the Swift
 * model takes `api`, `persistence`, `userId` and `now` in its `init` (standing-order rule 19): nothing in
 * this file opens the database, reads process arguments or imports the sync runtime.
 *
 * Invariant I6: displayed kcal is ALWAYS recomputed through `KcalArithmetic` from the CURRENT grams; the
 * response's kcal fields are never the display source after an edit.
 *
 * Swift `Task`s become a generation counter: `cancelAnalyzing` bumps it, and every continuation of an
 * older generation returns without touching state (a stale resume must never clobber a newer analysis).
 */
import { dayKey, KcalArithmetic } from '@coachcal/core';
import type { ScanResponse } from '@coachcal/api-contract';

import type { CoachCalApi } from '../../data/api/scanClient';
import { buildScanRequest, isScanApiError } from '../../data/api/scanClient';
import type { DiaryEntry, EntryDetailUpsert } from '../../data/repos/diaryEntryRepository';
import { newUuid } from '../../data/sync/uuid';
import { confidenceTier } from '../../design/components/ConfidenceBadge';
import { ACTIVITY_MAX_MS, activityFailureReason, noopScanActivity } from './scanActivity';
import {
  MEAL_SLOTS,
  type CorrectionKind,
  type MealSlot,
  type PickedFood,
  type ResultItem,
  type ReviewFigures,
  type ScanActivityContent,
  type ScanActivityPort,
  type ScanCapture,
  type ScanItem,
  type ScanPersistence,
  type ScanState,
  type ScanStateInput,
  type ThumbSource,
} from './scanTypes';

export type ScanModelTiming = {
  /** The Live Activity ends itself this long after it started (8 h), if nothing ended it first. */
  activityMaxMs: number;
};

export const DEFAULT_TIMING: ScanModelTiming = { activityMaxMs: ACTIVITY_MAX_MS };

export type ScanModelOptions = {
  api: CoachCalApi;
  ownerId: string;
  now: () => Date;
  mealSlot: MealSlot;
  /** Absent = nothing can be saved (the Swift `persistence: nil`). */
  persistence?: ScanPersistence;
  /** The sync/notification/widget fan-out, called after every repository write (`notifyMutation`). */
  notify?: () => void;
  activity?: ScanActivityPort;
  /** Read at save time only, to carry the ED-safe flag into the Live Activity content. */
  readIsEdSafe?: () => boolean;
  newId?: () => string;
  timing?: Partial<ScanModelTiming>;
};

type Listener = () => void;

const INITIAL_TITLE = 'Scanned meal';

// ---------------------------------------------------------------------------
// Pure derivations — the kcal rule lives here (T-P05-02).
// ---------------------------------------------------------------------------

/** Deterministic recompute from CURRENT grams — never the fixture's kcal. */
export function itemKcalOf(state: ScanStateInput, itemId: number): number {
  const found = state.result?.items.find((candidate) => candidate.id === itemId);
  if (found === undefined) return 0;
  // A picked per-serving food reads its kcal from the serving figures (exact at an n.5); every other item from per-100g.
  return found.serving === null
    ? KcalArithmetic.mealKcal(found.source.per100g.kcal, found.grams)
    : KcalArithmetic.mealKcalFromServing(found.serving.kcal, found.serving.grams, found.grams);
}

export function mealKcalOf(state: ScanStateInput): number {
  return (state.result?.items ?? []).reduce((total, candidate) => total + itemKcalOf(state, candidate.id), 0);
}

/** Protein, carbs and fat of the meal from the CURRENT grams, whole grams (the review's macro dots). */
export function mealMacrosOf(state: ScanStateInput): { proteinG: number; carbsG: number; fatG: number } {
  const items = state.result?.items ?? [];
  const sum = (pick: (per100g: ResultItem['source']['per100g']) => number): number =>
    Math.round(items.reduce((total, candidate) => total + KcalArithmetic.macroGrams(pick(candidate.source.per100g), candidate.grams), 0));
  return { proteinG: sum((per100g) => per100g.proteinG), carbsG: sum((per100g) => per100g.carbsG), fatG: sum((per100g) => per100g.fatG) };
}

export function hasHiddenFat(state: ScanStateInput): boolean {
  return state.result?.items.some((candidate) => candidate.source.hiddenFatLikely) ?? false;
}

/** The chip's "+{kcal} added": the recomputed contribution of the not-fully-visible items already in the total. */
export function hiddenFatAddedKcal(state: ScanStateInput): number {
  return (state.result?.items ?? [])
    .filter((candidate) => candidate.source.hiddenFatLikely)
    .reduce((total, candidate) => total + itemKcalOf(state, candidate.id), 0);
}

export function hasUnresolved(state: ScanStateInput): boolean {
  return state.result?.items.some((candidate) => candidate.isUnresolved) ?? false;
}

/** How many items still need the user's answer: the count the disabled Save names ("Resolve 1 item to save"). */
export function unresolvedCount(state: ScanStateInput): number {
  return state.result?.items.filter((candidate) => candidate.isUnresolved).length ?? 0;
}

export function isSaveEnabled(state: ScanStateInput): boolean {
  return state.result !== null && state.result.items.length > 0 && !hasUnresolved(state) && !state.isAnalyzing && !state.isSaving && state.savedEntryIds.length === 0;
}

/**
 * Every figure the review draws, from the CURRENT grams. Computed once per change and published in the
 * snapshot, so a view reads a value, never a method of the (stable, mutable-looking) model.
 */
export function reviewFiguresOf(state: ScanStateInput): ReviewFigures {
  const itemKcal: Record<number, number> = {};
  for (const candidate of state.result?.items ?? []) itemKcal[candidate.id] = itemKcalOf(state, candidate.id);
  return {
    itemKcal,
    mealKcal: mealKcalOf(state),
    macros: mealMacrosOf(state),
    hasHiddenFat: hasHiddenFat(state),
    hiddenFatAddedKcal: hiddenFatAddedKcal(state),
    hasUnresolved: hasUnresolved(state),
    unresolvedCount: unresolvedCount(state),
    isSaveEnabled: isSaveEnabled(state),
  };
}

function withReview(input: ScanStateInput): ScanState {
  return { ...input, review: reviewFiguresOf(input) };
}

/**
 * "Add a missing item": a picked catalog row as an item of the review. A per-serving custom food is converted
 * to per-100g so that its serving still reads the kcal of the serving; the figures are kept exact (not rounded
 * to whole kcal like a server item) because they are the person's own. The row's serving is the first guess of
 * the grams (100 g without one); kcal and macros are then recomputed from the grams like every item (I6).
 * The kcal of a per-serving food is read from its serving figures (`mealKcalFromServing`), not from the
 * fractional per-100g value, which can read 1 kcal low at an exact n.5; its macros stay on per-100g.
 */
function pickedScanItem(food: PickedFood): { source: ScanItem; serving: ResultItem['serving'] } {
  const serving = food.servingGrams !== null && food.servingGrams > 0 ? food.servingGrams : null;
  const scale = food.basis === 'per_serving' && serving !== null ? 100 / serving : 1;
  const per100g = {
    kcal: food.kcal * scale,
    proteinG: food.proteinG * scale,
    carbsG: (food.carbsG ?? 0) * scale,
    fatG: (food.fatG ?? 0) * scale,
    fiberG: (food.fiberG ?? 0) * scale,
  };
  const grams = serving ?? 100;
  // Only a per-serving food with a serving weight keeps its serving figures; a catalog food or one without a weight stays per 100 g.
  const keptServing = food.basis === 'per_serving' && serving !== null ? { kcal: food.kcal, grams: serving } : null;
  const source: ScanItem = {
    label: food.name,
    grams,
    gramsBasis: serving === null ? 'estimated' : 'packaged-serving',
    confidence: 1,
    hiddenFatLikely: false,
    source: 'none',
    per100g,
    kcal: keptServing === null ? KcalArithmetic.mealKcal(per100g.kcal, grams) : KcalArithmetic.mealKcalFromServing(keptServing.kcal, keptServing.grams, grams),
    proteinG: KcalArithmetic.macroGrams(per100g.proteinG, grams),
    carbsG: KcalArithmetic.macroGrams(per100g.carbsG, grams),
    fatG: KcalArithmetic.macroGrams(per100g.fatG, grams),
    fiberG: KcalArithmetic.macroGrams(per100g.fiberG, grams),
    unresolved: false,
  };
  return { source, serving: keptServing };
}

function initialState(mealSlot: MealSlot): ScanState {
  return withReview({
    phase: { kind: 'capture' },
    result: null,
    isAnalyzing: false,
    captureThumb: null,
    captureBarcode: null,
    mealTitle: INITIAL_TITLE,
    mealSlot,
    describeText: '',
    savedEntryIds: [],
    isSaving: false,
    savedKcal: null,
    todayKcal: null,
    goalKcal: null,
    streakCount: null,
    freezesLeft: 0,
  });
}

export function createScanModel(options: ScanModelOptions) {
  const { api, ownerId, now, persistence, notify } = options;
  const activity = options.activity ?? noopScanActivity;
  const newId = options.newId ?? (() => newUuid().toLowerCase());
  const timing: ScanModelTiming = { ...DEFAULT_TIMING, ...options.timing };

  let state = initialState(options.mealSlot);
  const listeners = new Set<Listener>();
  // `analyzeTask`/`workTask` of the Swift model: a generation, bumped on cancel and on every start.
  let generation = 0;
  // The scan's Live Activity: `activitySession` is bumped by every start and every end, so a start that
  // resolves after its scan ended can tell it is stale and ends itself.
  let activityId: string | null = null;
  let activitySession = 0;
  let activityStarted: Promise<string | null> | null = null;
  let activityTimer: ReturnType<typeof setTimeout> | null = null;
  // The next item id of the review: a counter, so an id is never reused after a removal.
  let nextItemId = 0;

  function set(patch: Partial<ScanStateInput>): void {
    state = withReview({ ...state, ...patch });
    for (const listener of listeners) listener();
  }

  // MARK: - Analyze

  function startAnalyzing(thumb: ThumbSource | null | undefined, request: ReturnType<typeof buildScanRequest>): void {
    if (state.isAnalyzing) return;
    generation += 1;
    const mine = generation;
    set({
      isAnalyzing: true,
      phase: { kind: 'analyzing' },
      captureBarcode: request.kind === 'barcode' ? (request.barcode ?? null) : null,
      ...(thumb === undefined ? {} : { captureThumb: thumb }),
    });
    startScanActivity();
    // The API call starts at once; a synchronous throw is a failed call, like a thrown Swift Task.
    const work = (async () => api.analyzeFood(request))();
    void finishAnalyzing(work, mine);
  }

  /**
   * The scan API answers in one request, so the client observes no stage: no dwell, no timer. The result
   * (or the failure) lands the moment the call settles, unless a newer generation has taken over.
   */
  async function finishAnalyzing(work: Promise<ScanResponse>, mine: number): Promise<void> {
    const stale = () => mine !== generation;
    try {
      const response = await work;
      // A cancelled run must never touch state: cancelAnalyzing may already have started a new analysis.
      if (stale()) return;
      receive(response);
    } catch (error) {
      if (stale()) return;
      route(error);
    }
    if (!stale()) set({ isAnalyzing: false });
  }

  function analyze(capture: ScanCapture): void {
    startAnalyzing(capture.thumb, capture.request);
  }

  function analyzeDescription(description: string): void {
    startAnalyzing(undefined, buildScanRequest({ kind: 'text', text: description }));
  }

  function cancelAnalyzing(): void {
    if (!state.isAnalyzing) return;
    generation += 1;
    void endScanActivity();
    set({ phase: { kind: 'capture' }, isAnalyzing: false });
  }

  // MARK: - Result state

  function receive(response: ScanResponse): void {
    const items: ResultItem[] = response.items.map((source, index) => ({
      id: index,
      source,
      grams: source.grams,
      isUnresolved: source.unresolved,
      correction: null,
      isPicked: false,
      serving: null,
    }));
    nextItemId = items.length;
    set({
      result: { scanId: response.scanId, items, scanConfidence: response.scanConfidence },
      mealTitle: INITIAL_TITLE,
      phase: { kind: 'review' },
    });
    updateScanActivity('ready');
  }

  function route(error: unknown): void {
    // Swift: `error.isQuotaReached, case .envelope` — only a decoded FREE_LIMIT_REACHED envelope reaches the quota state.
    if (isScanApiError(error) && error.kind === 'envelope' && error.code === 'FREE_LIMIT_REACHED') {
      // The limit and the reset day belong to the server: an envelope without an entitlement yields none.
      set({ phase: { kind: 'quotaReached', entitlement: error.entitlement ?? null } });
      void endScanActivity();
    } else if (isScanApiError(error) && error.isBarcodeNotFound) {
      set({ phase: { kind: 'failed', failure: 'barcodeNotFound' } });
      updateScanActivity('failed');
    } else if (isScanApiError(error) && error.kind === 'envelope' && error.code === 'UPSTREAM_ERROR') {
      set({ phase: { kind: 'failed', failure: 'serviceUnavailable' } });
      updateScanActivity('failed');
    } else if (isScanApiError(error) && error.kind === 'network') {
      set({ phase: { kind: 'failed', failure: error.timedOut ? 'requestTimedOut' : 'connectionLost' } });
      updateScanActivity('failed');
    } else {
      set({ phase: { kind: 'failed', failure: 'analysisFailure' } });
      updateScanActivity('failed');
    }
  }

  function reportCaptureFailure(): void {
    if (state.isAnalyzing) return;
    set({ phase: { kind: 'failed', failure: 'analysisFailure' } });
  }

  function retry(): void {
    void endScanActivity();
    set({ phase: { kind: 'capture' } });
  }

  function retake(): void {
    void endScanActivity();
    set({ result: null, captureThumb: null, captureBarcode: null, phase: { kind: 'capture' } });
  }

  function startNewScan(): void {
    void endScanActivity();
    set({ result: null, captureThumb: null, captureBarcode: null, savedEntryIds: [], savedKcal: null, phase: { kind: 'capture' } });
  }

  // MARK: - Review edits (kcal invariant lives here)

  function setGrams(grams: number, itemId: number): void {
    const result = state.result;
    if (result === null || !result.items.some((candidate) => candidate.id === itemId)) return;
    const clamped = Math.max(0, grams);
    set({
      result: { ...result, items: result.items.map((candidate) => (candidate.id === itemId ? { ...candidate, grams: clamped } : candidate)) },
    });
  }

  function captureCorrection(kind: CorrectionKind, note: string, itemId: number): void {
    const result = state.result;
    if (result === null || !result.items.some((candidate) => candidate.id === itemId)) return;
    set({
      result: {
        ...result,
        // Resolving the flagged concern is the only path off "Review needed".
        items: result.items.map((candidate) =>
          candidate.id === itemId
            ? { ...candidate, correction: { kind, note }, isUnresolved: false }
            : candidate,
        ),
      },
    });
  }

  /** "Remove item": drops the item from the review; the total follows because it is recomputed from the rest. */
  function removeItem(itemId: number): void {
    const result = state.result;
    if (result === null || !result.items.some((candidate) => candidate.id === itemId)) return;
    set({ result: { ...result, items: result.items.filter((candidate) => candidate.id !== itemId) } });
  }

  /**
   * "Add a missing item": the picked row joins the review as one more item. Returns its id (never reused after
   * a removal), or null when there is no review to add to.
   */
  function addItem(food: PickedFood): number | null {
    const result = state.result;
    if (result === null) return null;
    const id = nextItemId;
    nextItemId += 1;
    const { source, serving } = pickedScanItem(food);
    const added: ResultItem = { id, source, grams: source.grams, isUnresolved: false, correction: null, isPicked: true, serving };
    set({ result: { ...result, items: [...result.items, added] } });
    return id;
  }

  /**
   * "Fix it now: search for the right food" and U-110's "Search for this item": the picked row takes the
   * item's place (same position), resolved, with the item's OWN grams — the portion is the plate's, only
   * the food was wrong. Renaming alone would leave the old food's per-100g under the new name, so the whole
   * source is replaced and the kcal is recomputed from the kept grams through `itemKcalOf` (I6). Returns the
   * id of the new item, or null when the item is not in the review.
   */
  function replaceItem(itemId: number, food: PickedFood): number | null {
    const result = state.result;
    const original = result?.items.find((candidate) => candidate.id === itemId);
    if (result === null || original === undefined) return null;
    const id = nextItemId;
    nextItemId += 1;
    const { source, serving } = pickedScanItem(food);
    const replacement: ResultItem = { id, source, grams: original.grams, isUnresolved: false, correction: null, isPicked: true, serving };
    set({ result: { ...result, items: result.items.map((candidate) => (candidate.id === itemId ? replacement : candidate)) } });
    return id;
  }

  // MARK: - Save / Undo

  async function save(): Promise<void> {
    const result = state.result;
    if (state.isSaving || result === null || persistence === undefined || !isSaveEnabled(state)) return;
    // Set before the first await: a second concurrent call sees isSaving and is rejected.
    set({ isSaving: true });
    const stamp = now();
    try {
      const upserts: EntryDetailUpsert[] = result.items.map((candidate, position) => {
        const entryId = newId();
        const per100g = candidate.source.per100g;
        return {
          entry: {
            id: entryId,
            userId: ownerId,
            displayText: candidate.source.label,
            createdAt: stamp,
            updatedAt: stamp,
            deletedAt: null,
            serverVersion: 0,
            acceptedOpId: null,
            serverUpdatedAt: stamp,
          },
          detail: {
            entryId,
            mealSlot: state.mealSlot,
            title: position === 0 ? state.mealTitle : candidate.source.label,
            grams: candidate.grams,
            kcal: itemKcalOf(state, candidate.id),
            proteinG: KcalArithmetic.macroGrams(per100g.proteinG, candidate.grams),
            carbsG: KcalArithmetic.macroGrams(per100g.carbsG, candidate.grams),
            fatG: KcalArithmetic.macroGrams(per100g.fatG, candidate.grams),
            fiberG: KcalArithmetic.macroGrams(per100g.fiberG, candidate.grams),
            // A picked catalog food was chosen, not estimated: no confidence and no scan behind it.
            confidence: candidate.isPicked ? null : candidate.source.confidence,
            hiddenFatLikely: candidate.source.hiddenFatLikely,
            source: candidate.isPicked ? 'manual' : 'scan',
            unresolved: candidate.isUnresolved,
            scanId: candidate.isPicked ? null : result.scanId,
          },
        };
      });
      // ONE call for the whole batch; then the fan-out.
      const operations = await persistence.save(upserts, stamp);
      set({ savedEntryIds: operations.map((operation) => operation.recordId) });
      notify?.();
      set({ savedKcal: mealKcalOf(state), phase: { kind: 'saved' } });
      await persistSavedMeal();
      await loadSavedContext();
      await endScanActivity();
    } catch {
      // Local-first write failure keeps the review open so Save can retry from a clean slate: the
      // rolled-back transaction left nothing behind.
    } finally {
      set({ isSaving: false });
    }
  }

  /** A second Undo press while the first is still writing must not tombstone twice. */
  let isUndoing = false;

  /** Tombstones the just-written entries and deletes their detail rows. */
  async function undo(): Promise<void> {
    if (persistence === undefined || state.savedEntryIds.length === 0 || isUndoing) return;
    isUndoing = true;
    const entryIds = state.savedEntryIds;
    for (const entryId of entryIds) {
      const entry: DiaryEntry | null = await persistence.fetchEntry(entryId).catch(() => null);
      if (entry !== null) await persistence.tombstone(entry, { now: now() }).catch(() => undefined);
      await persistence.deleteDetail(entryId).catch(() => undefined);
    }
    notify?.();
    set({ savedEntryIds: [], savedKcal: null, phase: { kind: 'review' } });
    isUndoing = false;
    await loadSavedContext();
  }

  /** LOG-07: itemsJson mirrors SavedMealItem's [{name, grams, kcal}] shape the one-tap re-log decodes. */
  async function persistSavedMeal(): Promise<void> {
    const result = state.result;
    if (persistence === undefined || result === null) return;
    const items = result.items.map((candidate) => ({
      name: candidate.source.label,
      grams: candidate.grams,
      kcal: itemKcalOf(state, candidate.id),
    }));
    try {
      await persistence.saveMeal({
        id: newId(),
        userId: ownerId,
        name: state.mealTitle,
        symbol: null,
        kcal: mealKcalOf(state),
        itemsJson: JSON.stringify(items),
        createdAt: now(),
      });
    } catch {
      // Best effort: the rail is a convenience, the diary write above already committed.
    }
  }

  async function loadSavedContext(): Promise<void> {
    if (persistence === undefined) return;
    try {
      const context = await persistence.loadSavedContext(dayKey(now()));
      set({
        todayKcal: context.todayKcal,
        goalKcal: context.goalKcal,
        streakCount: context.streakCount,
        freezesLeft: context.freezesLeft,
      });
    } catch {
      // Best effort: the saved card renders without the "Today so far" peek.
    }
  }

  // MARK: - Live Activity (U-78)

  /** What the activity shows right now. The ED-safe flag is read per call; in ED-safe mode no figure goes out: `kcal` is null and
   * `caloriesRemaining` is 0 (the field keeps its name, the contract of the App Group payload). */
  function activityContent(stage: ScanActivityContent['stage']): ScanActivityContent {
    const isEdSafe = options.readIsEdSafe?.() ?? false;
    const remaining = state.todayKcal === null ? 0 : (state.goalKcal ?? 0) - state.todayKcal;
    const ready = stage === 'ready' && state.result !== null;
    const failure = state.phase.kind === 'failed' ? state.phase.failure : 'analysisFailure';
    return {
      caloriesRemaining: isEdSafe ? 0 : remaining,
      isEdSafe,
      stage,
      thumb: state.captureThumb,
      title: ready ? state.mealTitle : null,
      kcal: ready && !isEdSafe ? state.review.mealKcal : null,
      confidence: ready && state.result !== null ? confidenceTier(state.result.scanConfidence) : null,
      itemCount: ready && state.result !== null ? state.result.items.length : null,
      failureReason: stage === 'failed' ? activityFailureReason(failure) : null,
    };
  }

  /** Starts when the scan starts. A refusal (or a throw) is silent: Live Activities are optional. */
  function startScanActivity(): void {
    void endScanActivity();
    activitySession += 1;
    const mine = activitySession;
    const started = (async () => activity.start({ mealSlot: state.mealSlot }, activityContent('processing')))().catch(() => null);
    activityStarted = started;
    void started.then((id) => {
      if (id === null) return;
      if (mine !== activitySession) {
        // The scan ended while the system was still starting it.
        void activity.end(id).catch(() => undefined);
        return;
      }
      activityId = id;
      // Bounded: if nothing ended it, it ends itself. A pending timer must never hold a Node process open.
      activityTimer = setTimeout(() => void endScanActivity(), timing.activityMaxMs);
      (activityTimer as unknown as { unref?: () => void }).unref?.();
    });
  }

  function updateScanActivity(stage: ScanActivityContent['stage']): void {
    const started = activityStarted;
    if (started === null) return;
    const mine = activitySession;
    const content = activityContent(stage);
    void started.then((id) => {
      if (id !== null && mine === activitySession) void activity.update(id, content).catch(() => undefined);
    });
  }

  /** Ends the current activity, once. A start still in flight sees the bumped session and ends itself. */
  async function endScanActivity(): Promise<void> {
    activitySession += 1;
    if (activityTimer !== null) clearTimeout(activityTimer);
    activityTimer = null;
    activityStarted = null;
    const current = activityId;
    activityId = null;
    if (current !== null) await activity.end(current).catch(() => undefined);
  }

  return {
    getState: (): ScanState => state,
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    analyze,
    analyzeDescription,
    cancelAnalyzing,
    receive,
    reportCaptureFailure,
    retry,
    retake,
    startNewScan,

    setGrams,
    captureCorrection,
    removeItem,
    addItem,
    replaceItem,
    setMealTitle: (title: string) => set({ mealTitle: title }),
    setMealSlot: (slot: MealSlot) => set({ mealSlot: MEAL_SLOTS.includes(slot) ? slot : state.mealSlot }),
    setDescribeText: (text: string) => set({ describeText: text }),

    save,
    undo,
    /** The screen is going away: the Live Activity of an unfinished scan ends with it. */
    dispose: endScanActivity,

    // Getters for tests and non-view callers. A view must read `state.review` instead (the compiler caches
    // `model.method()` calls on the model's stable identity).
    itemKcal: (itemId: number) => state.review.itemKcal[itemId] ?? 0,
    mealKcal: () => state.review.mealKcal,
    mealMacros: () => state.review.macros,
    hasHiddenFat: () => state.review.hasHiddenFat,
    hiddenFatAddedKcal: () => state.review.hiddenFatAddedKcal,
    hasUnresolved: () => state.review.hasUnresolved,
    unresolvedCount: () => state.review.unresolvedCount,
    isSaveEnabled: () => state.review.isSaveEnabled,
  };
}

export type ScanModel = ReturnType<typeof createScanModel>;
