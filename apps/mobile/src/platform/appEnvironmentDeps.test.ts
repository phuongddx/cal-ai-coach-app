/**
 * The scan client choice of `createScanApi()` and the scan delay of the debug flag `--ccScanDelayMs` (U-93).
 * The fixture client is chosen only under `--ccScanScenario`, the live one otherwise — `--ccFixtureCapture`
 * swaps the camera alone. Jest twin of the Swift rule that the fixture capture service replaces the camera while
 * the API client is chosen apart from it (U-92 defect 2). The delay is applied once around the API seam the
 * composition root chooses, never in a feature (standing order 19).
 */
// The composition root pulls in the widget and account-reset wiring (native modules); only the API seam is under test.
jest.mock('./accountResetDeps', () => ({ createAccountResetDeps: jest.fn() }));
jest.mock('./rootRuntime', () => ({ getRootController: jest.fn() }));

import { LiveScanApi, type CoachCalApi } from '../data/api';
import { buildScanRequest } from '../data/api/scanClient';
import { resetDebugFlagsForTests, setDebugFlags } from '../debug/launchArgs';
import { configureEntitlementStore, entitlementSnapshot, resetEntitlementStoreForTests } from '../features/billing/entitlementStore';
import { FixtureEntitlementApi, FixtureScanApi, createMockFetch } from '../testing';
import { createEntitlementApi, createFoodSearchApiFor, createScanApi, entitlementClientKind, entitlementSessionReader, scanApiFromFlags, scanClientKind, withEntitlementRefresh, withScanDelay } from './appEnvironmentDeps';

const request = () => buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' });

afterEach(() => {
  jest.useRealTimers();
  resetDebugFlagsForTests();
});

describe('scanClientKind — the rule both client builders share', () => {
  it('names the fixture client when a scenario is set', () => {
    expect(scanClientKind({ scenario: '200' })).toBe('fixture');
    expect(scanClientKind({ scenario: '402' })).toBe('fixture');
  });

  it('names the live client when no scenario is set (the camera flags are not an input)', () => {
    expect(scanClientKind({ scenario: null })).toBe('live');
  });
});

describe('scanApiFromFlags picks the scan client from the flags', () => {
  beforeEach(() => {
    resetDebugFlagsForTests();
  });

  it('returns the fixture client when --ccScanScenario names a scenario', () => {
    setDebugFlags({ scanScenario: '200' });
    expect(scanApiFromFlags()).toBeInstanceOf(FixtureScanApi);
  });

  it('returns the live client when only --ccFixtureCapture is set (the camera swaps alone)', () => {
    setDebugFlags({ fixtureCapture: true });
    expect(scanApiFromFlags()).toBeInstanceOf(LiveScanApi);
  });

  it('returns the live client when no scan flag is set', () => {
    expect(scanApiFromFlags()).toBeInstanceOf(LiveScanApi);
  });
});

