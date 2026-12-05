import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import type { GroundedFood, GroundingResult } from '@coachcal/api-contract';

import { resolveBarcode as cascadeResolveBarcode, type CacheStore } from './cascade';
import { fdcFetch, resolveBarcode as fdcResolveBarcode, resolveSearch as fdcResolveSearch } from './fdc';
import { createFatSecretTier } from './fatsecret';
import * as off from './off';

/**
 * Live smoke of the grounding tiers, opt-in: a block runs only with GROUNDING_LIVE=1 (and a key
 * for FoodData Central); scripts/rn/smoke-grounding.sh is the entry point. Plausibility bands,
 * never golden numbers, because upstream data moves between releases: a band is wide enough for
 * a data refresh and tight enough to catch a mapping bug (kJ read as kcal, a per-serving figure
 * read as per-100g, swapped nutrient ids).
 */

const LIVE = process.env.GROUNDING_LIVE === '1';
const REQUEST_TIMEOUT_MS = 30_000; // one tier request aborts after 5 s; a barcode queries up to two forms

const describeFdcLive = LIVE && process.env.USDA_FDC_API_KEY ? describe : describe.skip;
const describeOffLive = LIVE ? describe : describe.skip;
// FatSecret needs its OAuth client id and secret, and the request must leave from an address on the
// key's IP whitelist ("Manage API Keys"): until then every call is error 21 and the search case fails.
// Barcode is a typed miss on the Basic edition (Premier Exclusive endpoint) and is not requested.
const describeFatSecretLive =
  LIVE && process.env.FATSECRET_CLIENT_ID && process.env.FATSECRET_CLIENT_SECRET ? describe : describe.skip;
const FATSECRET_EVIDENCE = resolve(__dirname, '../../../../docs/rn-migration/evidence/BE-10/live-smoke-fatsecret.txt');

interface Band {
  min: number;
  max: number;
}

interface Plausibility {
  kcal: Band;
  proteinG?: Band;
  carbsG?: Band;
  fatG?: Band;
}

const SEARCH_FOODS: Array<{ label: string; band: Plausibility }> = [
  {
    label: 'apple',
    band: { kcal: { min: 30, max: 80 }, carbsG: { min: 10, max: 20 }, fatG: { min: 0, max: 1 } },
  },
  // a plate holds cooked rice (about 130 kcal); dry rice (333 to 370) was the first hit before
  // genericPick.ts and overstated a bowl 2.5x
  {
    label: 'white rice',
    band: { kcal: { min: 100, max: 180 }, proteinG: { min: 0, max: 5 } },
  },
  {
    label: 'butter',
    band: {
      kcal: { min: 600, max: 800 },
      proteinG: { min: 0, max: 5 },
      carbsG: { min: 0, max: 2 },
      fatG: { min: 50, max: 90 },
    },
  },
];

// Skippy peanut butter, UPC-A 037600309806: a Branded row stored in UPC-A form (an EAN-13 query misses it).
const PEANUT_BUTTER = {
  forms: ['037600309806', '0037600309806'],
  ean13: '0037600309806',
  band: { kcal: { min: 550, max: 650 }, proteinG: { min: 18, max: 25 }, fatG: { min: 45, max: 55 } },
};

// Nutella 400 g, a European EAN that the United States database does not list.
const OFF_ONLY_BARCODE = '3017620422003';

function expectWithin(value: number, band: Band): void {
  expect(value).toBeGreaterThanOrEqual(band.min);
  expect(value).toBeLessThanOrEqual(band.max);
}

function expectGrounded(result: GroundingResult, source: 'fdc' | 'off' | 'fatsecret' | 'cache'): GroundedFood {
  expect(result).toHaveProperty('per100g'); // a typed miss prints the miss, never "expected true"
  if (!('per100g' in result)) throw new Error('unreachable: the assertion above already failed');
  expect(result.source).toBe(source);
  const { kcal, proteinG, carbsG, fatG, fiberG } = result.per100g;
  for (const figure of [kcal, proteinG, carbsG, fatG, fiberG]) {
    expect(Number.isFinite(figure)).toBe(true);
    expect(figure).toBeGreaterThanOrEqual(0);
  }
  expect(kcal).toBeGreaterThan(0); // a zero is a miss, never a grounded food
  return result;
}

function expectPlausible(result: GroundedFood, band: Plausibility): void {
  expectWithin(result.per100g.kcal, band.kcal);
  for (const macro of ['proteinG', 'carbsG', 'fatG'] as const) {
    const macroBand = band[macro];
    if (macroBand) expectWithin(result.per100g[macro], macroBand);
  }
}

function memoryCache(): { cache: CacheStore; rows: Map<string, unknown> } {
  const rows = new Map<string, unknown>();
  return {
    rows,
    cache: {
      get: async (key) => rows.get(key) ?? null,
      put: async (key, _source, payload) => {
        rows.set(key, payload);
      },
    },
  };
}

