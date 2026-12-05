/**
 * The fixture entitlement table (U-108): free = 1 of 3 used, free-low = 2 of 3, free-exhausted = 3
 * of 3, premium = an active entitlement with a null quota, error = a failed read. Every ready
 * answer is parsed with the contract the live client uses, so the fixture cannot hand the views a
 * shape the server would never send.
 */
import { resolveEntitlementScenario, FixtureEntitlementApi, ENTITLEMENT_SCENARIOS } from './fixtureEntitlementApi';

describe('fixture entitlement api', () => {
  it('free answers 1 of 3 used with a window reset, on the free tier', async () => {
    const response = await new FixtureEntitlementApi('free').read();
    expect(response.entitlement).toEqual({ tier: 'free', active: false, expiresAt: null });
    expect(response.quota).toEqual({ scansUsed: 1, scanLimit: 3, windowResetAt: '2026-12-08T02:15:00.000Z' });
  });

  it('free-low answers 2 of 3 used', async () => {
    const response = await new FixtureEntitlementApi('free-low').read();
    expect(response.quota).toMatchObject({ scansUsed: 2, scanLimit: 3 });
  });

  it('free-exhausted answers 3 of 3 used', async () => {
    const response = await new FixtureEntitlementApi('free-exhausted').read();
    expect(response.quota).toMatchObject({ scansUsed: 3, scanLimit: 3 });
  });

  it('premium answers an active entitlement with a null quota', async () => {
    const response = await new FixtureEntitlementApi('premium').read();
    expect(response.entitlement).toEqual({ tier: 'premium', active: true, expiresAt: '2027-01-01T00:00:00.000Z' });
    expect(response.quota).toBeNull();
  });

  it('error is a failed read: the read rejects', async () => {
    await expect(new FixtureEntitlementApi('error').read()).rejects.toMatchObject({ name: 'EntitlementError', kind: 'network' });
  });

  it('an unknown scenario name resolves to free (the standard pill)', () => {
    expect(resolveEntitlementScenario('free')).toBe('free');
    expect(resolveEntitlementScenario('surprise')).toBe('free');
    expect(resolveEntitlementScenario(null)).toBe('free');
    expect(ENTITLEMENT_SCENARIOS).toEqual(['free', 'free-low', 'free-exhausted', 'premium', 'error']);
  });
});
