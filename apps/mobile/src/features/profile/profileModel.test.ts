/**
 * ProfileModel's snapshot seam (U-77f): `getSnapshot` returns the stats object that `refresh`
 * replaces, so its identity is stable between two refreshes and new after each — the contract
 * `useSyncExternalStore(model.subscribe, model.getSnapshot)` needs (U-84).
 */
import { createProfileModel, EMPTY_STATS, type ProfileStats } from './profileModel';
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

/** A model whose `loadStats` hands out the given snapshots in order (the last one repeats). */
function modelOver(stats: ProfileStats[]) {
  let call = 0;
  return createProfileModel({
    ownerId: 'demo-user',
    now: () => new Date(2026, 10, 29, 9, 0, 0),
    loadStats: async () => {
      const next = stats[Math.min(call, stats.length - 1)];
      call += 1;
      return next;
    },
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
