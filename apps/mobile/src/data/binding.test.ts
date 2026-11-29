// The widget module calls createWidget, which needs the expo-widgets native module.
const mockPublish = jest.fn();
jest.mock('./widget/WidgetSnapshotPublisher', () => ({
  publish: (...args: unknown[]) => mockPublish(...args),
  startForegroundReload: () => ({ remove: jest.fn() }),
}));
const mockSweep = jest.fn(async () => undefined);
jest.mock('../features/scan/scanActivity', () => ({ liveScanActivity: { sweep: () => mockSweep() } }));
jest.mock('../widgets/CaloriesWidget', () => ({ __esModule: true, default: { updateTimeline: jest.fn(), reload: jest.fn() } }));

const mockRuntime = {
  repository: {
    listMeals: async () => [
      {
        id: 'm1',
        name: 'Chicken rice bowl',
        eatenAt: new Date().toISOString(),
        kcal: 624,
        proteinG: 40,
        carbsG: 60,
        fatG: 20,
        fiberG: 4,
        updatedAt: new Date().toISOString(),
        deleted: false,
      },
    ],
  },
  store: { outboxCount: async () => 0, cursor: async () => 0, quarantinedOperations: async () => [] },
  engine: { isOnline: () => true, lastResult: () => ({ status: 'idle' }), isForcedOffline: () => false },
  subscribe: () => () => undefined,
  startTriggers: () => ({ stop: () => undefined }),
};
jest.mock('./sync/runtime', () => ({ getSyncRuntime: async () => mockRuntime }));
jest.mock('./environment', () => ({
  getDataEnvironment: async () => ({
    targets: { activeTarget: async () => ({ dailyKcal: 2100, proteinG: 130, carbsG: 210, fatG: 70 }) },
    engagement: { streakState: async () => ({ currentStreak: 12, bestStreak: 12, freezesLeft: 1, freezeUsedOn: null, lastLoggedDay: null }) },
    db: {},
  }),
}));
jest.mock('../features/today/todayReaders', () => ({
  createTodayReaders: () => ({
    meals: async () => [
      { id: 'e1', title: 'Chicken rice bowl', mealSlot: 'lunch', kcal: 624, loggedAt: new Date(), isSynced: true },
    ],
    streakState: async () => ({ currentStreak: 12 }),
  }),
}));
jest.mock('./auth', () => ({ getSessionStore: () => ({ getSession: () => null }) }));

import { setEdSafeMode } from '../design/edSafe';
import { startDataBinding } from './binding';

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe('startDataBinding: the widget payload', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockPublish.mockClear();
    mockSweep.mockReset();
    mockSweep.mockImplementation(async () => undefined);
    setEdSafeMode(false);
  });
  afterEach(() => {
    jest.useRealTimers();
    setEdSafeMode(false);
  });

  it('publishes the ED-Safe flag of the design system into the widget payload', async () => {
    setEdSafeMode(true);
    const stop = startDataBinding();
    await jest.advanceTimersByTimeAsync(50);
    await flush();
    expect(mockPublish).toHaveBeenCalled();
    expect(mockPublish.mock.calls.at(-1)?.[0]).toMatchObject({ edSafeMode: true });
    stop();
  });

  it('puts the streak and the meals of the day into the widget payload', async () => {
    const stop = startDataBinding();
    await jest.advanceTimersByTimeAsync(50);
    await flush();
    const payload = mockPublish.mock.calls.at(-1)?.[0];
    expect(payload).toMatchObject({ streakDays: 12, edSafeMode: false });
    expect(payload.meals).toEqual([expect.objectContaining({ title: 'Chicken rice bowl', slot: 'lunch', kcal: 624, synced: true })]);
    stop();
  });

  it('publishes again when the ED-Safe switch flips', async () => {
    const stop = startDataBinding();
    await jest.advanceTimersByTimeAsync(50);
    await flush();
    const before = mockPublish.mock.calls.length;
    setEdSafeMode(true);
    await jest.advanceTimersByTimeAsync(1500);
    await flush();
    expect(mockPublish.mock.calls.length).toBeGreaterThan(before);
    expect(mockPublish.mock.calls.at(-1)?.[0]).toMatchObject({ edSafeMode: true });
    stop();
  });
});

describe('startDataBinding: the scan Live Activity sweep at app start', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockSweep.mockReset();
    mockSweep.mockImplementation(async () => undefined);
  });
  afterEach(() => jest.useRealTimers());

  it('sweeps once when the app starts: a card the killed app left behind goes', async () => {
    const stop = startDataBinding();
    await jest.advanceTimersByTimeAsync(50);
    await flush();
    expect(mockSweep).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a sweep that rejects never breaks the binding', async () => {
    mockSweep.mockRejectedValue(new Error('no widget extension'));
    const stop = startDataBinding();
    await jest.advanceTimersByTimeAsync(50);
    await flush();
    expect(mockSweep).toHaveBeenCalledTimes(1);
    stop();
  });
});
