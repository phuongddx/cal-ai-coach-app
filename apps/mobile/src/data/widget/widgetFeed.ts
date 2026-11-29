/**
 * The feed of the home screen widget (U-78): builds the App Group payload and hands it to the publisher.
 *
 * The binding calls `push(meals)` after every read of the diary. The feed also republishes when the ED-Safe
 * switch flips, because a flip changes what the widget must draw without any new meal or sync run. The flag is read
 * through `readEdSafe` (the design system's one API), never stored here: the binding injects it.
 */
import type { MealTotalsInput } from '@coachcal/core';

import type { SnapshotFromMeals, WidgetGoals } from './snapshotFromMeals';
import { snapshotFromMeals } from './snapshotFromMeals';
import type { WidgetMeal } from '../../widgets/CaloriesWidget';

export type FeedMeal = MealTotalsInput & { eatenAt: string };

export type WidgetFeedDeps = {
  now: () => Date;
  /** `edSafeMode` of the design system. */
  readEdSafe: () => boolean;
  /** Calls `onChange` whenever the ED-Safe switch may have flipped (a poll calls it every tick); returns the unsubscribe. */
  watchEdSafe: (onChange: () => void) => () => void;
  readGoals: () => Promise<WidgetGoals>;
  /** The live diary rows of the local day `day` (`YYYY-MM-DD`) with slot and sync state, oldest first. */
  readDayMeals: (day: string) => Promise<WidgetMeal[]>;
  readStreak: () => Promise<number>;
  /** Returns false (or throws) when the widget refused the timeline: the feed then tries again on the next tick or read. */
  publish: (snapshot: SnapshotFromMeals) => void | boolean;
};

export type WidgetFeed = {
  push: (meals: readonly FeedMeal[]) => Promise<void>;
  /** Resolves when every queued publish has finished (tests). */
  idle: () => Promise<void>;
  stop: () => void;
};

const pad2 = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function createWidgetFeed(deps: WidgetFeedDeps): WidgetFeed {
  let lastMeals: readonly FeedMeal[] | null = null;
  let lastKey = '';
  // The flag the payload on the widget carries: the watch compares against it, not against what it saw last.
  let publishedEdSafe: boolean | null = null;
  // Serialized so a slow read never overwrites a newer one.
  let chain: Promise<void> = Promise.resolve();

  const run = async (meals: readonly FeedMeal[]) => {
    const now = deps.now();
    const [goals, dayMeals, streakDays] = await Promise.all([
      deps.readGoals(),
      deps.readDayMeals(dayOf(now)).catch(() => [] as WidgetMeal[]),
      deps.readStreak().catch(() => 0),
    ]);
    const snapshot = snapshotFromMeals(meals, goals, now, deps.readEdSafe(), { streakDays, dayMeals });
    // The same dedupe key the binding used (`JSON.stringify(snapshot)`): an identical payload is not published twice.
    const key = JSON.stringify(snapshot);
    if (key === lastKey) return;
    if (deps.publish(snapshot) === false) return;
    // Only after the publish went through: a refusal or a throw leaves the flag unpublished, so the next tick tries again.
    lastKey = key;
    publishedEdSafe = snapshot.edSafeMode;
  };

  const enqueue = (meals: readonly FeedMeal[]) => {
    chain = chain.then(() => run(meals)).catch(() => undefined);
    return chain;
  };

  const unwatch = deps.watchEdSafe(() => {
    // Nothing to redraw before the first read of the diary, nor while the widget already carries the flag.
    if (lastMeals !== null && deps.readEdSafe() !== publishedEdSafe) void enqueue(lastMeals);
  });

  return {
    push: (meals) => {
      lastMeals = meals;
      return enqueue(meals);
    },
    idle: () => chain,
    stop: unwatch,
  };
}

/**
 * The design system exports the flag and hooks, no plain subscriber: tick every `intervalMs` (1000 ms; see the
 * findings of U-78). The tick carries no flag: the feed compares the current flag with the one it last published.
 */
export function pollEdSafe(intervalMs = 1000): (onChange: () => void) => () => void {
  return (onChange) => {
    const timer = setInterval(onChange, intervalMs);
    return () => clearInterval(timer);
  };
}
