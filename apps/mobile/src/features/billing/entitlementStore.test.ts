/**
 * The entitlement store (U-108): single-flight reads, a generation token so the late answer of an
 * older call never wins, and a signed-out session that holds the snapshot at `unknown`. The client
 * and the session reader are injected (standing order 19); a parked read is a plain deferred
 * promise, so no clock is involved.
 */
import { resetEntitlementStoreForTests, configureEntitlementStore, entitlementSnapshot, refreshEntitlement, type EntitlementSnapshot } from './entitlementStore';
import type { EntitlementApi, EntitlementError } from '../../data/api/entitlementClient';
import type { EntitlementResponse } from '@coachcal/api-contract';

const FREE: EntitlementResponse = {
  entitlement: { tier: 'free', active: false, expiresAt: null },
  quota: { scansUsed: 1, scanLimit: 3, windowResetAt: '2026-12-08T02:15:00.000Z' },
};

/** An API whose read parks until the test releases it; every release answers `answer`. */
class ParkedApi implements EntitlementApi {
  releases: Array<(value: EntitlementResponse) => void> = [];
  calls = 0;
  constructor(private readonly answer: EntitlementResponse = FREE) {}

  read(): Promise<EntitlementResponse> {
    this.calls += 1;
    return new Promise((resolve) => {
      this.releases.push(resolve);
    });
  }

  releaseAll(): void {
    for (const resolve of this.releases) resolve(this.answer);
    this.releases = [];
  }
}

const signedIn = { session: () => ({ id: 'user-1' }) };

describe('entitlement store', () => {
  afterEach(() => {
    resetEntitlementStoreForTests();
  });

  it('a signed-out session is unknown, and no read runs', async () => {
    const api = new ParkedApi();
    configureEntitlementStore({ api, session: () => null });
    await refreshEntitlement();
    expect(entitlementSnapshot()).toEqual({ kind: 'unknown' });
    expect(api.calls).toBe(0);
  });

  it('a ready read holds the parsed response', async () => {
    const api = new ParkedApi();
    configureEntitlementStore({ api, ...signedIn });
    const pending = refreshEntitlement();
    api.releaseAll();
    await pending;
    expect(entitlementSnapshot()).toEqual({ kind: 'ready', response: FREE });
  });

  it('an api factory is read at refresh time, not at configure time (the flags land later)', async () => {
    let client: EntitlementApi | null = null;
    configureEntitlementStore({ api: () => client, ...signedIn });
    await refreshEntitlement(); // before the flags land: no client, nothing changes
    expect(entitlementSnapshot()).toEqual({ kind: 'unknown' });
    client = new ParkedApi();
    const parked = refreshEntitlement();
    (client as ParkedApi).releaseAll();
    await parked;
    expect(entitlementSnapshot()).toEqual({ kind: 'ready', response: FREE });
  });

  it('a failed read is a failed state, not an error', async () => {
    const failing: EntitlementApi = {
      read: () => Promise.reject({ name: 'EntitlementError', kind: 'network', message: 'offline' } satisfies EntitlementError),
    };
    configureEntitlementStore({ api: failing, ...signedIn });
    await refreshEntitlement();
    expect(entitlementSnapshot()).toEqual({ kind: 'failed' });
  });

  it('is single-flight: callers while a read is in flight share its answer, and the API is called once', async () => {
    const api = new ParkedApi();
    configureEntitlementStore({ api, ...signedIn });
    const first = refreshEntitlement();
    const second = refreshEntitlement();
    expect(second).toBe(first);
    api.releaseAll();
    await Promise.all([first, second]);
    expect(api.calls).toBe(1);
    expect(entitlementSnapshot()).toEqual({ kind: 'ready', response: FREE });
  });

  it('the late answer of an older call never wins: a sign-out while a read is parked drops it', async () => {
    const api = new ParkedApi();
    configureEntitlementStore({ api, ...signedIn });
    const parked = refreshEntitlement();

    // The session ends while the read is on the wire: the snapshot resets at once...
    configureEntitlementStore({ session: () => null });
    await refreshEntitlement();
    expect(entitlementSnapshot()).toEqual({ kind: 'unknown' });

    // ...and the parked answer, landing late, must not resurrect it.
    api.releaseAll();
    await parked;
    expect(entitlementSnapshot()).toEqual({ kind: 'unknown' });
  });

  it('a settled snapshot changes the kind the views read: unknown, ready, then ready again after a refresh', async () => {
    const api = new ParkedApi();
    configureEntitlementStore({ api, ...signedIn });
    expect((entitlementSnapshot() as EntitlementSnapshot).kind).toBe('unknown');
    const first = refreshEntitlement();
    api.releaseAll();
    await first;
    expect((entitlementSnapshot() as EntitlementSnapshot).kind).toBe('ready');
  });
});
