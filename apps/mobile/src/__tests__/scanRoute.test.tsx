/**
 * The scan route takes the composition root's scan client (U-108 rework): a scan through the route
 * settles into exactly one entitlement read, so the pill of the next screen reads what the scan
 * changed. Before the fix the route built its own client (U-93b), and its scans never refreshed the
 * entitlement store. The route file lives in `src/app/`, so this test sits outside it (every file
 * there is a route).
 */
jest.mock('expo-router', () => ({
  useRouter: () => ({ canGoBack: () => false, back: () => undefined, replace: () => undefined, push: () => undefined }),
  useLocalSearchParams: () => ({}),
}));
// The data environment reads its database handle through the sync runtime (the route's repositories
// all take it from `getDataEnvironment()`), so the runtime is a fake over a real sql.js database —
// the same shape the rootRuntime test uses. Nothing syncs in this test: no trigger ever starts.
const holder: { current: { db: unknown } | null } = { current: null };
jest.mock('../data/sync/runtime', () => ({
  notifyLocalMutation: () => undefined,
  getSyncRuntime: async () => ({
    db: holder.current?.db,
    engine: { setForcedOffline: async () => undefined },
    subscribe: () => () => undefined,
    startTriggers: () => ({ stop: () => undefined }),
    notifyLocalWrite: () => undefined,
    syncNow: () => undefined,
    store: {
      outboxCount: async () => 0,
      cursor: async () => 0,
      quarantinedOperations: async () => [],
      reset: async () => undefined,
    },
  }),
}));
// The composition root pulls in the widget and account-reset wiring (native modules); the route only
// needs its scan-client seam.
jest.mock('../platform/accountResetDeps', () => ({ createAccountResetDeps: jest.fn() }));
jest.mock('../data/widget/WidgetSnapshotPublisher', () => ({
  publish: jest.fn(),
  startForegroundReload: () => ({ remove: () => undefined }),
}));

import { render, screen, userEvent } from '@testing-library/react-native';

import ScanRoute from '../app/scan';
import { resetAuthForTests } from '../data/auth';
import { resetDataEnvironmentForTests } from '../data/environment';
import { createRepoFixture } from '../data/repos/testing/fixtures';
import { resetDebugFlagsForTests, setDebugFlags } from '../debug/launchArgs';
import {
  configureEntitlementStore,
  entitlementSnapshot,
  resetEntitlementStoreForTests,
} from '../features/billing/entitlementStore';
import type { EntitlementApi } from '../data/api/entitlementClient';
import type { EntitlementResponse } from '@coachcal/api-contract';
import { FixtureEntitlementApi } from '../testing';
import { waitUntil } from '../features/scan/scanTestKit';

/** The fixture entitlement read with a call counter: the proof that one settled scan reads once. */
class CountingEntitlementApi implements EntitlementApi {
  calls = 0;
  private readonly inner = new FixtureEntitlementApi('free');
  read(): Promise<EntitlementResponse> {
    this.calls += 1;
    return this.inner.read();
  }
}

describe('scan route (U-108 rework)', () => {
  let entitlementApi: CountingEntitlementApi;

  beforeEach(async () => {
    if (holder.current === null) holder.current = { db: (await createRepoFixture()).db };
    resetAuthForTests();
    resetDataEnvironmentForTests();
    resetDebugFlagsForTests();
    resetEntitlementStoreForTests();
    // The fixture capture and scan answer at once; no camera, no server.
    setDebugFlags({ scanScenario: '200', fixtureCapture: true });
    entitlementApi = new CountingEntitlementApi();
    configureEntitlementStore({ api: entitlementApi, session: () => ({ id: 'user-1' }) });
  });

  afterEach(() => {
    resetEntitlementStoreForTests();
  });

  it('a scan through the route triggers one entitlement refresh after the response', async () => {
    await render(<ScanRoute />);
    expect(
      await screen.findByTestId('scan.fixtureFeed', { includeHiddenElements: true }, { timeout: 30_000 }),
    ).toBeOnTheScreen();
    expect(entitlementSnapshot().kind).toBe('unknown');
    expect(entitlementApi.calls).toBe(0); // nothing refreshes before a scan

    await userEvent.press(screen.getByTestId('scan.shutter'));
    await waitUntil(() => entitlementSnapshot().kind === 'ready', 30_000);
    expect(await screen.findByText('464 kcal', {}, { timeout: 30_000 })).toBeOnTheScreen(); // the review is up
    expect(entitlementApi.calls).toBe(1); // one settled scan, one refresh
    expect(entitlementSnapshot()).toMatchObject({ kind: 'ready', response: { quota: { scansUsed: 1, scanLimit: 3 } } });
  }, 60_000);

  it('a scan that fails still refreshes once: the 402 is the answer the pill must re-read', async () => {
    setDebugFlags({ scanScenario: '402', fixtureCapture: true });
    await render(<ScanRoute />);
    expect(
      await screen.findByTestId('scan.fixtureFeed', { includeHiddenElements: true }, { timeout: 30_000 }),
    ).toBeOnTheScreen();

    await userEvent.press(screen.getByTestId('scan.shutter'));
    await waitUntil(() => entitlementSnapshot().kind === 'ready', 30_000);
    expect(entitlementApi.calls).toBe(1);
  }, 60_000);
});
