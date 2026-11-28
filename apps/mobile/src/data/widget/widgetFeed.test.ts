// The widget module calls createWidget, which needs the expo-widgets native module.
jest.mock('../../widgets/CaloriesWidget', () => ({
  __esModule: true,
  default: { updateTimeline: jest.fn(), reload: jest.fn() },
}));

import { createWidgetFeed } from './widgetFeed';
import type { SnapshotFromMeals } from './snapshotFromMeals';

const NOW = new Date(2026, 10, 27, 18, 0, 0);
const goals = { kcal: 2100, proteinG: 130, carbsG: 210, fatG: 70 };
const meal = { eatenAt: new Date(2026, 10, 27, 12, 0).toISOString(), kcal: 300, proteinG: 10, carbsG: 20, fatG: 5, fiberG: 1 };

function setup(initialEdSafe = false) {
  let edSafe = initialEdSafe;
  const watchers = new Set<() => void>();
  const published: SnapshotFromMeals[] = [];
  const feed = createWidgetFeed({
    now: () => NOW,
    readEdSafe: () => edSafe,
    watchEdSafe: (onChange) => {
      watchers.add(onChange);
      return () => watchers.delete(onChange);
    },
    readGoals: async () => goals,
    readDayMeals: async () => [
      { title: 'Oats', slot: 'breakfast', eatenAt: new Date(2026, 10, 27, 8).toISOString(), kcal: 300, synced: true },
    ],
    readStreak: async () => 12,
    publish: (snapshot) => {
      published.push(snapshot);
    },
  });
  const flip = async (value: boolean) => {
    edSafe = value;
    watchers.forEach((w) => w());
    await feed.idle();
  };
  return { feed, published, flip, watchers };
}

describe('the widget feed', () => {
  it('publishes the ED-Safe flag of the design system, not a constant false', async () => {
    const { feed, published } = setup(true);
    await feed.push([meal]);
    expect(published).toHaveLength(1);
    expect(published[0].edSafeMode).toBe(true);
  });

  it('puts the streak and the meals of the day in the payload', async () => {
    const { feed, published } = setup();
    await feed.push([meal]);
    expect(published[0].streakDays).toBe(12);
    expect(published[0].meals).toEqual([
      { title: 'Oats', slot: 'breakfast', eatenAt: new Date(2026, 10, 27, 8).toISOString(), kcal: 300, synced: true },
    ]);
  });

  it('publishes again when the ED-Safe switch flips, without a new meal or sync', async () => {
    const { feed, published, flip } = setup(false);
    await feed.push([meal]);
    await flip(true);
    expect(published.map((s) => s.edSafeMode)).toEqual([false, true]);
    await flip(false);
    expect(published.map((s) => s.edSafeMode)).toEqual([false, true, false]);
  });

  it('does not publish a payload that did not change', async () => {
    const { feed, published } = setup();
    await feed.push([meal]);
    await feed.push([meal]);
    expect(published).toHaveLength(1);
  });

  it('stays silent when the switch flips before the first read of the diary', async () => {
    const { published, flip } = setup(false);
    await flip(true);
    expect(published).toHaveLength(0);
  });

  it('stops watching the switch on stop', async () => {
    const { feed, watchers } = setup();
    feed.stop();
    expect(watchers.size).toBe(0);
  });
});
