/**
 * The caller half of `NotificationScheduler.refresh()` (PL-10, U-90), over the port of
 * `notificationScheduler.ts`. What it adds to that file's `refreshNotifications()`:
 *
 * - the permission. Swift calls `requestAuthorization` inside every `refresh()` and schedules whatever
 *   the answer is (iOS drops the requests of a denied app). Here the permission is read first, asked at
 *   most once per launch and only when the caller allows it (`askPermission`: the write seam yes, the
 *   launch no, so a fresh install meets the system alert after the first save and not before); a
 *   denial schedules nothing, clears what was pending, and is remembered: no second ask in the launch;
 * - overlap. Swift starts one `Task` per `notifyLocalMutation()`; two refreshes can interleave their
 *   cancel and add calls. Here one runs at a time and every signal that arrives meanwhile folds into one
 *   more run, which reads the logged slots after the write that caused it;
 * - the console. After each run the permission and the pending CoachCal requests are published.
 *
 * Failures never throw: a notification-center refusal must not break the write that triggered it.
 */
import * as ExpoNotifications from 'expo-notifications';

import { NotificationScheduler } from '@coachcal/core';
import type { MealSlot } from '@coachcal/core';

import { publishNotificationConsole, type NotificationConsoleState, type PermissionState, type ScheduledSummary } from './notificationConsole';
import { expoNotificationCenter, type NotificationCenterPort } from './notificationScheduler';

export type { NotificationConsoleState, PermissionState, ScheduledSummary };

/** The port of `notificationScheduler.ts` plus the two reads the refresher needs. */
export interface ManagedNotificationCenter extends NotificationCenterPort {
  /** The system's answer without asking (`getNotificationSettings`). */
  getPermissionStateAsync(): Promise<PermissionState>;
  /** The CoachCal requests the system holds, with their calendar times. */
  listScheduledAsync(): Promise<ScheduledSummary[]>;
}

const OURS = new Set<string>(NotificationScheduler.allIdentifiers);

export const expoManagedCenter: ManagedNotificationCenter = {
  ...expoNotificationCenter,
  getPermissionStateAsync: async () => {
    const response = await ExpoNotifications.getPermissionsAsync();
    if (response.granted) return 'granted';
    return response.status === 'undetermined' ? 'undetermined' : 'denied';
  },
  listScheduledAsync: async () => {
    const requests = await ExpoNotifications.getAllScheduledNotificationsAsync();
    const found: ScheduledSummary[] = [];
    for (const request of requests) {
      const trigger = request.trigger as { type?: string; dateComponents?: { hour?: number; minute?: number } } | null;
      if (!OURS.has(request.identifier) || trigger?.type !== 'calendar') continue;
      const { hour, minute } = trigger.dateComponents ?? {};
      if (typeof hour === 'number' && typeof minute === 'number') found.push({ identifier: request.identifier, hour, minute });
    }
    // The system lists them in no promised order: the clock order is the stable one to print.
    return found.sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
  },
};

export interface NotificationRefresherDeps {
  /** Which meal slots are logged today (Swift's `mealsLoggedToday` closure). */
  mealsLoggedToday(): Promise<ReadonlySet<MealSlot>>;
  edSafeMode(): boolean | Promise<boolean>;
  now?(): Date;
  /** Defaults to the expo-notifications center. */
  center?: ManagedNotificationCenter;
  /** Defaults to the console store; Jest passes a collector. */
  onState?(state: NotificationConsoleState): void;
}

export interface RefreshOptions {
  /** May this run show the system alert when the permission is not determined yet? */
  askPermission: boolean;
}

export interface NotificationRefresher {
  /** Resolves when the run that covers this call has ended; never rejects. */
  refresh(options: RefreshOptions): Promise<void>;
}

export function createNotificationRefresher(deps: NotificationRefresherDeps): NotificationRefresher {
  const center = deps.center ?? expoManagedCenter;
  const publish = deps.onState ?? publishNotificationConsole;
  /** Set when a denial is seen: the permission is not read or asked again in this launch. */
  let denied = false;

  async function runOnce(askPermission: boolean): Promise<void> {
    // Swift: `try?` inside the closure, an empty set on failure.
    const logged = await deps.mealsLoggedToday().catch((): ReadonlySet<MealSlot> => new Set());
    const requests = NotificationScheduler.pendingRequests(
      logged,
      await Promise.resolve(deps.edSafeMode()).catch(() => false),
      deps.now ? deps.now() : new Date(),
    );

    let permission: PermissionState = denied ? 'denied' : await center.getPermissionStateAsync().catch((): PermissionState => 'undetermined');
    if (permission === 'undetermined' && askPermission) {
      try {
        permission = (await center.requestPermissionsAsync()).granted ? 'granted' : 'denied';
      } catch {
        // try? — an ask that fails leaves the permission undetermined; the next write asks again.
      }
    }
    if (permission === 'denied') denied = true;

    if (permission === 'granted') {
      try {
        await center.cancelScheduledNotificationsAsync(NotificationScheduler.allIdentifiers);
      } catch {
        // a rejected cancel must not break the refresh (Swift's removal is synchronous)
      }
      for (const request of requests) {
        try {
          await center.scheduleNotificationAsync(request);
        } catch {
          // try? — one failed request never blocks the others.
        }
      }
    } else if (permission === 'denied') {
      await center.cancelScheduledNotificationsAsync(NotificationScheduler.allIdentifiers).catch(() => undefined);
    }

    const scheduled = await center.listScheduledAsync().catch((): ScheduledSummary[] => []);
    publish({ permission, scheduled });
  }

  let running: Promise<void> | null = null;
  let folded: RefreshOptions | null = null;

  return {
    refresh(options) {
      if (running !== null) {
        folded = { askPermission: (folded?.askPermission ?? false) || options.askPermission };
        return running;
      }
      running = (async () => {
        let next: RefreshOptions | null = options;
        while (next !== null) {
          folded = null;
          await runOnce(next.askPermission).catch(() => undefined);
          next = folded;
        }
      })().finally(() => {
        running = null;
      });
      return running;
    },
  };
}
