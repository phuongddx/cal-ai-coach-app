// The widget module calls createWidget, which needs the expo-widgets native module.
jest.mock('../../widgets/CaloriesWidget', () => ({
  __esModule: true,
  default: { updateTimeline: jest.fn(), reload: jest.fn() },
}));

import { createWidgetFeed, pollEdSafe } from './widgetFeed';
import type { SnapshotFromMeals } from './snapshotFromMeals';

const NOW = new Date(2026, 10, 27, 18, 0, 0);
const goals = { kcal: 2100, proteinG: 130, carbsG: 210, fatG: 70 };
const meal = { eatenAt: new Date(2026, 10, 27, 12, 0).toISOString(), kcal: 300, proteinG: 10, carbsG: 20, fatG: 5, fiberG: 1 };

function setup(initialEdSafe = false, publishFails: { count: number; mode?: 'throw' | 'false' } = { count: 0 }) {
  let edSafe = initialEdSafe;
  const watchers = new Set<() => void>();
  const published: SnapshotFromMeals[] = [];
  let goalReads = 0;
  const feed = createWidgetFeed({
    now: () => NOW,
    readEdSafe: () => edSafe,
    watchEdSafe: (onChange) => {
      watchers.add(onChange);
      return () => watchers.delete(onChange);
    },
    readGoals: async () => {
      goalReads += 1;
      return goals;
    },
    readDayMeals: async () => [
      { title: 'Oats', slot: 'breakfast', eatenAt: new Date(2026, 10, 27, 8).toISOString(), kcal: 300, synced: true },
    ],
    readStreak: async () => 12,
    publish: (snapshot) => {
      if (publishFails.count > 0) {
        publishFails.count -= 1;
        if (publishFails.mode === 'false') return false; // the real `publish` answers false and logs
        throw new Error('the widget refused the timeline');
      }
      published.push(snapshot);
    },
  });
  const flip = async (value: boolean) => {
    edSafe = value;
    watchers.forEach((w) => w());
    await feed.idle();
  };
  const tick = async () => {
    watchers.forEach((w) => w());
    await feed.idle();
  };
  const setFlag = (value: boolean) => {
    edSafe = value;
  };
  return { feed, published, flip, watchers, tick, setFlag, goalReads: () => goalReads };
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

describe('the ED-Safe watch compares against the flag the feed last published', () => {
  it('does no read at all on a tick while the flag still equals the one on the widget', async () => {
    const { feed, tick, goalReads } = setup(false);
    await feed.push([meal]);
    const before = goalReads();
    await tick();
    await tick();
    expect(goalReads()).toBe(before);
  });

  it('republishes a flag that flipped and flipped back inside one poll window, after a diary push carried the flipped one', async () => {
    const { feed, published, tick, setFlag } = setup(false);
    await feed.push([meal]);
    setFlag(true);
    await feed.push([meal]); // a diary read in the window publishes the flipped flag
    setFlag(false); // and the person flips back before the next tick
    await tick();
    expect(published.map((s) => s.edSafeMode)).toEqual([false, true, false]);
  });
});

describe('a publish that failed is retried by the next tick', () => {
  it('keeps the flag unpublished until a publish went through, so the poll tries again', async () => {
    const fails = { count: 0 };
    const { feed, published, tick, setFlag } = setup(false, fails);
    await feed.push([meal]);
    setFlag(true);
    fails.count = 1;
    await tick(); // the publish of the flipped flag throws
    expect(published.map((s) => s.edSafeMode)).toEqual([false]);
    await tick(); // the poll still sees a flag the widget does not carry
    expect(published.map((s) => s.edSafeMode)).toEqual([false, true]);
  });
});

describe('a publish answered false is retried too', () => {
  it('the real publish answers false when the widget refuses: the flag stays unpublished', async () => {
    const fails: { count: number; mode: 'false' } = { count: 0, mode: 'false' };
    const { feed, published, tick, setFlag } = setup(false, fails);
    await feed.push([meal]);
    setFlag(true);
    fails.count = 1;
    await tick();
    expect(published.map((s) => s.edSafeMode)).toEqual([false]);
    await tick();
    expect(published.map((s) => s.edSafeMode)).toEqual([false, true]);
  });
});

describe('pollEdSafe', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('ticks every 1000 ms by default and stops on unsubscribe: the feed decides whether the flag moved', () => {
    const onChange = jest.fn();
    const stop = pollEdSafe()(onChange);
    jest.advanceTimersByTime(999);
    expect(onChange).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(2000);
    expect(onChange).toHaveBeenCalledTimes(3);
    stop();
    jest.advanceTimersByTime(5000);
    expect(onChange).toHaveBeenCalledTimes(3);
  });
});