describe('withScanDelay', () => {
  it('waits the delay before it answers, and answers with what the seam answered', async () => {
    jest.useFakeTimers();
    const answer = { scanId: 'x' } as unknown as Awaited<ReturnType<CoachCalApi['analyzeFood']>>;
    const inner: CoachCalApi = { analyzeFood: jest.fn(async () => answer) };
    const api = withScanDelay(inner, 4000);

    let settled = false;
    const pending = api.analyzeFood(request()).then((response) => {
      settled = true;
      return response;
    });
    await jest.advanceTimersByTimeAsync(3999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBe(answer);
  });

  it('passes the request through unchanged', async () => {
    jest.useFakeTimers();
    const analyzeFood = jest.fn(async () => ({}) as never);
    const req = request();
    const pending = withScanDelay({ analyzeFood }, 10).analyzeFood(req);
    await jest.advanceTimersByTimeAsync(10);
    await pending;
    expect(analyzeFood).toHaveBeenCalledWith(req);
  });

  it('delays a failure the same way: the error reaches the caller after the wait', async () => {
    jest.useFakeTimers();
    const failure = { name: 'ScanApiError' };
    const api = withScanDelay({ analyzeFood: async () => Promise.reject(failure) }, 500);
    let reason: unknown = null;
    const pending = api.analyzeFood(request()).catch((error) => {
      reason = error;
    });
    await jest.advanceTimersByTimeAsync(499);
    expect(reason).toBeNull();
    await jest.advanceTimersByTimeAsync(1);
    await pending;
    expect(reason).toBe(failure);
  });
});

describe('createScanApi with --ccScanDelayMs', () => {
  it('answers at once without a delay flag', async () => {
    setDebugFlags({ fixtureCapture: true, scanScenario: '200' });
    const response = await createScanApi().analyzeFood(request());
    expect(response.kind).toBe('photo');
  });

  it('holds the fixture answer back by the flag', async () => {
    jest.useFakeTimers();
    setDebugFlags({ fixtureCapture: true, scanScenario: '200', scanDelayMs: 4000 });
    let settled = false;
    const pending = createScanApi()
      .analyzeFood(request())
      .then((response) => {
        settled = true;
        return response;
      });
    await jest.advanceTimersByTimeAsync(3999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect((await pending).kind).toBe('photo');
  });
});

describe('entitlementClientKind — the rule the entitlement builder shares with the scan one', () => {
  it('names the fixture client when a scenario is set, the live one otherwise', () => {
    expect(entitlementClientKind({ scenario: 'free' })).toBe('fixture');
    expect(entitlementClientKind({ scenario: null })).toBe('live');
  });

  it('createEntitlementApi picks the fixture table under --ccEntitlementScenario', () => {
    setDebugFlags({ entitlementScenario: 'free-low' });
    expect(createEntitlementApi()).toBeInstanceOf(FixtureEntitlementApi);
  });

  it('createEntitlementApi picks the live client when no scenario is set', () => {
    expect(createEntitlementApi()).not.toBeInstanceOf(FixtureEntitlementApi);
    expect(typeof createEntitlementApi().read).toBe('function');
  });

  it('the entitlement session reader reports a session under a scenario (the evidence persona) and the real session otherwise', () => {
    setDebugFlags({ entitlementScenario: 'free' });
    expect(entitlementSessionReader()()).toEqual({ id: 'fixture-persona' });
    resetDebugFlagsForTests();
    expect(entitlementSessionReader()()).toBeNull(); // the test wiring holds no session
  });
});

describe('withEntitlementRefresh (U-108)', () => {
  afterEach(() => {
    resetEntitlementStoreForTests();
  });

  it('a settled analyze is followed by one entitlement refresh, and the answer passes through', async () => {
    const refresh = jest.fn();
    const answer = { scanId: 'x' } as unknown as Awaited<ReturnType<CoachCalApi['analyzeFood']>>;
    const inner: CoachCalApi = { analyzeFood: jest.fn(async () => answer) };
    await expect(withEntitlementRefresh(inner, refresh).analyzeFood(request())).resolves.toBe(answer);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('a failing analyze still refreshes (the 402 is exactly the answer the pill must re-read)', async () => {
    const refresh = jest.fn();
    const failure = { name: 'ScanApiError' };
    const pending = withEntitlementRefresh({ analyzeFood: async () => Promise.reject(failure) }, refresh).analyzeFood(request());
    await expect(pending).rejects.toBe(failure);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('createScanApi settles into a store read: a scan on the fixture updates the snapshot through the real refresh', async () => {
    configureEntitlementStore({ api: new FixtureEntitlementApi('free'), session: () => ({ id: 'user-1' }) });
    setDebugFlags({ fixtureCapture: true, scanScenario: '200' });
    await createScanApi().analyzeFood(request());
    expect(entitlementSnapshot().kind).toBe('ready');
    });
});

describe('createFoodSearchApiFor — the picker\'s server search follows the same flags (U-110)', () => {
  let originalFetch: typeof fetch;
  beforeEach(() => {
    originalFetch = global.fetch;
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('a scan scenario selects the fixture table: chicken grounds, anything else is the typed miss', async () => {
    setDebugFlags({ scanScenario: '200-unresolved' });
    const api = createFoodSearchApiFor('200-unresolved');
    await expect(api.searchFood('chicken')).resolves.toMatchObject({ source: 'fdc', cacheKey: 'fdc:search:chicken' });
    await expect(api.searchFood('chicken-rice')).resolves.toEqual({ kind: 'not_found' });
  });

  it('--ccForceOffline answers the typed miss and makes no request (the fake fetch counts calls)', async () => {
    const fetchImpl = createMockFetch({ json: { results: [] } });
    global.fetch = fetchImpl as typeof fetch;
    setDebugFlags({ forceOffline: true });
    const api = createFoodSearchApiFor(null);
    await expect(api.searchFood('chicken')).resolves.toEqual({ kind: 'not_found' });
    expect(fetchImpl.calls).toHaveLength(0);
  });

  it('no scenario picks the live client over the real fetch seam', async () => {
    const fetchImpl = createMockFetch({ json: { results: [] } });
    global.fetch = fetchImpl as typeof fetch;
    setDebugFlags({});
    const api = createFoodSearchApiFor(null);
    // The live answer fails the empty contract, but the ask itself went out.
    await api.searchFood('chicken').catch(() => undefined);
    expect(fetchImpl.calls).toHaveLength(1);
    expect(fetchImpl.calls[0]).toMatchObject({ method: 'POST', path: '/v1/foods/search' });
  });
});
