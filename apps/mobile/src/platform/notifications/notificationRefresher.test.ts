/**
 * The caller half of NotificationScheduler.swift `refresh()` (PL-10, U-90): the permission is asked once
 * per launch and only where the caller allows it, a denial schedules nothing and is not asked again,
 * refreshes never overlap (the second one reads the slots again after the write that caused it), and the
 * console state follows the system center. The center is a double; the default port is checked last.
 */

import { afterEach, describe, expect, it } from '@jest/globals';

jest.mock('expo-notifications');

import { getAllScheduledNotificationsAsync, getPermissionsAsync } from 'expo-notifications';
import type { MealSlot } from '@coachcal/core';

import {
  createNotificationRefresher,
  expoManagedCenter,
  type ManagedNotificationCenter,
  type NotificationConsoleState,
  type PermissionState,
} from './notificationRefresher';

/** A center with a permission that the ask can change, and a pending list that cancel and schedule edit. */
function makeCenter(initial: PermissionState, answer: 'granted' | 'denied' = 'granted') {
  let permission = initial;
  const pending = new Map<string, { hour: number; minute: number }>();
  const asks = jest.fn(async () => {
    permission = answer;
    return { granted: answer === 'granted' };
  });
  const center: ManagedNotificationCenter & { pending: typeof pending; asks: typeof asks } = {
    getPermissionStateAsync: async () => permission,
    requestPermissionsAsync: asks,
    cancelScheduledNotificationsAsync: async (identifiers) => {
      for (const identifier of identifiers) pending.delete(identifier);
    },
    scheduleNotificationAsync: async (request) => {
      pending.set(request.identifier, { hour: request.trigger.hour, minute: request.trigger.minute });
      return request.identifier;
    },
    listScheduledAsync: async () =>
      [...pending.entries()].map(([identifier, time]) => ({ identifier, ...time })),
    pending,
    asks,
  };
  return center;
}

