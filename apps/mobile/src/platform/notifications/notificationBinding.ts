/**
 * The write seam (PL-10, U-90): `AppEnvironment.notifyLocalMutation()` runs
 * `notificationScheduler.refresh()` once per call, no debounce (Swift starts a `Task` per call). The
 * RN counterpart listens to the sync runtime's signal, the one Today, Profile and Progress listen to,
 * and refreshes once per signal; the refresher folds overlapping signals, so a burst costs at most one
 * extra run.
 *
 * That signal fires after every local write AND after every sync run (the foreground trigger, the
 * network trigger), where Swift's `notifyLocalMutation()` is called on writes, on foreground and when
 * the network returns. The listener is told which one it was (`isWrite`): only a write may show the
 * system alert (`askPermission`), so a fresh install meets it after the first save and not at launch.
 * `stop()` unsubscribes and ignores a signal that is already queued.
 */
import type { NotificationRefresher } from './notificationRefresher';

export interface NotificationBindingDeps {
  refresher: Pick<NotificationRefresher, 'refresh'>;
  /** The runtime's signal; the listener gets `true` when a local write caused it. */
  subscribeLocalMutation: (listener: (isWrite: boolean) => void) => () => void;
}

export function startNotificationRefresh(deps: NotificationBindingDeps): () => void {
  let stopped = false;
  const unsubscribe = deps.subscribeLocalMutation((isWrite) => {
    if (stopped) return;
    deps.refresher.refresh({ askPermission: isWrite }).catch((error: unknown) => {
      console.warn('[notifications] refresh failed', error);
    });
  });
  return () => {
    stopped = true;
    unsubscribe();
  };
}
