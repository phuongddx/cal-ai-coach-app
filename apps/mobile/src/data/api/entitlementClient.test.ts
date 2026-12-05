/**
 * The entitlement client (U-108): GET /v1/entitlement over the bearer seam, parsed with
 * EntitlementResponseSchema. The two goldens are the contract's own fixtures; a 401 refreshes once
 * and retries once (the shared apiRequest rule); a body that carries a key the contract does not
 * know fails as an invalidResponse — never shown as a figure.
 */
import { createMockFetch } from '../../testing/mockFetch';
import { createEntitlementApi, isEntitlementError, type EntitlementError } from './entitlementClient';

const baseUrl = 'http://api.test';
const auth = { token: async () => 'access-token' };

const FREE_GOLDEN = require('../../../../../packages/api-contract/golden/entitlement-free-200.golden.json');
const PREMIUM_GOLDEN = require('../../../../../packages/api-contract/golden/entitlement-premium-200.golden.json');

async function errorOf(promise: Promise<unknown>): Promise<EntitlementError> {
  try {
    await promise;
  } catch (error) {
    expect(isEntitlementError(error)).toBe(true);
    return error as EntitlementError;
  }
  throw new Error('expected an EntitlementError');
}

describe('entitlement client', () => {
  it('reads GET /v1/entitlement and parses the free golden: 1 of 3 used, window reset named', async () => {
    const fetchImpl = createMockFetch({ json: FREE_GOLDEN });
    const response = await createEntitlementApi({ auth, baseUrl, fetchImpl }).read();
    expect(response).toEqual(FREE_GOLDEN);
    expect(fetchImpl.calls[0]).toMatchObject({ path: '/v1/entitlement', method: 'GET' });
    expect(fetchImpl.calls[0]?.headers['authorization']).toBe('Bearer access-token');
  });

  it('parses the premium golden: an active entitlement with a null quota', async () => {
    const fetchImpl = createMockFetch({ json: PREMIUM_GOLDEN });
    await expect(createEntitlementApi({ auth, baseUrl, fetchImpl }).read()).resolves.toEqual(PREMIUM_GOLDEN);
  });

  it('a 401 refreshes the session once and retries once', async () => {
    let token = 'expired';
    const refresh = jest.fn(async () => {
      token = 'fresh';
      return true;
    });
    const fetchImpl = createMockFetch((request) =>
      request.headers['authorization'] === 'Bearer fresh'
        ? { json: FREE_GOLDEN }
        : { status: 401, json: { error: { code: 'UNAUTHORIZED' } } },
    );

    const response = await createEntitlementApi({ auth: { token: async () => token, refresh }, baseUrl, fetchImpl }).read();

    expect(response).toEqual(FREE_GOLDEN);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchImpl.calls).toHaveLength(2);
  });

  it('a response body with an unknown key fails the contract as an invalid response', async () => {
    const fetchImpl = createMockFetch({
      json: { ...FREE_GOLDEN, surprise: true },
    });
    const error = await errorOf(createEntitlementApi({ auth, baseUrl, fetchImpl }).read());
    expect(error.kind).toBe('invalidResponse');
  });
});
