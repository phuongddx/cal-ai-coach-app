/**
 * The real values of the React environment: the app's data environment, session store, API client
 * factory, clock, flags, telemetry seam and account reset. Kept apart from `appEnvironment.tsx` so a
 * test provides its own values and no native module loads through the provider.
 */
import { LiveScanApi, resolveBaseUrl, createLiveFoodSearchApi, type CoachCalApi, type FoodSearchApi } from '../data/api';
import { getSessionStore } from '../data/auth';
import { getDataEnvironment } from '../data/environment';
import { getDebugFlags } from '../debug/launchArgs';
import { FixtureFoodSearchApi, FixtureScanApi, resolveFixtureScenario } from '../testing';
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
 * The scan API of the current flags: the fixture when `--ccScanScenario` names a scenario, else the
 * live one (`scanClientKind` is the rule; the scan route applies it to the client it builds itself).
 */
export function createScanApi(): CoachCalApi {
  const flags = getDebugFlags();
  const scenario = scanClientKind({ scenario: flags.scanScenario }) === 'fixture' ? flags.scanScenario : null;
  const api: CoachCalApi =
    scenario !== null
      ? new FixtureScanApi(resolveFixtureScenario(['--ccScanScenario', scenario]))
      : new LiveScanApi({ auth: getSessionStore().bearer, baseUrl: resolveBaseUrl() });
  return flags.scanDelayMs === null ? api : withScanDelay(api, flags.scanDelayMs);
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
