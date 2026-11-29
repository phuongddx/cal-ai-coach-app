import { snapshotFromMeals } from './snapshotFromMeals';

const goals = { kcal: 2100, proteinG: 130, carbsG: 210, fatG: 70 };
const NOW = new Date(2026, 10, 27, 18, 0, 0);
const meal = (day: number, kcal: number) => ({
  eatenAt: new Date(2026, 10, day, 12, 0, 0).toISOString(),
  kcal,
  proteinG: 10,
  carbsG: 20,
  fatG: 5,
  fiberG: 1,
});

describe('snapshotFromMeals', () => {
  it('sums only the meals eaten today and carries the goals', () => {
    const snapshot = snapshotFromMeals([meal(27, 300), meal(27, 200), meal(26, 999)], goals, NOW);
    expect(snapshot).toEqual({
      date: '2026-11-27',
      consumedKcal: 500,
      goalKcal: 2100,
      proteinG: 20,
      carbsG: 40,
      fatG: 10,
      proteinGoalG: 130,
      carbsGoalG: 210,
      fatGoalG: 70,
      // The Swift WidgetSnapshot fields (WidgetSnapshot.swift alignment).
      caloriesRemaining: 1600,
      edSafeMode: false,
      updatedAt: NOW.toISOString(),
      // U-78: the streak, the share of the day, the next meal and the day's meals travel in the payload.
      streakDays: 0,
      dayShare: 0.75,
      nextSlot: 'dinner',
      meals: [],
    });
  });

  it('is a zeroed snapshot for a day without meals', () => {
    expect(snapshotFromMeals([], goals, NOW)).toMatchObject({
      date: '2026-11-27',
      consumedKcal: 0,
      proteinG: 0,
      caloriesRemaining: 2100,
    });
  });

  it('carries the ed safe flag from the caller into the snapshot', () => {
    const snapshot = snapshotFromMeals([], goals, NOW, true);
    expect(snapshot.edSafeMode).toBe(true);
    expect(snapshot.caloriesRemaining).toBe(2100);
    expect(snapshot.updatedAt).toBe(NOW.toISOString());
  });
});

describe('snapshotFromMeals: the U-78 payload fields', () => {
  const dayMeals = [
    { title: 'Overnight oats', slot: 'breakfast', eatenAt: new Date(2026, 10, 27, 8, 5).toISOString(), kcal: 310, synced: true },
    { title: 'Chicken rice bowl', slot: 'lunch', eatenAt: new Date(2026, 10, 27, 12, 40).toISOString(), kcal: 624, synced: false },
  ];

  it('carries the streak and the meals of the day with title, slot, time, kilocalories and sync state', () => {
    const snapshot = snapshotFromMeals([], goals, NOW, false, { streakDays: 12, dayMeals });
    expect(snapshot.streakDays).toBe(12);
    expect(snapshot.meals).toEqual(dayMeals);
  });

  it('carries the share of the local day that has passed, as the ED-Safe ring of Today draws it', () => {
    expect(snapshotFromMeals([], goals, new Date(2026, 10, 27, 12, 0, 0)).dayShare).toBeCloseTo(0.5, 5);
    expect(snapshotFromMeals([], goals, new Date(2026, 10, 27, 0, 0, 0)).dayShare).toBe(0);
  });

  it('names the next meal by the clock, as the Today card does', () => {
    expect(snapshotFromMeals([], goals, new Date(2026, 10, 27, 9, 0)).nextSlot).toBe('breakfast');
    expect(snapshotFromMeals([], goals, new Date(2026, 10, 27, 13, 0)).nextSlot).toBe('lunch');
    expect(snapshotFromMeals([], goals, new Date(2026, 10, 27, 18, 0)).nextSlot).toBe('dinner');
  });

  it('keeps the last six meals and cuts a long title, so the payload stays small', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      title: `Meal ${i} ${'x'.repeat(80)}`,
      slot: 'snacks',
      eatenAt: new Date(2026, 10, 27, 8 + i).toISOString(),
      kcal: 100,
      synced: true,
    }));
    const snapshot = snapshotFromMeals([], goals, NOW, false, { dayMeals: many });
    expect(snapshot.meals).toHaveLength(6);
    expect(snapshot.meals?.[0].title.startsWith('Meal 3')).toBe(true);
    expect(snapshot.meals?.every((m) => m.title.length <= 40)).toBe(true);
  });
});