function countFdcRequests(): { count(): number; restore(): void } {
  const real = fdcFetch.impl;
  let requests = 0;
  fdcFetch.impl = (url, init) => {
    requests++;
    return real(url, init);
  };
  return { count: () => requests, restore: () => void (fdcFetch.impl = real) };
}

describeFdcLive('grounding live: FoodData Central', () => {
  it.each(SEARCH_FOODS)('fdc live: a search for "$label" grounds inside its plausibility band', async ({ label, band }) => {
    const result = expectGrounded(await fdcResolveSearch(label), 'fdc');
    expect(result.cacheKey).toBe(`search:${label}`);
    expectPlausible(result, band);
  }, REQUEST_TIMEOUT_MS);

  it.each(PEANUT_BUTTER.forms)('fdc live: the same Branded product grounds from barcode %s (UPC-A or EAN-13)', async (barcode) => {
    const result = expectGrounded(await fdcResolveBarcode(barcode), 'fdc');
    expect(result.cacheKey).toBe(`barcode:${PEANUT_BUTTER.ean13}`);
    expectPlausible(result, PEANUT_BUTTER.band);
  }, REQUEST_TIMEOUT_MS);

  it('fdc live: a barcode outside the Branded data is a typed miss, never kcal 0', async () => {
    expect(await fdcResolveBarcode('9999999999999')).toEqual({ kind: 'not_found' });
  }, REQUEST_TIMEOUT_MS);

  it('cascade live: a FoodData Central hit is cached and the repeat lookup sends no request', async () => {
    const { cache, rows } = memoryCache();
    const counter = countFdcRequests();
    try {
      const first = expectGrounded(await cascadeResolveBarcode(cache, PEANUT_BUTTER.ean13), 'fdc');
      expectPlausible(first, PEANUT_BUTTER.band);
      expect(rows.size).toBe(1);
      expect(rows.get(first.cacheKey)).toEqual(first.per100g);
      const afterFirst = counter.count();
      expect(afterFirst).toBeGreaterThan(0);

      const second = expectGrounded(await cascadeResolveBarcode(cache, PEANUT_BUTTER.ean13), 'cache');
      expect(second.cacheKey).toBe(first.cacheKey);
      expect(second.per100g).toEqual(first.per100g);
      expect(counter.count()).toBe(afterFirst); // the cached answer replaced the provider call
    } finally {
      counter.restore();
    }
  }, REQUEST_TIMEOUT_MS);

  it('cascade live: a barcode FoodData Central does not list falls through to Open Food Facts', async () => {
    const { cache, rows } = memoryCache();
    const result = expectGrounded(await cascadeResolveBarcode(cache, OFF_ONLY_BARCODE), 'off');
    expect(result.cacheKey).toBe(`barcode:${OFF_ONLY_BARCODE}`);
    expectWithin(result.per100g.kcal, { min: 520, max: 560 });
    expect(rows.size).toBe(1);
  }, REQUEST_TIMEOUT_MS);
});

describeOffLive('grounding live: Open Food Facts', () => {
  it('off live: a known product grounds with its per-100g nutriments', async () => {
    const result = expectGrounded(await off.resolveBarcode('3017620422003'), 'off');
    expect(result.cacheKey).toBe('barcode:3017620422003');
    expectWithin(result.per100g.kcal, { min: 520, max: 560 });
    expectWithin(result.per100g.fatG, { min: 28, max: 34 });
  }, REQUEST_TIMEOUT_MS);
});

describeFatSecretLive('grounding live: FatSecret', () => {
  const tier = createFatSecretTier(); // process.env and the real fetch
  const record: string[] = [`# FatSecret live smoke, ${new Date().toISOString()}`];
  afterAll(() => {
    mkdirSync(dirname(FATSECRET_EVIDENCE), { recursive: true });
    writeFileSync(FATSECRET_EVIDENCE, `${record.join('\n')}\n`);
  });

  it('fatsecret live: a search for "apple" grounds inside its plausibility band', async () => {
    const result = expectGrounded(await tier.resolveSearch('apple'), 'fatsecret');
    expect(result.cacheKey).toBe('search:apple');
    expectPlausible(result, SEARCH_FOODS[0]!.band);
    record.push(`search "apple": ${JSON.stringify(result.per100g)}`);
  }, REQUEST_TIMEOUT_MS);

  it('fatsecret live: a barcode is a typed miss without a request (Premier Exclusive)', async () => {
    expect(await tier.resolveBarcode('037600309806')).toEqual({ kind: 'not_found' });
    record.push('barcode 037600309806: not_found (no request, Basic edition)');
  });

  it('fatsecret live: a nonsense query is a typed miss, never kcal 0', async () => {
    expect(await tier.resolveSearch('zzzxqqvit')).toEqual({ kind: 'not_found' });
    record.push('search "zzzxqqvit": not_found');
  }, REQUEST_TIMEOUT_MS);
});
