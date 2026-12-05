/**
 * The real values of the React environment: the app's data environment, session store, API client
 * factory, clock, flags, telemetry seam and account reset. Kept apart from `appEnvironment.tsx` so a
 * test provides its own values and no native module loads through the provider.
 */
import { LiveScanApi, resolveBaseUrl, createLiveFoodSearchApi, type CoachCalApi, type FoodSearchApi } from '../data/api';
import { createEntitlementApi as createLiveEntitlementApi, type EntitlementApi } from '../data/api/entitlementClient';
import { getSessionStore } from '../data/auth';
import { getDataEnvironment } from '../data/environment';
import { getDebugFlags } from '../debug/launchArgs';
import { configureEntitlementStore, refreshEntitlement } from '../features/billing/entitlementStore';
import { FixtureEntitlementApi, FixtureFoodSearchApi, FixtureScanApi, resolveEntitlementScenario, resolveFixtureScenario } from '../testing';
import { resetAccount, type AccountResetOptions } from './accountReset';
import { createAccountResetDeps } from './accountResetDeps';
import type { AppEnvironment } from './appEnvironment';
import { getRootController } from './rootRuntime';
import { createTelemetry } from './telemetry';

/**
 * Holds every scan answer, success or failure, back by `delayMs` (`--ccScanDelayMs`, U-93). It lives here, around
 * the one seam the composition root chooses, so no feature reads a process argument (standing order 19).
 */
export function withScanDelay(api: CoachCalApi, delayMs: number): CoachCalApi {
  return {
    analyzeFood: async (request) => {
      try {
        return await api.analyzeFood(request);
      } finally {
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }
    },
  };
}

/** Which scan client the flags choose: the fixture one only under a named scenario, else the live one. */
export type ScanClientKind = 'fixture' | 'live';

/**
 * The one rule of the scan client choice, shared by `createScanApi()` and the scan route (which builds
 * its own client): `--ccFixtureCapture` swaps the camera only — the API client is chosen apart from it
 * (Swift: the fixture capture service replaces the camera; the client follows the scenario).
 */
export function scanClientKind({ scenario }: { scenario: string | null }): ScanClientKind {
  return scenario !== null ? 'fixture' : 'live';
}

/**
 * The scan client the flags pick, before the entitlement wrap: the fixture when `--ccScanScenario`
 * names a scenario (or the route's dev query parameter does — the Swift `--ccScanScenario` form),
 * else the live one (`scanClientKind` is the rule the route no longer re-implements), held back by
 * `--ccScanDelayMs` when the flag asks (U-93b).
 */
export function scanApiFromFlags(scenarioParam: string | null = null): CoachCalApi {
  const flags = getDebugFlags();
  const scenario = flags.scanScenario ?? scenarioParam;
  const fixture = scanClientKind({ scenario }) === 'fixture' ? scenario : null;
  const api: CoachCalApi =
    fixture !== null
      ? new FixtureScanApi(resolveFixtureScenario(['--ccScanScenario', fixture]))
      : new LiveScanApi({ auth: getSessionStore().bearer, baseUrl: resolveBaseUrl() });
  return flags.scanDelayMs === null ? api : withScanDelay(api, flags.scanDelayMs);
}

/**
 * The scan API of the current flags: `scanApiFromFlags()` wrapped so every settled scan response is
 * followed by one entitlement refresh (`withEntitlementRefresh`, U-108), so the pill of the next
 * screen reads what the scan just changed. The scan route takes this same client (its dev query
 * parameter rides along); no view, route or model builds a scan client any more.
 */
export function createScanApi(scenarioParam: string | null = null): CoachCalApi {
  return withEntitlementRefresh(scanApiFromFlags(scenarioParam));
}

/** Which entitlement client the flags choose: the fixture one only under a named scenario, else the live one. */
export type EntitlementClientKind = 'fixture' | 'live';

export function entitlementClientKind({ scenario }: { scenario: string | null }): EntitlementClientKind {
  return scenario !== null ? 'fixture' : 'live';
}

