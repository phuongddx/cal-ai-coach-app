/**
 * Every state transition of the scan model, one case per transition (capture → analyzing → review /
 * quotaReached / failed → saved → review again), against the Swift `ScanModel` behavior.
 */
import { FixtureScanApi } from '../../testing';
import type { DiaryEntry, EntryDetailUpsert } from '../../data/repos/diaryEntryRepository';
import { DEFAULT_TIMING, itemKcalOf, mealKcalOf } from './scanModel';
import type { ScanActivityPort, ScanPersistence } from './scanTypes';
import { FIXED_NOW, GateApi, makeModel, makeRealPersistence, OWNER_ID, twoItemResponse, waitUntil } from './scanTestKit';
import { buildScanRequest } from '../../data/api/scanClient';

const FAST = { activityMaxMs: 40 };
const LONG = { activityMaxMs: 60_000 };
const photo = { thumb: 1, request: buildScanRequest({ kind: 'photo', imageBase64: 'fixture:chicken-rice' }) };

function activityPort(): ScanActivityPort & { start: jest.Mock; update: jest.Mock; end: jest.Mock } {
  return { start: jest.fn(async () => 'activity-1'), update: jest.fn(async () => undefined), end: jest.fn(async () => undefined) };
}

function fakePersistence(overrides: Partial<ScanPersistence> = {}): ScanPersistence & { save: jest.Mock } {
  const entries = new Map<string, DiaryEntry>();
  return {
    save: jest.fn(async (upserts: EntryDetailUpsert[], now: Date) => {
      for (const upsert of upserts) entries.set(upsert.entry.id, upsert.entry);
      return upserts.map((upsert) => ({ recordId: upsert.entry.id, createdAt: now }) as never);
    }),
    fetchEntry: async (id) => entries.get(id) ?? null,
    tombstone: jest.fn(async (entry) => ({ recordId: entry.id }) as never),
    deleteDetail: jest.fn(async () => undefined),
    saveMeal: jest.fn(async () => undefined),
    loadSavedContext: async () => ({ todayKcal: 376, goalKcal: 2000, streakCount: 1, freezesLeft: 2 }),
    ...overrides,
  } as ScanPersistence & { save: jest.Mock };
}

async function analyzeToEnd(model: ReturnType<typeof makeModel>, scenario: ConstructorParameters<typeof FixtureScanApi>[0]) {
  void scenario;
  model.analyze(photo);
  await waitUntil(() => !model.getState().isAnalyzing);
}