function refresherOver(
  center: ManagedNotificationCenter,
  logged: () => Promise<ReadonlySet<MealSlot>> = async () => new Set(),
  states: NotificationConsoleState[] = [],
) {
  return {
    states,
    refresher: createNotificationRefresher({
      mealsLoggedToday: logged,
      edSafeMode: () => false,
      now: () => new Date(2026, 10, 30, 12, 0, 0, 0),
      center,
      onState: (state) => states.push(state),
    }),
  };
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('createNotificationRefresher — the permission', () => {
  it('asks once, at the first refresh that may ask, and schedules the three reminders once granted', async () => {
    const center = makeCenter('undetermined');
    const { refresher } = refresherOver(center);

    await refresher.refresh({ askPermission: true });
    await refresher.refresh({ askPermission: true });

    expect(center.asks).toHaveBeenCalledTimes(1);
    expect([...center.pending.keys()]).toEqual(['meal.lunch', 'meal.dinner', 'eod.recap']);
  });

  it('a refresh that may not ask (the launch) leaves an undetermined permission alone and schedules nothing', async () => {
    const center = makeCenter('undetermined');
    const { refresher, states } = refresherOver(center);

    await refresher.refresh({ askPermission: false });

    expect(center.asks).not.toHaveBeenCalled();
    expect(center.pending.size).toBe(0);
    expect(states.at(-1)).toEqual({ permission: 'undetermined', scheduled: [] });
  });

  it('a launch refresh with the permission already granted reschedules without asking', async () => {
    const center = makeCenter('granted');
    const { refresher } = refresherOver(center, async () => new Set<MealSlot>(['lunch']));

    await refresher.refresh({ askPermission: false });

    expect(center.asks).not.toHaveBeenCalled();
    expect([...center.pending.keys()]).toEqual(['meal.dinner', 'eod.recap']);
  });

  it('a denial schedules nothing and the permission is not asked again in the same launch', async () => {
    const center = makeCenter('undetermined', 'denied');
    const { refresher, states } = refresherOver(center);

    await refresher.refresh({ askPermission: true });
    await refresher.refresh({ askPermission: true });
    await refresher.refresh({ askPermission: false });

    expect(center.asks).toHaveBeenCalledTimes(1);
    expect(center.pending.size).toBe(0);
    expect(states.at(-1)).toEqual({ permission: 'denied', scheduled: [] });
  });

  it('a permission already denied in the system is respected without an ask, and clears what was pending', async () => {
    const center = makeCenter('denied');
    center.pending.set('meal.lunch', { hour: 12, minute: 30 });
    const { refresher } = refresherOver(center);

    await refresher.refresh({ askPermission: true });

    expect(center.asks).not.toHaveBeenCalled();
    expect(center.pending.size).toBe(0);
  });

  it('keeps going when the permission read or the ask throws (try? in Swift)', async () => {
    const center = makeCenter('undetermined');
    center.requestPermissionsAsync = async () => {
      throw new Error('refused');
    };
    const { refresher } = refresherOver(center);

    await expect(refresher.refresh({ askPermission: true })).resolves.toBeUndefined();
    expect(center.pending.size).toBe(0);

    const unreadable = makeCenter('granted');
    unreadable.getPermissionStateAsync = async () => {
      throw new Error('settings');
    };
    await expect(refresherOver(unreadable).refresher.refresh({ askPermission: true })).resolves.toBeUndefined();
  });
});

describe('createNotificationRefresher — the logged slots', () => {
  it('reads the slots again on every refresh: a lunch logged between two refreshes drops meal.lunch', async () => {
    const center = makeCenter('granted');
    let logged = new Set<MealSlot>();
    const { refresher } = refresherOver(center, async () => logged);

    await refresher.refresh({ askPermission: true });
    expect([...center.pending.keys()]).toEqual(['meal.lunch', 'meal.dinner', 'eod.recap']);

    logged = new Set<MealSlot>(['lunch']);
    await refresher.refresh({ askPermission: true });
    expect([...center.pending.keys()]).toEqual(['meal.dinner', 'eod.recap']);

    logged = new Set<MealSlot>(['lunch', 'dinner']);
    await refresher.refresh({ askPermission: true });
    expect([...center.pending.keys()]).toEqual(['eod.recap']);
  });

  it('never throws when the slot read fails; the reminders of an empty day stay', async () => {
    const center = makeCenter('granted');
    const { refresher } = refresherOver(center, async () => {
      throw new Error('db');
    });
    await expect(refresher.refresh({ askPermission: true })).resolves.toBeUndefined();
    expect([...center.pending.keys()]).toEqual(['meal.lunch', 'meal.dinner', 'eod.recap']);
  });
});

describe('createNotificationRefresher — overlapping refreshes', () => {
  it('runs one at a time and folds the signals that arrive meanwhile into one more run that reads the slots after them', async () => {
    const center = makeCenter('granted');
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    let logged = new Set<MealSlot>();
    const { refresher } = refresherOver(center, async () => {
      reads += 1;
      if (reads === 1) await gate;
      return logged;
    });

    const first = refresher.refresh({ askPermission: true });
    // Two writes land while the first run waits: lunch is logged by the second one.
    logged = new Set<MealSlot>(['lunch']);
    const second = refresher.refresh({ askPermission: true });
    const third = refresher.refresh({ askPermission: true });
    release();
    await Promise.all([first, second, third]);

    expect(reads).toBe(2); // the first run and one folded rerun, not three
    expect([...center.pending.keys()]).toEqual(['meal.dinner', 'eod.recap']);
  });

  it('a signal that may ask is not lost when it is folded into a run that may not', async () => {
    const center = makeCenter('undetermined');
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    const { refresher } = refresherOver(center, async () => {
      reads += 1;
      if (reads === 1) await gate;
      return new Set();
    });

    const launch = refresher.refresh({ askPermission: false });
    const write = refresher.refresh({ askPermission: true });
    release();
    await Promise.all([launch, write]);

    expect(center.asks).toHaveBeenCalledTimes(1);
    expect(center.pending.size).toBe(3);
  });
});

describe('createNotificationRefresher — the console state', () => {
  it('publishes the permission and the pending identifiers with their times after each run', async () => {
    const center = makeCenter('undetermined');
    const { refresher, states } = refresherOver(center, async () => new Set<MealSlot>(['lunch']));

    await refresher.refresh({ askPermission: false });
    await refresher.refresh({ askPermission: true });

    expect(states).toEqual([
      { permission: 'undetermined', scheduled: [] },
      {
        permission: 'granted',
        scheduled: [
          { identifier: 'meal.dinner', hour: 18, minute: 30 },
          { identifier: 'eod.recap', hour: 21, minute: 0 },
        ],
      },
    ]);
  });
});

describe('expoManagedCenter — the default port', () => {
  it('maps the expo permission to granted, denied or undetermined', async () => {
    const read = getPermissionsAsync as jest.Mock;
    read.mockResolvedValueOnce({ granted: true, status: 'granted', canAskAgain: true });
    expect(await expoManagedCenter.getPermissionStateAsync()).toBe('granted');
    read.mockResolvedValueOnce({ granted: false, status: 'undetermined', canAskAgain: true });
    expect(await expoManagedCenter.getPermissionStateAsync()).toBe('undetermined');
    read.mockResolvedValueOnce({ granted: false, status: 'denied', canAskAgain: false });
    expect(await expoManagedCenter.getPermissionStateAsync()).toBe('denied');
  });

  it('lists only the CoachCal calendar requests, with their hour and minute', async () => {
    (getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValueOnce([
      { identifier: 'eod.recap', trigger: { type: 'calendar', repeats: true, dateComponents: { hour: 21, minute: 0 } } },
      { identifier: 'someone.else', trigger: { type: 'calendar', repeats: true, dateComponents: { hour: 9, minute: 5 } } },
      { identifier: 'meal.lunch', trigger: { type: 'calendar', repeats: true, dateComponents: { hour: 12, minute: 30 } } },
      { identifier: 'meal.dinner', trigger: { type: 'timeInterval', seconds: 60 } },
    ]);
    expect(await expoManagedCenter.listScheduledAsync()).toEqual([
      { identifier: 'meal.lunch', hour: 12, minute: 30 },
      { identifier: 'eod.recap', hour: 21, minute: 0 },
    ]);
  });
});
