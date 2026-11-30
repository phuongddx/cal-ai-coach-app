/**
 * The real values of the React environment: the app's data environment, session store, API client
 * factory, clock, flags, telemetry seam and account reset. Kept apart from `appEnvironment.tsx` so a
 * test provides its own values and no native module loads through the provider.
 */
import { LiveScanApi, resolveBaseUrl, type CoachCalApi } from '../data/api';
import { getSessionStore } from '../data/auth';
import { getDataEnvironment } from '../data/environment';
import { getDebugFlags } from '../debug/launchArgs';
import { FixtureScanApi, resolveFixtureScenario } from '../testing';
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

/** The scan API of the current flags: the fixture when a scenario or fixture capture is on, else the live one. */
export function createScanApi(): CoachCalApi {
  const flags = getDebugFlags();
  const api: CoachCalApi =
    flags.scanScenario !== null || flags.fixtureCapture
      ? new FixtureScanApi(resolveFixtureScenario(flags.scanScenario === null ? [] : ['--ccScanScenario', flags.scanScenario]))
      : new LiveScanApi({ auth: getSessionStore().bearer, baseUrl: resolveBaseUrl() });
  return flags.scanDelayMs === null ? api : withScanDelay(api, flags.scanDelayMs);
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