/**
 * The entitlement API of the current flags: the fixture when `--ccEntitlementScenario` names a
 * scenario, else the live one over the session bearer (U-108).
 */
export function createEntitlementApi(): EntitlementApi {
  const flags = getDebugFlags();
  return entitlementClientKind({ scenario: flags.entitlementScenario }) === 'fixture'
    ? new FixtureEntitlementApi(resolveEntitlementScenario(flags.entitlementScenario))
    : createLiveEntitlementApi({ auth: getSessionStore().bearer, baseUrl: resolveBaseUrl() });
}

/**
 * The one wrap of the scan seam (U-108): every settled scan response — a 200 or a typed failure such
 * as the 402 — is followed by one entitlement refresh. It lives in the composition root, so no
 * feature reads a process argument and the scan model stays plain (standing order 19).
 */
export function withEntitlementRefresh(api: CoachCalApi, refresh: () => void = refreshEntitlement): CoachCalApi {
  return {
    analyzeFood: async (request) => {
      try {
        return await api.analyzeFood(request);
      } finally {
        refresh();
      }
    },
  };
}

/**
 * The session reader the entitlement store uses. Under `--ccEntitlementScenario` the fixture client
 * answers for an evidence persona, so the reader reports a session — a run past sign-in is exactly
 * the state the scenarios represent, and without it the store would hold the snapshot at unknown and
 * the flow could not shoot the pill at all. Without the flag it is the real session store.
 */
export function entitlementSessionReader(): () => unknown {
  return () =>
    getDebugFlags().entitlementScenario !== null
      ? { id: 'fixture-persona' }
      : getSessionStore().getSession();
}

/** The offline answer of `--ccForceOffline`: the typed miss, reached without a request. */
const OFFLINE_FOOD_SEARCH_API: FoodSearchApi = {
  searchFood: async () => ({ kind: 'not_found' }),
};

/**
 * The food search for one resolved scenario (U-110), chosen like the scan client: the fixture when the
 * scenario is named (a scan scenario makes the search a fixture too), else the live client;
 * `--ccForceOffline` answers the typed miss without a request. The scan route passes the scenario it
 * resolved from the flags plus its query parameters; the composition root passes the flag alone.
 */
export function createFoodSearchApiFor(scenario: string | null): FoodSearchApi {
  if (getDebugFlags().forceOffline) return OFFLINE_FOOD_SEARCH_API;
  return scanClientKind({ scenario }) === 'fixture'
    ? new FixtureFoodSearchApi()
    : createLiveFoodSearchApi({ auth: getSessionStore().bearer, baseUrl: resolveBaseUrl() });
}

/** The food search of the current flags. */
export function createFoodSearchApi(): FoodSearchApi {
  return createFoodSearchApiFor(getDebugFlags().scanScenario);
}

/** `openScan` is the router's: the layout passes it in, because only a component can reach the router. */
export function createAppEnvironment(openScan: () => void): AppEnvironment {
  const telemetry = createTelemetry();
  // The entitlement store's client and session reader (U-108): configured here where the flags and
  // the session store are the composition root's own. The client is a factory, read at refresh time —
  // this configure runs before the launch sequence has applied the launch arguments, so an eagerly
  // built client would be frozen on the no-flag choice. The triggers (app start, foreground,
  // sign-in, a settled scan) are wired in rootRuntime.ts and around createScanApi().
  configureEntitlementStore({
    api: () => createEntitlementApi(),
    session: entitlementSessionReader(),
  });
  return {
    data: getDataEnvironment,
    session: getSessionStore(),
    createApi: createScanApi,
    now: () => {
      const fixed = getDebugFlags().fixedClock;
      return fixed === null ? new Date() : new Date(fixed);
    },
    flags: getDebugFlags,
    telemetry,
    openScan,
    resetLocalData: (options?: AccountResetOptions) =>
      resetAccount(createAccountResetDeps(() => getRootController().handleReset()), options),
  };
}