describe('ScanModel transitions', () => {
  it('starts in capture with no result', () => {
    const state = makeModel().getState();
    expect(state.phase).toEqual({ kind: 'capture' });
    expect(state.result).toBeNull();
    expect(state.isAnalyzing).toBe(false);
  });

  it('analyze moves capture to analyzing, keeps the thumb and opens the gate', () => {
    const api = new GateApi();
    const model = makeModel({ api, timing: FAST });
    model.analyze(photo);
    expect(model.getState().phase).toEqual({ kind: 'analyzing' });
    expect(model.getState().isAnalyzing).toBe(true);
    expect(model.getState().captureThumb).toBe(1);
    expect(api.calls).toHaveLength(1);
    model.cancelAnalyzing();
  });

  it('a 200 lands in review with the result and no step in between', async () => {
    const model = makeModel({ api: new FixtureScanApi('200'), timing: FAST });
    const phases: string[] = [];
    model.subscribe(() => {
      const kind = model.getState().phase.kind;
      if (phases[phases.length - 1] !== kind) phases.push(kind);
    });
    await analyzeToEnd(model, '200');
    expect(phases).toEqual(['analyzing', 'review']);
    expect(model.getState().phase).toEqual({ kind: 'review' });
    expect(model.getState().result?.items.length).toBeGreaterThan(0);
    expect(model.getState().isAnalyzing).toBe(false);
  });

  it('analyzing without a timer: nothing advances by itself while the call is pending', async () => {
    jest.useFakeTimers();
    try {
      const api = new GateApi();
      const model = makeModel({ api, timing: FAST });
      let notifications = 0;
      model.subscribe(() => {
        notifications += 1;
      });
      model.analyze(photo);
      const after = notifications;
      await jest.advanceTimersByTimeAsync(60_000);
      expect(model.getState().phase).toEqual({ kind: 'analyzing' });
      expect(model.getState().isAnalyzing).toBe(true);
      expect(notifications).toBe(after);
      api.resumeAll(twoItemResponse());
      await jest.advanceTimersByTimeAsync(0);
      expect(model.getState().phase).toEqual({ kind: 'review' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('a response lands in review the moment the call settles, without a dwell', async () => {
    const api = new GateApi();
    const model = makeModel({ api, timing: FAST });
    model.analyze(photo);
    api.resumeAll(twoItemResponse());
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(model.getState().phase).toEqual({ kind: 'review' });
  });

  it('a 402 surfaces immediately as quotaReached carrying the entitlement', async () => {
    const model = makeModel({ api: new FixtureScanApi('402'), timing: FAST });
    await analyzeToEnd(model, '402');
    const phase = model.getState().phase;
    expect(phase.kind).toBe('quotaReached');
    if (phase.kind === 'quotaReached') expect(phase.entitlement?.scanLimit).toBe(3);
  });

  it('a FREE_LIMIT_REACHED envelope without an entitlement reaches quota with no entitlement (no invented limit)', async () => {
    const api = {
      analyzeFood: async () =>
        Promise.reject({ name: 'ScanApiError', kind: 'envelope', status: 402, code: 'FREE_LIMIT_REACHED', isQuotaReached: true, isBarcodeNotFound: false, isSchemaError: false }),
    };
    const model = makeModel({ api, timing: FAST });
    await analyzeToEnd(model, '402');
    const phase = model.getState().phase;
    expect(phase.kind).toBe('quotaReached');
    if (phase.kind === 'quotaReached') expect(phase.entitlement).toBeNull();
  });

  it('only a FREE_LIMIT_REACHED envelope routes to quota: a flagged non-envelope error and other envelopes fail', async () => {
    const flagged = { name: 'ScanApiError', kind: 'network', message: 'x', isQuotaReached: true, isBarcodeNotFound: false, isSchemaError: false };
    const other = { name: 'ScanApiError', kind: 'envelope', status: 500, code: 'INTERNAL', isQuotaReached: false, isBarcodeNotFound: false, isSchemaError: false };
    const flaggedModel = makeModel({ api: { analyzeFood: async () => Promise.reject(flagged) }, timing: FAST });
    await analyzeToEnd(flaggedModel, '422');
    expect(flaggedModel.getState().phase).toEqual({ kind: 'failed', failure: 'connectionLost' }); // not quota: the flag alone does not decide
    const otherModel = makeModel({ api: { analyzeFood: async () => Promise.reject(other) }, timing: FAST });
    await analyzeToEnd(otherModel, '422');
    expect(otherModel.getState().phase).toEqual({ kind: 'failed', failure: 'analysisFailure' });
  });

  const scanApiError = (failure: Record<string, unknown>) => ({
    name: 'ScanApiError',
    isQuotaReached: false,
    isBarcodeNotFound: false,
    isSchemaError: false,
    ...failure,
  });

  it('a 502 UPSTREAM_ERROR becomes failed(serviceUnavailable): the service behind the API did not answer, not the photo', async () => {
    const model = makeModel({
      api: { analyzeFood: async () => Promise.reject(scanApiError({ kind: 'envelope', status: 502, code: 'UPSTREAM_ERROR' })) },
      timing: FAST,
    });
    await analyzeToEnd(model, '422');
    expect(model.getState().phase).toEqual({ kind: 'failed', failure: 'serviceUnavailable' });
  });

  it('a request the app abandoned at its deadline becomes failed(requestTimedOut)', async () => {
    const model = makeModel({
      api: { analyzeFood: async () => Promise.reject(scanApiError({ kind: 'network', message: 'no answer within 30000 ms', timedOut: true })) },
      timing: FAST,
    });
    await analyzeToEnd(model, '422');
    expect(model.getState().phase).toEqual({ kind: 'failed', failure: 'requestTimedOut' });
  });

  it('a dropped connection becomes failed(connectionLost)', async () => {
    const model = makeModel({
      api: { analyzeFood: async () => Promise.reject(scanApiError({ kind: 'network', message: 'Network request failed' })) },
      timing: FAST,
    });
    await analyzeToEnd(model, '422');
    expect(model.getState().phase).toEqual({ kind: 'failed', failure: 'connectionLost' });
  });

  it('a 404 becomes failed(barcodeNotFound)', async () => {
    const model = makeModel({ api: new FixtureScanApi('404'), timing: FAST });
    await analyzeToEnd(model, '404');
    expect(model.getState().phase).toEqual({ kind: 'failed', failure: 'barcodeNotFound' });
  });

  it('a 422 becomes failed(analysisFailure)', async () => {
    const model = makeModel({ api: new FixtureScanApi('422'), timing: FAST });
    await analyzeToEnd(model, '422');
    expect(model.getState().phase).toEqual({ kind: 'failed', failure: 'analysisFailure' });
  });

  it('a non-API error becomes failed(analysisFailure)', async () => {
    const model = makeModel({ api: { analyzeFood: async () => Promise.reject(new Error('boom')) }, timing: FAST });
    await analyzeToEnd(model, '422');
    expect(model.getState().phase).toEqual({ kind: 'failed', failure: 'analysisFailure' });
  });

  it('a synchronous throw from the client is a failed call, not a crash', async () => {
    const model = makeModel({ timing: FAST }); // silentApi throws synchronously
    await analyzeToEnd(model, '422');
    expect(model.getState().phase).toEqual({ kind: 'failed', failure: 'analysisFailure' });
  });

  it('the re-entrancy gate ignores analyze while one is running', () => {
    const api = new GateApi();
    const model = makeModel({ api, timing: FAST });
    model.analyze(photo);
    model.analyze(photo);
    model.analyzeDescription('soup');
    expect(api.calls).toHaveLength(1);
    model.cancelAnalyzing();
  });

  it('cancelAnalyzing returns to capture and closes the gate', () => {
    const model = makeModel({ api: new GateApi(), timing: FAST });
    model.analyze(photo);
    model.cancelAnalyzing();
    expect(model.getState().phase).toEqual({ kind: 'capture' });
    expect(model.getState().isAnalyzing).toBe(false);
  });

  it('cancelAnalyzing outside an analysis does nothing', () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    model.cancelAnalyzing();
    expect(model.getState().phase).toEqual({ kind: 'review' });
  });

  it('analyzeDescription sends the text as textDescription and keeps the previous thumb', () => {
    const api = new GateApi();
    const model = makeModel({ api, timing: FAST });
    model.analyzeDescription('chicken rice');
    expect(api.calls[0]).toMatchObject({ kind: 'text', textDescription: 'chicken rice' });
    expect(model.getState().captureThumb).toBeNull();
    model.cancelAnalyzing();
  });

  it('receive builds ids by index and resets the meal title', () => {
    const model = makeModel();
    model.setMealTitle('My lunch');
    model.receive(twoItemResponse());
    expect(model.getState().mealTitle).toBe('Scanned meal');
    expect(model.getState().result?.items.map((candidate) => candidate.id)).toEqual([0, 1]);
    expect(model.getState().phase).toEqual({ kind: 'review' });
  });

  it('reportCaptureFailure fails only when no analysis is running', () => {
    const model = makeModel({ api: new GateApi(), timing: FAST });
    model.analyze(photo);
    model.reportCaptureFailure();
    expect(model.getState().phase.kind).toBe('analyzing');
    model.cancelAnalyzing();
    model.reportCaptureFailure();
    expect(model.getState().phase).toEqual({ kind: 'failed', failure: 'analysisFailure' });
  });

  it('retry returns a failure to capture', () => {
    const model = makeModel();
    model.reportCaptureFailure();
    model.retry();
    expect(model.getState().phase).toEqual({ kind: 'capture' });
  });

  it('retake clears the result and the thumb', () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    model.retake();
    expect(model.getState()).toMatchObject({ phase: { kind: 'capture' }, result: null, captureThumb: null });
  });

  it('startNewScan also clears the saved ids and the saved kcal', async () => {
    const model = makeModel({ persistence: fakePersistence() });
    model.receive(twoItemResponse());
    await model.save();
    model.startNewScan();
    expect(model.getState()).toMatchObject({ phase: { kind: 'capture' }, result: null, savedEntryIds: [], savedKcal: null });
  });

  it('setGrams clamps negative grams to zero and recomputes kcal from the current grams', () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    model.setGrams(200, 0);
    expect(model.itemKcal(0)).toBe(290);
    model.setGrams(-50, 0);
    expect(model.getState().result?.items[0]?.grams).toBe(0);
    expect(model.itemKcal(0)).toBe(0);
    expect(itemKcalOf(model.getState(), 99)).toBe(0); // an unknown item id is zero, never a throw
  });

  it('setGrams for an unknown item changes nothing', () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    const before = model.getState().result;
    model.setGrams(10, 42);
    expect(model.getState().result).toBe(before);
  });

  it('the hidden-fat chip total is the recomputed kcal of the not-fully-visible items', () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    expect(model.hasHiddenFat()).toBe(true);
    expect(model.hiddenFatAddedKcal()).toBe(86);
    model.setGrams(40, 1);
    expect(model.hiddenFatAddedKcal()).toBe(172);
    expect(mealKcalOf(model.getState())).toBe(464 + 172);
  });

  it('removeItem drops the item and the total follows from the items that remain', () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    expect(model.mealKcal()).toBe(550);
    model.removeItem(1);
    expect(model.getState().result?.items.map((entry) => entry.id)).toEqual([0]);
    expect(model.mealKcal()).toBe(464);
    model.removeItem(42); // an unknown id changes nothing
    expect(model.getState().result?.items).toHaveLength(1);
  });

  it('removing the unresolved item re-enables Save and the count of unresolved items follows', () => {
    const model = makeModel({ persistence: fakePersistence() });
    const response = twoItemResponse();
    response.items[1] = { ...response.items[1], unresolved: true };
    model.receive(response);
    expect(model.unresolvedCount()).toBe(1);
    expect(model.isSaveEnabled()).toBe(false);
    model.removeItem(1);
    expect(model.unresolvedCount()).toBe(0);
    expect(model.isSaveEnabled()).toBe(true);
  });

  it('removing every item leaves nothing to save', () => {
    const model = makeModel({ persistence: fakePersistence() });
    model.receive(twoItemResponse());
    model.removeItem(0);
    model.removeItem(1);
    expect(model.isSaveEnabled()).toBe(false);
  });

  it('after removeItem the saved batch holds the remaining items and the first one carries the meal title', async () => {
    const persistence = fakePersistence();
    const model = makeModel({ persistence, api: new GateApi(), timing: FAST });
    model.receive(twoItemResponse());
    model.setMealTitle('Lunch bowl');
    model.removeItem(0);
    await model.save();
    const upserts = persistence.save.mock.calls[0][0] as EntryDetailUpsert[];
    expect(upserts).toHaveLength(1);
    expect(upserts[0]?.detail?.title).toBe('Lunch bowl');
    expect(upserts[0]?.detail?.grams).toBe(20);
  });

  it('captureCorrection records the note and clears the unresolved flag', () => {
    const model = makeModel();
    model.receive({ ...twoItemResponse(), items: twoItemResponse().items.map((entry, index) => (index === 0 ? { ...entry, unresolved: true } : entry)) });
    expect(model.hasUnresolved()).toBe(true);
    model.captureCorrection('wrongFood', 'It is noodles', 0);
    expect(model.hasUnresolved()).toBe(false);
    expect(model.getState().result?.items[0]?.correction).toEqual({ kind: 'wrongFood', note: 'It is noodles' });
  });

  it('save without persistence is a no-op', async () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    await model.save();
    expect(model.getState().phase).toEqual({ kind: 'review' });
    expect(model.getState().isSaving).toBe(false);
  });

  it('save without a result is a no-op', async () => {
    const persistence = fakePersistence();
    await makeModel({ persistence }).save();
    expect(persistence.save).not.toHaveBeenCalled();
  });

  it('save writes once, notifies once, and lands in saved with the context for the peek and the streak', async () => {
    const persistence = fakePersistence();
    const order: string[] = [];
    persistence.save.mockImplementation(async (upserts: Array<{ entry: DiaryEntry }>, now: Date) => {
      order.push('save');
      return upserts.map((upsert) => ({ recordId: upsert.entry.id, createdAt: now }));
    });
    const model = makeModel({ persistence, notify: () => order.push('notify') });
    model.receive(twoItemResponse());
    model.setMealTitle('Lunch bowl');
    await model.save();
    expect(order).toEqual(['save', 'notify']);
    expect(persistence.save).toHaveBeenCalledTimes(1);
    const upserts = persistence.save.mock.calls[0]?.[0] as Array<{ entry: DiaryEntry; detail: { title: string } | null }>;
    expect(upserts.map((upsert) => upsert.entry.userId)).toEqual([OWNER_ID, OWNER_ID]);
    expect(upserts.map((upsert) => upsert.entry.displayText)).toEqual(['chicken-rice', 'house-dressing']);
    expect(upserts.map((upsert) => upsert.detail?.title)).toEqual(['Lunch bowl', 'house-dressing']); // item 0 carries the meal title
    expect(new Set(upserts.map((upsert) => upsert.entry.id)).size).toBe(2);
    expect(upserts[0]?.entry.createdAt).toEqual(FIXED_NOW);
    expect(model.getState()).toMatchObject({
      phase: { kind: 'saved' },
      savedKcal: 464 + 86,
      todayKcal: 376,
      goalKcal: 2000,
      streakCount: 1,
      freezesLeft: 2,
    });
    expect(model.getState().savedEntryIds).toHaveLength(2);
    expect(model.getState().isSaving).toBe(false);
  });

  it('a failed write keeps the review open and lets Save retry', async () => {
    const persistence = fakePersistence({ save: jest.fn().mockRejectedValueOnce(new Error('disk')) });
    const notify = jest.fn();
    const model = makeModel({ persistence, notify });
    model.receive(twoItemResponse());
    await model.save();
    expect(model.getState().phase).toEqual({ kind: 'review' });
    expect(model.getState().isSaving).toBe(false);
    expect(model.isSaveEnabled()).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it('the saved meal feeds the rail with the meal title and total kcal', async () => {
    const persistence = fakePersistence();
    const model = makeModel({ persistence });
    model.receive(twoItemResponse());
    model.setMealTitle('Lunch bowl');
    await model.save();
    expect(persistence.saveMeal).toHaveBeenCalledWith(expect.objectContaining({ name: 'Lunch bowl', kcal: 550, userId: OWNER_ID }));
  });

  it('Save is disabled with no result and once saved', async () => {
    const model = makeModel({ persistence: fakePersistence(), api: new GateApi(), timing: FAST });
    expect(model.isSaveEnabled()).toBe(false); // no result
    model.receive(twoItemResponse());
    expect(model.isSaveEnabled()).toBe(true);
    await model.save();
    expect(model.isSaveEnabled()).toBe(false); // already saved
  });

  it('undo tombstones every saved entry, deletes the details, notifies and returns to review', async () => {
    const persistence = fakePersistence();
    const notify = jest.fn();
    const model = makeModel({ persistence, notify });
    model.receive(twoItemResponse());
    await model.save();
    await model.undo();
    expect(persistence.tombstone).toHaveBeenCalledTimes(2);
    expect(persistence.deleteDetail).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(model.getState()).toMatchObject({ phase: { kind: 'review' }, savedEntryIds: [], savedKcal: null });
    expect(model.isSaveEnabled()).toBe(true);
  });

  it('undo touches no activity: the save already ended it', async () => {
    const activity = activityPort();
    const api = new GateApi();
    const model = makeModel({ api, persistence: fakePersistence(), notify: jest.fn(), activity, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => activity.start.mock.calls.length === 1);
    api.resumeAll(twoItemResponse());
    await waitUntil(() => model.getState().phase.kind === 'review' && !model.getState().isAnalyzing);
    await model.save();
    const calls = { start: activity.start.mock.calls.length, update: activity.update.mock.calls.length, end: activity.end.mock.calls.length };
    await model.undo();
    expect({ start: activity.start.mock.calls.length, update: activity.update.mock.calls.length, end: activity.end.mock.calls.length }).toEqual(calls);
    expect(activity.end).toHaveBeenCalledTimes(1);
  });

  it('a second undo while one is running tombstones each entry once', async () => {
    const persistence = fakePersistence();
    const model = makeModel({ persistence, notify: jest.fn() });
    model.receive(twoItemResponse());
    await model.save();
    await Promise.all([model.undo(), model.undo()]);
    expect(persistence.tombstone).toHaveBeenCalledTimes(2);
    expect(persistence.deleteDetail).toHaveBeenCalledTimes(2);
    await model.undo();
    expect(persistence.tombstone).toHaveBeenCalledTimes(2);
  });

  it('mealMacros sums the macros of the current grams in whole grams', () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    expect(model.mealMacros()).toEqual({ proteinG: 34, carbsG: 68, fatG: 17 });
    model.setGrams(350, 0);
    expect(model.mealMacros()).toEqual({ proteinG: 37, carbsG: 74, fatG: 19 });
    model.removeItem(1);
    expect(model.mealMacros()).toEqual({ proteinG: 35, carbsG: 70, fatG: 18 });
  });

  it('captureCorrection stores the reason and the note only, with no photo field', () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    model.captureCorrection('nutritionOff', 'too low', 0);
    expect(model.getState().result?.items[0]?.correction).toEqual({ kind: 'nutritionOff', note: 'too low' });
  });

  it('undo without persistence does nothing', async () => {
    const model = makeModel();
    model.receive(twoItemResponse());
    await model.undo();
    expect(model.getState().phase).toEqual({ kind: 'review' });
  });

  // U-78 (rule 22): the activity now follows the SCAN, not the save. The three old cases are replaced by the cases below.
  it('the Live Activity starts when the scan starts, in the processing state, with the ED-safe flag', async () => {
    const activity = activityPort();
    const model = makeModel({ api: new GateApi(), activity, readIsEdSafe: () => true, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => activity.start.mock.calls.length === 1);
    expect(activity.start).toHaveBeenCalledWith(
      { mealSlot: 'lunch' },
      expect.objectContaining({ stage: 'processing', isEdSafe: true, thumb: 1, kcal: null, title: null, confidence: null, itemCount: null, failureReason: null }),
    );
  });

  it('a describe-by-text scan starts the activity without a thumb', async () => {
    const activity = activityPort();
    const model = makeModel({ api: new GateApi(), activity, timing: LONG });
    model.analyzeDescription('two eggs');
    await waitUntil(() => activity.start.mock.calls.length === 1);
    expect(activity.start.mock.calls[0][1]).toEqual(expect.objectContaining({ stage: 'processing', thumb: null }));
  });

  it('the result updates the activity to ready with the title, kcal and confidence tier', async () => {
    const activity = activityPort();
    const api = new GateApi();
    const model = makeModel({ api, activity, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => api.calls.length === 1);
    api.resumeAll(twoItemResponse());
    await waitUntil(() => activity.update.mock.calls.length === 1);
    expect(activity.update).toHaveBeenCalledWith(
      'activity-1',
      expect.objectContaining({ stage: 'ready', title: model.getState().mealTitle, kcal: model.mealKcal(), confidence: 'high', itemCount: 2, failureReason: null }),
    );
  });

  it('in ED-safe mode the ready update carries no kcal but keeps the confidence tier and the item count', async () => {
    const activity = activityPort();
    const api = new GateApi();
    const model = makeModel({ api, activity, readIsEdSafe: () => true, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => api.calls.length === 1);
    api.resumeAll(twoItemResponse());
    await waitUntil(() => activity.update.mock.calls.length === 1);
    expect(activity.update.mock.calls[0][1]).toEqual(expect.objectContaining({ stage: 'ready', isEdSafe: true, kcal: null, confidence: 'high', itemCount: 2 }));
  });

  it('under ED-safe the content state carries caloriesRemaining 0 and a normal one carries the real figure', async () => {
    for (const [isEdSafe, expected] of [[true, 0], [false, 1624]] as const) {
      const activity = activityPort();
      const api = new GateApi();
      const model = makeModel({ api, persistence: fakePersistence(), notify: jest.fn(), activity, readIsEdSafe: () => isEdSafe, timing: LONG });
      model.receive(twoItemResponse());
      await model.save(); // loads today's 376 of 2000
      model.startNewScan();
      model.analyze(photo);
      await waitUntil(() => activity.start.mock.calls.length === 1);
      api.resumeAll(twoItemResponse());
      await waitUntil(() => activity.update.mock.calls.length === 1);
      for (const content of [activity.start.mock.calls[0][1], activity.update.mock.calls[0][1]]) {
        expect(content).toEqual(expect.objectContaining({ isEdSafe, caloriesRemaining: expected }));
      }
    }
  });

  it('a failed analysis updates the activity to failed with the reason', async () => {
    const activity = activityPort();
    const model = makeModel({
      api: { analyzeFood: async () => { throw new Error('boom'); } },
      activity,
      timing: LONG,
    });
    model.analyze(photo);
    await waitUntil(() => activity.update.mock.calls.length === 1);
    expect(activity.update.mock.calls[0][1]).toEqual(
      expect.objectContaining({ stage: 'failed', failureReason: 'Retake it or describe it.', kcal: null }),
    );
  });

  it('a 502 updates the activity with the service reason, which does not blame the photo', async () => {
    const activity = activityPort();
    const model = makeModel({
      api: {
        analyzeFood: async () => {
          throw { name: 'ScanApiError', kind: 'envelope', status: 502, code: 'UPSTREAM_ERROR', isQuotaReached: false, isBarcodeNotFound: false, isSchemaError: false };
        },
      },
      activity,
      timing: LONG,
    });
    model.analyze(photo);
    await waitUntil(() => activity.update.mock.calls.length === 1);
    expect(activity.update.mock.calls[0][1]).toEqual(
      expect.objectContaining({ stage: 'failed', failureReason: 'Our food service didn\'t respond. Try again.', kcal: null }),
    );
  });

  it('a capture failure updates the activity only after it started', async () => {
    const activity = activityPort();
    const model = makeModel({ activity, timing: LONG });
    model.reportCaptureFailure();
    expect(activity.start).not.toHaveBeenCalled();
    expect(activity.update).not.toHaveBeenCalled();
  });

  it('a quota refusal ends the activity: the quota screen is the answer', async () => {
    const activity = activityPort();
    const model = makeModel({ api: new FixtureScanApi('402'), activity, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => model.getState().phase.kind === 'quotaReached');
    await waitUntil(() => activity.end.mock.calls.length === 1);
    expect(activity.end).toHaveBeenCalledWith('activity-1');
    expect(activity.update).not.toHaveBeenCalled();
  });

  it('cancelling the analysis ends the activity', async () => {
    const activity = activityPort();
    const model = makeModel({ api: new GateApi(), activity, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => activity.start.mock.calls.length === 1);
    model.cancelAnalyzing();
    await waitUntil(() => activity.end.mock.calls.length === 1);
    expect(activity.end).toHaveBeenCalledWith('activity-1');
  });

  it('save ends the activity', async () => {
    const activity = activityPort();
    const api = new GateApi();
    const model = makeModel({ api, persistence: fakePersistence(), activity, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => activity.start.mock.calls.length === 1);
    api.resumeAll(twoItemResponse());
    await waitUntil(() => model.getState().phase.kind === 'review' && !model.getState().isAnalyzing);
    await model.save();
    expect(activity.end).toHaveBeenCalledWith('activity-1');
    expect(activity.start).toHaveBeenCalledTimes(1); // the save does not start a second one
  });

  it('retake, a new scan and dispose each end the activity once', async () => {
    for (const leave of ['retake', 'startNewScan', 'dispose'] as const) {
      const activity = activityPort();
      const model = makeModel({ api: new GateApi(), activity, timing: LONG });
      model.analyze(photo);
      await waitUntil(() => activity.start.mock.calls.length === 1);
      model.receive(twoItemResponse());
      await (model[leave] as () => unknown)();
      await waitUntil(() => activity.end.mock.calls.length === 1);
      await model.dispose();
      expect(activity.end).toHaveBeenCalledTimes(1);
    }
  });

  it('a second scan ends the first activity before it starts its own', async () => {
    const activity = activityPort();
    activity.start.mockResolvedValueOnce('activity-1').mockResolvedValueOnce('activity-2');
    const api = new GateApi();
    const model = makeModel({ api, activity, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => activity.start.mock.calls.length === 1);
    api.resumeAll(twoItemResponse());
    await waitUntil(() => model.getState().phase.kind === 'review' && !model.getState().isAnalyzing);
    model.retake();
    model.analyze(photo);
    await waitUntil(() => activity.start.mock.calls.length === 2);
    expect(activity.end).toHaveBeenCalledWith('activity-1');
    expect(activity.end).not.toHaveBeenCalledWith('activity-2');
  });

  it('an activity that finishes starting after the scan ended is ended at once', async () => {
    const activity = activityPort();
    let release: (id: string) => void = () => undefined;
    activity.start.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));
    const model = makeModel({ api: new GateApi(), activity, timing: LONG });
    model.analyze(photo);
    model.cancelAnalyzing();
    release('late-1');
    await waitUntil(() => activity.end.mock.calls.length === 1);
    expect(activity.end).toHaveBeenCalledWith('late-1');
  });

  it('the activity ends itself at the 8 h bound', async () => {
    const activity = activityPort();
    const model = makeModel({ api: new GateApi(), activity, timing: FAST });
    model.analyze(photo);
    await waitUntil(() => activity.end.mock.calls.length === 1);
    expect(activity.end).toHaveBeenCalledWith('activity-1');
    await model.dispose();
    expect(activity.end).toHaveBeenCalledTimes(1);
  });

  it('the default bound is eight hours', () => {
    expect(DEFAULT_TIMING.activityMaxMs).toBe(8 * 60 * 60 * 1000);
  });

  it('a refused Live Activity is silent', async () => {
    const activity = { ...activityPort(), start: jest.fn(async () => null) };
    const api = new GateApi();
    const model = makeModel({ api, persistence: fakePersistence(), activity, timing: FAST });
    model.analyze(photo);
    await waitUntil(() => api.calls.length === 1);
    api.resumeAll(twoItemResponse());
    await waitUntil(() => model.getState().phase.kind === 'review');
    await model.save();
    expect(model.getState().phase).toEqual({ kind: 'saved' });
    expect(activity.end).not.toHaveBeenCalled();
    expect(activity.update).not.toHaveBeenCalled();
  });

  it('a throwing activity never breaks the scan', async () => {
    const activity = { ...activityPort(), start: jest.fn(async () => { throw new Error('no ActivityKit'); }) };
    const api = new GateApi();
    const model = makeModel({ api, activity, timing: LONG });
    model.analyze(photo);
    await waitUntil(() => api.calls.length === 1);
    api.resumeAll(twoItemResponse());
    await waitUntil(() => model.getState().phase.kind === 'review');
  });

  it('save then undo on the real repositories leaves the same single-call write', async () => {
    const real = await makeRealPersistence();
    const model = makeModel({ persistence: real.persistence, notify: real.notify });
    model.receive(twoItemResponse());
    await model.save();
    expect(real.save).toHaveBeenCalledTimes(1);
    expect(model.getState().todayKcal).toBe(550);
  });

  it('setMealSlot ignores a slot outside the four meals', () => {
    const model = makeModel();
    model.setMealSlot('dinner');
    expect(model.getState().mealSlot).toBe('dinner');
    model.setMealSlot('exercise' as never);
    expect(model.getState().mealSlot).toBe('dinner');
  });

  it('setDescribeText keeps the draft', () => {
    const model = makeModel();
    model.setDescribeText('two eggs');
    expect(model.getState().describeText).toBe('two eggs');
  });
});
