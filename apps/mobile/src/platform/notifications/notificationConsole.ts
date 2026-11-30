/**
 * What the debug console prints about the notifications (PL-10 evidence): the permission as the
 * system center answered at the end of the last refresh, and the CoachCal requests it holds with their
 * times. An external store, so the console route reads it with `useSyncExternalStore`; the refresher
 * publishes into it. Nothing native runs here.
 */

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export interface ScheduledSummary {
  identifier: string;
  hour: number;
  minute: number;
}

export interface NotificationConsoleState {
  /** `unknown` until the first refresh has read the center. */
  permission: PermissionState | 'unknown';
  scheduled: readonly ScheduledSummary[];
}

const INITIAL: NotificationConsoleState = { permission: 'unknown', scheduled: [] };

let state: NotificationConsoleState = INITIAL;
const listeners = new Set<() => void>();

export function getNotificationConsole(): NotificationConsoleState {
  return state;
}

export function publishNotificationConsole(next: NotificationConsoleState): void {
  state = next; // replaced, never mutated: a stable snapshot for useSyncExternalStore
  listeners.forEach((listener) => listener());
}

export function subscribeNotificationConsole(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test hook. */
export function resetNotificationConsoleForTests(): void {
  state = INITIAL;
  listeners.clear();
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** `permission granted · scheduled meal.dinner 18:30, eod.recap 21:00` */
export function formatNotificationLine(value: NotificationConsoleState): string {
  const permission = value.permission === 'undetermined' ? 'not determined' : value.permission;
  const scheduled =
    value.scheduled.length === 0
      ? 'none'
      : value.scheduled.map((item) => `${item.identifier} ${pad(item.hour)}:${pad(item.minute)}`).join(', ');
  return `permission ${permission} · scheduled ${scheduled}`;
}
