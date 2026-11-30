/**
 * The write seam of NotificationScheduler.swift (PL-10, U-90): `notifyLocalMutation()` calls
 * `notificationScheduler.refresh()` once per signal, with no debounce. The binding listens to the sync
 * runtime's signal; `stop()` leaves no listener, as the three route tests of PR 108 prove for Today,
 * Profile and Progress.
 */
import { describe, expect, it } from '@jest/globals';

import { startNotificationRefresh } from './notificationBinding';

function makeSignal() {
  const listeners = new Set<(isWrite: boolean) => void>();
  return {
    listeners,
    subscribe: (listener: (isWrite: boolean) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    fire: (isWrite = true) => [...listeners].forEach((listener) => listener(isWrite)),
  };
}

describe('startNotificationRefresh — the local-mutation seam', () => {
  it('refreshes once per signal; a write may ask for the permission, a sync run may not', () => {
    const signal = makeSignal();
    const refresh = jest.fn(async (_options: { askPermission: boolean }) => undefined);
    startNotificationRefresh({ refresher: { refresh }, subscribeLocalMutation: signal.subscribe });

    expect(refresh).not.toHaveBeenCalled();
    signal.fire();
    signal.fire();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenLastCalledWith({ askPermission: true });
    signal.fire(false);
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(refresh).toHaveBeenLastCalledWith({ askPermission: false });
  });

  it('stop() unsubscribes: no listener is left and a later signal refreshes nothing', () => {
    const signal = makeSignal();
    const refresh = jest.fn(async (_options: { askPermission: boolean }) => undefined);
    const stop = startNotificationRefresh({ refresher: { refresh }, subscribeLocalMutation: signal.subscribe });
    expect(signal.listeners.size).toBe(1);

    stop();
    expect(signal.listeners.size).toBe(0);
    signal.fire();
    expect(refresh).not.toHaveBeenCalled();
    expect(() => stop()).not.toThrow();
  });

  it('a rejected refresh is logged, never thrown into the write that fired the signal', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const signal = makeSignal();
    startNotificationRefresh({
      refresher: {
        refresh: async () => {
          throw new Error('center');
        },
      },
      subscribeLocalMutation: signal.subscribe,
    });

    expect(() => signal.fire()).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
    expect(warn).toHaveBeenCalledWith('[notifications] refresh failed', expect.anything());
    expect(unhandled).not.toHaveBeenCalled();
    process.off('unhandledRejection', unhandled);
    warn.mockRestore();
  });
});
