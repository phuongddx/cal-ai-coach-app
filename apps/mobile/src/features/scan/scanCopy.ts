/** Display strings shared by the scan screens (ManualLogSheet.mealName, with the fourth slot named "Snack" as the Ember frames do, and the abbreviated reset date). */
import type { EntitlementSnapshot } from '../billing/entitlementStore';
import type { MealSlot } from './scanTypes';

export function mealName(slot: MealSlot): string {
  return slot === 'snacks' ? 'Snack' : slot.charAt(0).toUpperCase() + slot.slice(1);
}

/** The meal segment of Review and Describe: the Ember frames name the fourth slot "Snack". */
export const MEAL_SEGMENT_OPTIONS: ReadonlyArray<{ value: MealSlot; label: string }> = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'snacks', label: 'Snack' },
];

/**
 * The free-scan quota a view may draw (U-108), or null when nothing may be drawn: the read is
 * unknown or failed, the user is premium (quota null), or the window holds no scans at all
 * (scanLimit 0). `remaining` is the one figure the client computes, scanLimit - scansUsed; every
 * other figure is the endpoint's own.
 */
export function drawableQuota(snapshot: EntitlementSnapshot): { remaining: number; limit: number } | null {
  if (snapshot.kind !== 'ready') return null;
  const quota = snapshot.response.quota;
  if (quota === null || quota.scanLimit <= 0) return null;
  return { remaining: quota.scanLimit - quota.scansUsed, limit: quota.scanLimit };
}

/** The viewfinder chip (frame 01): "2 of 3 free scans left this week". */
export function quotaPillText(quota: { remaining: number; limit: number }): string {
  return `${quota.remaining} of ${quota.limit} free scans left this week`;
}

/**
 * The Describe dock line (frame 72): "Breakfast · uses 1 of your 2 free scans left this week".
 * The meal name is the slot's, the remaining count is the endpoint's, and the 1 is the frame's own
 * constant: this estimate spends one scan.
 */
export function quotaLineText(meal: string, quota: { remaining: number; limit: number }): string {
  return `${meal} · uses 1 of your ${quota.remaining} free scans left this week`;
}

/** The weekday the quota window resets on, in the user's time zone: "Monday". Empty when the date is unreadable. */
export function resetWeekday(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { weekday: 'long' });
}

/** U-110: the row under "Review needed" that opens the food search for that one item (replace mode). */
export const SEARCH_FOR_ITEM = 'Search for this item';

/** `Date.formatted(date: .abbreviated, time: .omitted)` in the en_US locale: "Nov 27, 2026". */
export function abbreviatedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Analyzing (Ember frames 02 and 120): the photo scan reads a plate, a barcode scan looks a product up. */
export const ANALYZING_TITLE = 'Reading your plate';
export const ANALYZING_BARCODE_TITLE = 'Looking up the product';

/**
 * The time line under the title. A barcode lookup never asks the vision model and keeps the frame's
 * "Usually under 5 seconds". A photo scan takes longer: measured end to end on 2026-12-06 against
 * the local API (40 plates, Cloudflare as the vision model, cold food cache) 36 answered, at a
 * median of 6.9 s and a 95th percentile of 12.6 s; 6 of the 36 passed 10 s and none passed 20 s.
 * So the photo line names 10 seconds, and two later lines answer a long wait instead of repeating
 * a claim the wait has broken.
 */
export const ANALYZING_TIME_LINE = 'Usually under 10 seconds';
export const ANALYZING_BARCODE_TIME_LINE = 'Usually under 5 seconds';
export const ANALYZING_SLOW_AFTER_MS = 10_000;
export const ANALYZING_SLOW_LINE = 'Still working. Some meals take a little longer.';
export const ANALYZING_VERY_SLOW_AFTER_MS = 20_000;
export const ANALYZING_VERY_SLOW_LINE = 'Taking longer than usual.';

/** The time line of a photo scan after `elapsedMs`. */
export function analyzingTimeLine(elapsedMs: number): string {
  if (elapsedMs >= ANALYZING_VERY_SLOW_AFTER_MS) return ANALYZING_VERY_SLOW_LINE;
  if (elapsedMs >= ANALYZING_SLOW_AFTER_MS) return ANALYZING_SLOW_LINE;
  return ANALYZING_TIME_LINE;
}
