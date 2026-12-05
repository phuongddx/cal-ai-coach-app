/**
 * The fixture entitlement client (U-108): answers the scenarios the evidence flows shoot, with the
 * figures the brief pins in its table. Every ready answer parses with EntitlementResponseSchema, so
 * the fixture can never hand the views a shape the live client would reject. `error` is a failed
 * read (a network failure), the state where the app draws nothing.
 */
import { EntitlementResponseSchema, type EntitlementResponse } from '@coachcal/api-contract';

import type { EntitlementApi, EntitlementError } from '../data/api/entitlementClient';

export type EntitlementFixtureScenario = 'free' | 'free-low' | 'free-exhausted' | 'premium' | 'error';

export const ENTITLEMENT_SCENARIOS = ['free', 'free-low', 'free-exhausted', 'premium', 'error'] as const;

export const ENTITLEMENT_SCENARIO_LAUNCH_ARGUMENT = '--ccEntitlementScenario';

/**
 * `--ccEntitlementScenario <name>` from the launch arguments; anything unknown or missing leaves the
 * live client answering (the caller in appEnvironmentDeps reads the flag, never this file).
 */
export function resolveEntitlementScenario(scenario: string | null): EntitlementFixtureScenario {
  return ENTITLEMENT_SCENARIOS.find((name) => name === scenario) ?? 'free';
}

/** The figures of each scenario: used of a 3-scan window, `null` reset until the first scan. */
const TABLE: Record<Exclude<EntitlementFixtureScenario, 'error' | 'premium'>, { scansUsed: number; scanLimit: number }> = {
  free: { scansUsed: 1, scanLimit: 3 }, // free = 1 of 3 used (the free golden's figures)
  'free-low': { scansUsed: 2, scanLimit: 3 },
  'free-exhausted': { scansUsed: 3, scanLimit: 3 },
};

function freeResponse(scenario: keyof typeof TABLE): EntitlementResponse {
  return EntitlementResponseSchema.parse({
    entitlement: { tier: 'free', active: false, expiresAt: null },
    quota: { ...TABLE[scenario], windowResetAt: '2026-12-08T02:15:00.000Z' },
  });
}

const PREMIUM_RESPONSE: EntitlementResponse = EntitlementResponseSchema.parse({
  entitlement: { tier: 'premium', active: true, expiresAt: '2027-01-01T00:00:00.000Z' },
  quota: null,
});

export class FixtureEntitlementApi implements EntitlementApi {
  constructor(
    private readonly scenario: EntitlementFixtureScenario = 'free',
    /** Test seam: what the failed read throws. */
    private readonly failure: EntitlementError = {
      name: 'EntitlementError',
      kind: 'network',
      message: 'the fixture entitlement read failed',
    },
  ) {}

  async read(): Promise<EntitlementResponse> {
    if (this.scenario === 'error') throw this.failure;
    if (this.scenario === 'premium') return PREMIUM_RESPONSE;
    return freeResponse(this.scenario);
  }
}
