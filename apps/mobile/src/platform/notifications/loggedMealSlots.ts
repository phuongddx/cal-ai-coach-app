/**
 * The `mealsLoggedToday` closure of `AppEnvironment.swift` (lines 244 to 258): which of today's meal
 * slots hold at least one detail row. The day is the local calendar day of the injected clock
 * (`DayKey.string(for: now())`); each slot is read on its own and a failed read counts as not logged
 * (`try?`), so one bad read never stops the other slot or the refresh.
 */
import { dayKey } from '@coachcal/core';
import type { MealSlot } from '@coachcal/core';

export interface MealDetailsReader {
  details(forDay: string, mealSlot: string): Promise<readonly unknown[]>;
}

export async function loggedMealSlotsToday(reader: MealDetailsReader, now: () => Date): Promise<Set<MealSlot>> {
  const day = dayKey(now());
  const logged = new Set<MealSlot>();
  for (const slot of ['lunch', 'dinner'] as const) {
    const rows = await reader.details(day, slot).catch(() => []);
    if (rows.length > 0) logged.add(slot);
  }
  return logged;
}
