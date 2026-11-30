/**
 * The real wiring of the launch sequence and the root gate: the app's database, session store, sync
 * runtime and data binding. Kept apart from the pure modules (`launchSequence.ts`,
 * `rootController.ts`) so Jest proves the rules without a native module; `_layout.tsx` is the only
 * caller. Nothing native runs at import time: every step opens its module when it is called.
 */
import { startDataBinding } from '../data/binding';
import { getSessionStore } from '../data/auth';
import { getDataEnvironment } from '../data/environment';
import { getSyncRuntime } from '../data/sync/runtime';
import { getDebugFlags, subscribeDebugFlags } from '../debug/launchArgs';
import { setEdSafeMode } from '../design/edSafe';
import { deleteAllRows } from './accountReset';
import { createRootController, type RootController, type RootControllerDeps } from './rootController';
import { clearStoredFlags, readStoredEdSafe } from './storedFlags';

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

/** The steps of the launch sequence over the app's real modules. */
export function createRealRootDeps(): RootControllerDeps {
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
      let stop: () => void = () => undefined;
      let cancelled = false;
      void applyForcedOffline().then(() => {
        if (!cancelled) stop = startDataBinding();
      });
      return () => {
        cancelled = true;
        stop();
      };
    },
    wipeLocalData: async () => {
      const runtime = await getSyncRuntime();
      await clearStoredFlags(runtime.db);
      await deleteAllRows(runtime.db);
      await runtime.store.reset();
    },
    subscribeSession: (listener) => getSessionStore().onChange(listener),
    subscribeFlags: (listener) =>
      subscribeDebugFlags(() => {
        void applyForcedOffline();
        listener();
      }),
    subscribeLocalMutation: (listener) => {
      let unsubscribe: (() => void) | null = null;
      let cancelled = false;
      // A runtime that fails to open leaves the gate without the live target re-read; the launch read
      // and the explicit `completeOnboarding()` still decide, so the failure is not fatal.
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
    },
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
