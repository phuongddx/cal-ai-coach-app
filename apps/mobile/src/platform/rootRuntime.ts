/**
 * The real wiring of the launch sequence and the root gate: the app's database, session store, sync
 * runtime and data binding. Kept apart from the pure modules (`launchSequence.ts`,
 * `rootController.ts`) so Jest proves the rules without a native module; `_layout.tsx` is the only
 * caller. Nothing native runs at import time: every step opens its module when it is called.
 */
import { startDataBinding } from '../data/binding';
import { getSessionStore } from '../data/auth';
import { getDataEnvironment } from '../data/environment';
import { createDiaryDetailRepository } from '../data/repos/diaryDetailRepository';
import { getSyncRuntime } from '../data/sync/runtime';
import { getDebugFlags, subscribeDebugFlags } from '../debug/launchArgs';
import { edSafeMode, setEdSafeMode } from '../design/edSafe';
import { refreshEntitlement } from '../features/billing/entitlementStore';
import { deleteAllRows } from './accountReset';
import { createRootController, type RootController, type RootControllerDeps } from './rootController';
import { loggedMealSlotsToday } from './notifications/loggedMealSlots';
import { startNotificationRefresh } from './notifications/notificationBinding';
import {
  createNotificationRefresher,
  expoManagedCenter,
  type ManagedNotificationCenter,
} from './notifications/notificationRefresher';
import { clearStoredFlags, readStoredEdSafe } from './storedFlags';

/**
 * The entitlement read follows the app's life (U-108): once at start, then on every foreground.
 * React Native is opened here and not at import: nothing native loads at import time (the file's
 * contract). With no store client configured (Jest) a refresh resolves without a request.
 */
function startEntitlementRefresh(): () => void {
  void refreshEntitlement();
  const { AppState } = require('react-native') as typeof import('react-native');
  const subscription = AppState.addEventListener('change', (status) => {
    if (status === 'active') void refreshEntitlement();
  });
  return () => subscription.remove();
}

/**
 * `--ccForceOffline` (Swift: `isOffline = true`, no path monitor): the sync engine reports offline and
 * makes no request while the flag is on. Applied at launch and again whenever the console flips it.
 * Resolves once the engine holds the flag, so a caller can wait for it before it starts anything that
 * syncs; a runtime that fails to open resolves anyway (the launch must not hang on a debug facility).
 */
function applyForcedOffline(): Promise<void> {
  return getSyncRuntime()
    .then((runtime) => runtime.engine.setForcedOffline(getDebugFlags().forceOffline))
    .catch(() => undefined);
}

/**
 * The runtime's `subscribe`, callable before the runtime resolves. A runtime that fails to open leaves the
 * caller without its signal (the gate's live target re-read, the notification refresh); the launch read and
 * the explicit `completeOnboarding()` still decide, so the failure is logged, not fatal.
 */
function subscribeRuntime(listener: () => void): () => void {
  let unsubscribe: (() => void) | null = null;
  let cancelled = false;
  void getSyncRuntime()
    .then((runtime) => {
      if (!cancelled) unsubscribe = runtime.subscribe(listener);
    })
    .catch((error: unknown) => {
      console.warn('[root] local-mutation subscription failed', error);
    });
  return () => {
    cancelled = true;
    unsubscribe?.();
  };
}

/**
 * The runtime's signal with its cause. `subscribe` fires after every local write and every sync run;
 * a sync run replaces the engine's last result and a write does not, so an unchanged `lastResult()`
 * reference means a write (the console's offline switch also lands here, which is harmless).
 */
function subscribeRuntimeWrites(listener: (isWrite: boolean) => void): () => void {
  let unsubscribe: (() => void) | null = null;
  let cancelled = false;
  void getSyncRuntime()
    .then((runtime) => {
      if (cancelled) return;
      let last = runtime.engine.lastResult();
      unsubscribe = runtime.subscribe(() => {
        const current = runtime.engine.lastResult();
        const isWrite = current === last;
        last = current;
        listener(isWrite);
      });
    })
    .catch((error: unknown) => {
      console.warn('[root] notification subscription failed', error);
    });
  return () => {
    cancelled = true;
    unsubscribe?.();
  };
}

export type RealRootOptions = {
  /** The notification center; the app's is expo-notifications, Jest passes a double. */
  notificationCenter?: ManagedNotificationCenter;
};

/** The steps of the launch sequence over the app's real modules. */
export function createRealRootDeps(options: RealRootOptions = {}): RootControllerDeps {
  // `mealsLoggedToday` of AppEnvironment.swift: today's logged lunch and dinner from the diary details.
  const refresher = createNotificationRefresher({
    center: options.notificationCenter ?? expoManagedCenter,
    mealsLoggedToday: async () => {
      const environment = await getDataEnvironment();
      return loggedMealSlotsToday(createDiaryDetailRepository(environment.db), environment.now);
    },
    edSafeMode,
  });

  return {
    flags: getDebugFlags,
    getSession: () => getSessionStore().getSession(),
    loadSession: () => getSessionStore().load(),
    readStoredEdSafe: async () => readStoredEdSafe((await getDataEnvironment()).db),
    setEdSafeMode,
    hasTarget: async (ownerIds) => {
      const { targets } = await getDataEnvironment();
      for (const owner of ownerIds) {
        if ((await targets.activeTarget(owner)) !== null) return true;
      }
      return false;
    },
    startDataBinding: () => {
      // Swift applies `isOffline` before the triggers start: the flag must hold before the binding's
      // app-start trigger can dispatch, so the binding starts only once `setForcedOffline` has
      // resolved (the stop function still returns synchronously — the launch sequence's contract).
      // A rejected runtime must not stop the launch: the catch stays and the binding still starts.
      // The write seam of the notifications starts with the binding and stops with it.
      let stop: () => void = () => undefined;
      let cancelled = false;
      void applyForcedOffline().then(() => {
        if (cancelled) return;
        const stopBinding = startDataBinding();
        const stopNotifications = startNotificationRefresh({
          refresher,
          subscribeLocalMutation: subscribeRuntimeWrites,
        });
        const stopEntitlement = startEntitlementRefresh();
        stop = () => {
          stopEntitlement();
          stopNotifications();
          stopBinding();
        };
      });
      return () => {
        cancelled = true;
        stop();
      };
    },
    refreshNotifications: () => refresher.refresh({ askPermission: false }),
    wipeLocalData: async () => {
      const runtime = await getSyncRuntime();
      await clearStoredFlags(runtime.db);
      await deleteAllRows(runtime.db);
      await runtime.store.reset();
    },
    subscribeSession: (listener) =>
      // The entitlement read follows the session (U-108): every sign-in refreshes it, a sign-out
      // holds the snapshot at unknown (refreshEntitlement itself resets there).
      getSessionStore().onChange((session) => {
        void refreshEntitlement();
        listener(session);
      }),
    subscribeFlags: (listener) =>
      subscribeDebugFlags(() => {
        void applyForcedOffline();
        listener();
      }),
    subscribeLocalMutation: subscribeRuntime,
  };
}

let controller: RootController | null = null;

/** The one root controller of the process, created on first use. */
export function getRootController(): RootController {
  controller ??= createRootController(createRealRootDeps());
  return controller;
}

/** Test hook: forget the controller. */
export function resetRootControllerForTests(): void {
  controller?.dispose();
  controller = null;
}
