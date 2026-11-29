/**
 * ProfileModel's snapshot seam (U-77f): `getSnapshot` returns the stats object that `refresh`
 * replaces, so its identity is stable between two refreshes and new after each — the contract
 * `useSyncExternalStore(model.subscribe, model.getSnapshot)` needs (U-84). The re-read signal
 * (U-77h): the model takes the sync runtime's `subscribe` and refreshes on every signal — Swift's
 * ValueObservation trigger that the first port lost — and `dispose()` unsubscribes it.
 */
import { createProfileModel, EMPTY_STATS, type ProfileModelDeps, type ProfileStats } from './profileModel';
import type { UserTarget } from '../../data/repos/targetRepository';

function aTarget(dailyKcal: number): UserTarget {
  return {
    id: 't1',
    userId: 'demo-user',
    dailyKcal,
    proteinG: 120,
    carbsG: 220,
    fatG: 60,
    fiberGoalG: 30,
    waterGlasses: 8,
    sex: 'male',
    heightCm: 174,
    weightKg: 82.4,
    goalWeightKg: 74,
    paceKgPerWeek: 0.5,
    activity: 'moderate',
    goal: 'lose',
    updatedAt: new Date(2026, 10, 20, 8, 0, 0),
  };
}

const statsA: ProfileStats = {
  target: aTarget(2150),
  latestKg: 82.4,
  daysLogged: 12,
  memberSince: new Date(2026, 8, 1),
};
const statsB: ProfileStats = { ...statsA, target: aTarget(1800), latestKg: 81.5, daysLogged: 13 };

/** A controllable stand-in for the sync runtime's subscribe (the re-read signal). */
function fakeSignal(): {
  subscribe: (listener: () => void) => () => void;
  fire: () => void;
  count: () => number;
} {
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    fire: () => {
      for (const listener of [...listeners]) listener();
    },
    count: () => listeners.size,
  };
}

/** A model whose `loadStats` hands out the given snapshots in order (the last one repeats). */
function modelOver(stats: ProfileStats[], subscribe?: ProfileModelDeps['subscribe']) {
  let call = 0;
  return createProfileModel({
    ownerId: 'demo-user',
    now: () => new Date(2026, 10, 29, 9, 0, 0),
    loadStats: async () => {
      const next = stats[Math.min(call, stats.length - 1)];
      call += 1;
      return next;
    },
    subscribe: subscribe ?? fakeSignal().subscribe,
  });
}

describe('ProfileModel.getSnapshot', () => {
  it('returns the empty stats object, stable across reads, before the first refresh', () => {
    const model = modelOver([statsA]);
    expect(model.getSnapshot()).toBe(EMPTY_STATS);
    expect(model.getSnapshot()).toBe(model.getSnapshot());
  });

  it('returns the same object between two refreshes and a new one after the next refresh', async () => {
    const model = modelOver([statsA, statsB]);
    await model.refresh();
    const first = model.getSnapshot();
    expect(first).toBe(statsA);
    expect(model.getSnapshot()).toBe(first);

    await model.refresh();
    const second = model.getSnapshot();
    expect(second).toBe(statsB);
    expect(second).not.toBe(first);
  });
});

/** Lets the signal's un-awaited refresh land before the assertions. */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

describe('ProfileModel re-read signal', () => {
  it('refreshes on a sync-runtime signal, replaces the snapshot and notifies the subscriber', async () => {
    const signal = fakeSignal();
    const model = modelOver([EMPTY_STATS, statsA], signal.subscribe);
    const seen: ProfileStats[] = [];
    model.subscribe(() => seen.push(model.getSnapshot()));

    await model.refresh();
    expect(seen).toEqual([EMPTY_STATS]);

    signal.fire();
    await flushMicrotasks();

    expect(model.getSnapshot()).toBe(statsA);
    expect(seen).toEqual([EMPTY_STATS, statsA]);
  });

  it('stops refreshing after dispose()', async () => {
    const signal = fakeSignal();
    const model = modelOver([EMPTY_STATS, statsA], signal.subscribe);
    await model.refresh();

    model.dispose();

    expect(signal.count()).toBe(0);
    signal.fire();
    await flushMicrotasks();
    expect(model.getSnapshot()).toBe(EMPTY_STATS);
  });
});
