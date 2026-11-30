/**
 * The `mealsLoggedToday` closure of AppEnvironment.swift (lines 244 to 258), over a details repository
 * double: today's day key from the injected clock, lunch and dinner each asked on their own, a failed
 * read counts as not logged (`try?`).
 */
import { describe, expect, it } from '@jest/globals';

import { loggedMealSlotsToday } from './loggedMealSlots';

type Details = (day: string, slot: string) => Promise<readonly unknown[]>;

const NOON = () => new Date(2026, 10, 30, 12, 0, 0, 0);

describe('loggedMealSlotsToday', () => {
  it('asks for the local day of the injected clock, once per slot', async () => {
    const details = jest.fn(async (_day: string, _slot: string): Promise<readonly unknown[]> => []);
    await loggedMealSlotsToday({ details }, NOON);
    expect(details.mock.calls).toEqual([
      ['2026-11-30', 'lunch'],
      ['2026-11-30', 'dinner'],
    ]);
  });

  it('a slot with at least one detail row is logged; an empty slot is not', async () => {
    const lunchOnly: Details = async (_day, slot) => (slot === 'lunch' ? [{ id: 'a' }] : []);
    expect([...(await loggedMealSlotsToday({ details: lunchOnly }, NOON))]).toEqual(['lunch']);

    const both: Details = async () => [{ id: 'a' }];
    expect([...(await loggedMealSlotsToday({ details: both }, NOON))]).toEqual(['lunch', 'dinner']);

    expect((await loggedMealSlotsToday({ details: async () => [] }, NOON)).size).toBe(0);
  });

  it('a failed read leaves that slot not logged and does not stop the other one', async () => {
    const dinnerOnly: Details = async (_day, slot) => {
      if (slot === 'lunch') throw new Error('db');
      return [{ id: 'b' }];
    };
    expect([...(await loggedMealSlotsToday({ details: dinnerOnly }, NOON))]).toEqual(['dinner']);
  });
});
