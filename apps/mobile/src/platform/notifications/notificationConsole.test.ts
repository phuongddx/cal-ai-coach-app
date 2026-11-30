/**
 * The Notifications line of the debug console (PL-10 evidence): the permission and the pending
 * identifiers with their times, read from the state the refresher publishes.
 */
import { afterEach, describe, expect, it } from '@jest/globals';

import {
  formatNotificationLine,
  getNotificationConsole,
  publishNotificationConsole,
  resetNotificationConsoleForTests,
  subscribeNotificationConsole,
} from './notificationConsole';

afterEach(resetNotificationConsoleForTests);

describe('the notifications console state', () => {
  it('starts as unknown with nothing scheduled, and says so', () => {
    expect(getNotificationConsole()).toEqual({ permission: 'unknown', scheduled: [] });
    expect(formatNotificationLine(getNotificationConsole())).toBe('permission unknown · scheduled none');
  });

  it('prints an undetermined permission as "not determined"', () => {
    expect(formatNotificationLine({ permission: 'undetermined', scheduled: [] })).toBe(
      'permission not determined · scheduled none',
    );
  });

  it('prints granted with the identifiers and their zero-padded times, in the order given', () => {
    expect(
      formatNotificationLine({
        permission: 'granted',
        scheduled: [
          { identifier: 'meal.dinner', hour: 18, minute: 30 },
          { identifier: 'eod.recap', hour: 21, minute: 0 },
        ],
      }),
    ).toBe('permission granted · scheduled meal.dinner 18:30, eod.recap 21:00');
    expect(formatNotificationLine({ permission: 'denied', scheduled: [] })).toBe('permission denied · scheduled none');
  });

  it('notifies a subscriber on publish, with a stable snapshot, and forgets it on unsubscribe', () => {
    const seen: string[] = [];
    const unsubscribe = subscribeNotificationConsole(() => seen.push(getNotificationConsole().permission));
    publishNotificationConsole({ permission: 'granted', scheduled: [] });
    const snapshot = getNotificationConsole();
    expect(getNotificationConsole()).toBe(snapshot);
    unsubscribe();
    publishNotificationConsole({ permission: 'denied', scheduled: [] });
    expect(seen).toEqual(['granted']);
  });
});
