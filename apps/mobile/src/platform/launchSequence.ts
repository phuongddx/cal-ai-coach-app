/**
 * The launch sequence (PL-01, launch half of PL-08): what the Swift `AppEnvironment` does between
 * process start and `isReady = true`, as a pure function over injected steps so Jest can prove the
 * order. The real steps are wired in `rootRuntime.ts`; nothing here touches a native module.
 *
 * Order, which the root gate depends on:
 *  0. read the process arguments once and apply them to the debug flags (PL-05, U-79): an argument wins
 *     over a flag set earlier in this launch; everything below sees the merged flags. An empty list (the
 *     native module is missing) changes nothing;
 *  1. (`--ccFreshStart` only) wipe the local data, as Swift removes the database files. A failed wipe is
 *     logged and the launch continues.
 *  2. load the session (the keychain);
 *  3. read the stored ED-safe mode and apply `flags.edSafe || stored`;
 *  4. read whether a target exists;
 *  5. start the data binding. `startDataBinding()` already starts the sync triggers through the
 *     runtime, so this is the ONLY place that calls it: the triggers are never started twice;
 *  6. refresh the local notifications (PL-10), the launch half of Swift's `notifyLocalMutation()` caller
 *     (the foreground trigger). Started, not awaited: a slow notification center never keeps the gate
 *     closed, and a failure is logged and the launch goes on, as the wipe does.
 */
import type { Session } from '../data/auth/types';
import { DEMO_USER_ID } from '../data/repos/seedDataManager';
import { applyLaunchArguments, loadLaunchArguments, type DebugFlags } from '../debug/launchArgs';

export type LaunchDeps = {
  /** `loadLaunchArguments`: the process arguments of this launch. Defaults to the real reader. */
  loadLaunchArguments?: () => Promise<readonly string[]>;
  /** `applyLaunchArguments`: merges them into the debug flags that `flags()` reads. Defaults to the real one. */
  applyLaunchArguments?: (argv: readonly string[]) => void;
  flags: () => Readonly<DebugFlags>;
  /** `getSessionStore().load()`. */
  loadSession: () => Promise<Session | null>;
  /** `readStoredEdSafe(db)`. */
  readStoredEdSafe: () => Promise<boolean>;
  setEdSafeMode: (value: boolean) => void;
  /** `targets.activeTarget(owner)` for each owner in turn: true when any returns a target. */
  hasTarget: (ownerIds: readonly string[]) => Promise<boolean>;
  /** `startDataBinding`; returns its stop function. */
  startDataBinding: () => () => void;
  /** Empties the local rows and the stored flags (`--ccFreshStart`). */
  wipeLocalData: () => Promise<void>;
  /**
   * `refresher.refresh({ askPermission: false })`: reschedules when the permission is already granted, never asks.
   * Optional only so that `rootController.test.ts` (outside U-90's scope) still compiles; `rootRuntime.ts` always
   * wires it and its test proves it.
   */
  refreshNotifications?: () => Promise<void>;
};

export type LaunchResult = {
  session: Session | null;
  hasTargets: boolean;
  /** Swift sets it under DEBUG when the targetless persona is seeded (`--ccSeedNoTargets`). */
  onboardingPending: boolean;
  edSafe: boolean;
  /** Stops the data binding (and with it the sync triggers). */
  stop: () => void;
};

/**
 * The owners whose target counts. Swift asks for the demo persona at launch (`demoUserId`) while the
 * onboarding it shows saves under `currentUserId` (the session user once signed in), so a signed-in
 * person who finished onboarding would be sent through it again on the next launch. Asking for both
 * closes that gap; for a signed-out person it is exactly Swift's single question.
 */
export function targetOwners(session: Session | null): string[] {
  return session === null ? [DEMO_USER_ID] : [DEMO_USER_ID, session.user.id];
}

export async function runLaunchSequence(deps: LaunchDeps): Promise<LaunchResult> {
  // A reader that fails leaves the flags as they are: the launch must not hang on a debug facility.
  const argv = await (deps.loadLaunchArguments ?? loadLaunchArguments)().catch(() => []);
  (deps.applyLaunchArguments ?? applyLaunchArguments)(argv);

  const flags = deps.flags();
  if (flags.freshStart) {
    // Swift never hangs here: a failed removal is ignored and the launch goes on. A rejected wipe must
    // not keep `ready` false for ever (the user would look at the wait spinner), so log it and go on.
    await deps.wipeLocalData().catch((error: unknown) => {
      console.warn('[launch] --ccFreshStart wipe failed; continuing the launch', error);
    });
  }

  const session = await deps.loadSession().catch(() => null);

  const stored = await deps.readStoredEdSafe().catch(() => false);
  const edSafe = flags.edSafe || stored;
  deps.setEdSafeMode(edSafe);

  const hasTargets = await deps.hasTarget(targetOwners(session)).catch(() => false);

  const stop = deps.startDataBinding();

  // Started after the binding (the slots it reads are in the local database by now) and not awaited.
  let refresh: Promise<void>;
  try {
    refresh = deps.refreshNotifications?.() ?? Promise.resolve();
  } catch (error) {
    refresh = Promise.reject(error);
  }
  refresh.catch((error: unknown) => {
    console.warn('[launch] notification refresh failed; continuing the launch', error);
  });

  return { session, hasTargets, onboardingPending: flags.seedNoTargets, edSafe, stop };
}
