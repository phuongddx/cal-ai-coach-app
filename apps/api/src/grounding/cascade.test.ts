/**
 * Deviation from the legacy Deno cascade (_shared/grounding/cascade.ts): a positive food_cache row
 * stores `{ per100g, source }` and a cache hit answers the stored provider (fdc | off | fatsecret),
 * where the Deno cascade stored the bare per100g and always answered 'cache'. A legacy row still
 * answers 'cache'. The client draws the "Powered by fatsecret" line from the answered source.
 */
import { UpstreamError, type GroundedFood, type GroundingResult } from '@coachcal/api-contract';

import butterFixture from '../testing/fixtures/fdc-foundation-butter.json';
import nutellaFixture from '../testing/fixtures/off-product-nutella.json';
import {
  resolveBarcode as cascadeResolveBarcode,
  resolveSearch as cascadeResolveSearch,
  type CacheSource,
  type CacheStore,
  type CascadeTiers,
} from './cascade';
import { fdcFetch, mapFdcNutrients, resolveBarcode, resolveSearch, type FdcFood } from './fdc';
import { barcodeCacheKey, searchCacheKey, toEan13, toUpca } from './normalize';
import * as off from './off';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFdcFetch(responder: (url: string) => Response): { urls: string[]; restore(): void } {
  const urls: string[] = [];
  const original = fdcFetch.impl;
  fdcFetch.impl = (url: string) => {
    urls.push(url);
    return Promise.resolve(responder(url));
  };
  return {
    urls,
    restore: () => {
      fdcFetch.impl = original;
    },
  };
}

function errorChainText(error: unknown): string {
  const parts: string[] = [];
  let current = error;
  while (current instanceof Error) {
    parts.push(current.message);
    current = (current as { cause?: unknown }).cause;
  }
  return parts.join(' | ');
}

/** Sets (or deletes, with undefined) env vars and returns the function that restores them. */
function setEnv(values: Record<string, string | undefined>): () => void {
  const saved = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  return () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

describe('cascade', () => {
  it('fdc: mapFdcNutrients maps the captured Foundation butter fixture via Atwater 2047', () => {
    const per100g = mapFdcNutrients(butterFixture as FdcFood);
    expect(per100g).not.toBeNull(); // the butter fixture must ground (research Pitfall 1)
    expect(per100g?.kcal).toBe(645);
    expect(per100g?.proteinG).toBe(0.85);
    expect(per100g?.carbsG).toBe(0.06);
    expect(per100g?.fatG).toBe(81.11);
    expect(per100g?.fiberG).toBe(0);
  });

  it('fdc: mapFdcNutrients prefers 1008 SR-Legacy energy over the Atwater ids', () => {
    const per100g = mapFdcNutrients({
      foodNutrients: [
        { nutrientId: 2047, unitName: 'KCAL', value: 999 },
        { nutrientId: 1008, unitName: 'KCAL', value: 250 },
      ],
    });
    expect(per100g?.kcal).toBe(250);
  });

  it('fdc: mapFdcNutrients returns null without a KCAL energy id — never kcal 0', () => {
    expect(
      mapFdcNutrients({ foodNutrients: [{ nutrientId: 1003, unitName: 'G', value: 12 }] }),
    ).toBeNull();
    expect(
      mapFdcNutrients({ foodNutrients: [{ nutrientId: 1008, unitName: 'kJ', value: 2000 }] }),
    ).toBeNull();
    expect(mapFdcNutrients({})).toBeNull();
  });

  it('fdc: barcode normalization applies the GTIN-correct rules', () => {
    expect(toUpca('0123456789012')).toBe('123456789012');
    expect(toUpca('01234567890')).toBe('001234567890');
    // GTIN-14 with indicator 0: the UPC-A body is the inner EAN-13 minus its
    // leading 0, check digit re-derived by the 13-digit rule.
    expect(toUpca('00036000291452')).toBe('036000291452');
    expect(() => toUpca('0123456789')).toThrow();
    expect(() => toUpca('3017620422003')).toThrow();
    expect(() => toUpca('10000000000000')).toThrow();

    expect(toEan13('3017620422003')).toBe('3017620422003');
    expect(toEan13('0123456789012')).toBe('0123456789012');
    expect(toEan13('036000291452')).toBe('0036000291452');
    expect(() => toEan13('abc')).toThrow();

    expect(searchCacheKey('  Chicken   Rice ')).toBe('search:chicken rice');
    expect(barcodeCacheKey('3017620422003')).toBe('barcode:3017620422003');
  });

  it('fdc: resolveBarcode queries both UPC-A and EAN-13 variants and matches gtinUpc', async () => {
    const stub = stubFdcFetch((url) => {
      const query = new URL(url).searchParams.get('query');
      if (query === '123456789012') return jsonResponse({ totalHits: 0, foods: [] });
      return jsonResponse({
        totalHits: 2,
        foods: [
          {
            description: 'wrong product',
            gtinUpc: '999999999999',
            foodNutrients: [{ nutrientId: 1008, unitName: 'KCAL', value: 111 }],
          },
          {
            description: 'matched product',
            gtinUpc: '123456789012',
            foodNutrients: [
              { nutrientId: 1008, unitName: 'KCAL', value: 250 },
              { nutrientId: 1003, unitName: 'G', value: 5 },
              { nutrientId: 1004, unitName: 'G', value: 12 },
              { nutrientId: 1005, unitName: 'G', value: 30 },
              { nutrientId: 1079, unitName: 'G', value: 2 },
            ],
          },
        ],
      });
    });
    try {
      const result = await resolveBarcode('0123456789012');
      expect('per100g' in result).toBe(true); // the matched gtinUpc row must ground
      if (!('per100g' in result)) return;
      expect(result.source).toBe('fdc');
      expect(result.cacheKey).toBe('barcode:0123456789012');
      expect(result.per100g.kcal).toBe(250);
      expect(result.per100g.proteinG).toBe(5);

      expect(stub.urls.length).toBe(2); // both barcode variants must be queried
      const queries = stub.urls.map((url) => new URL(url).searchParams.get('query'));
      expect(queries).toEqual(['123456789012', '0123456789012']);
      for (const url of stub.urls) {
        expect(new URL(url).searchParams.get('dataType')).toBe('Branded');
        expect(new URL(url).searchParams.get('api_key')).not.toBeNull();
        expect(url.startsWith('https://api.nal.usda.gov/fdc/v1/foods/search?')).toBe(true);
      }
    } finally {
      stub.restore();
    }
  });

  it('fdc: resolveSearch prefers a generic row, falls back to the first parseable hit, and types the miss', async () => {
    const stub = stubFdcFetch(() =>
      jsonResponse({
        totalHits: 2,
        foods: [
          {
            description: 'energy-less row',
            foodNutrients: [{ nutrientId: 1003, unitName: 'G', value: 1 }],
          },
          butterFixture,
        ],
      }),
    );
    try {
      const result = await resolveSearch('butter');
      expect('per100g' in result).toBe(true);
      if (!('per100g' in result)) return;
      expect(result.source).toBe('fdc');
      expect(result.cacheKey).toBe('search:butter');
      expect(result.per100g.kcal).toBe(645);
      // the generic rows answered, so the branded fallback query never ran
      expect(stub.urls).toHaveLength(1);
      expect(new URL(stub.urls[0] as string).searchParams.get('dataType')).toBe(
        'Foundation,SR Legacy',
      );
    } finally {
      stub.restore();
    }

    // no generic row names the label: the branded first-hit query runs as before
    const branded = stubFdcFetch((url) =>
      new URL(url).searchParams.get('dataType') === 'Foundation,SR Legacy'
        ? jsonResponse({ totalHits: 0, foods: [] })
        : jsonResponse({ totalHits: 1, foods: [butterFixture] }),
    );
    try {
      const result = await resolveSearch('kerrygold');
      expect('per100g' in result && result.per100g.kcal).toBe(645);
      expect(branded.urls.map((u) => new URL(u).searchParams.get('dataType'))).toEqual([
        'Foundation,SR Legacy',
        'Foundation,SR Legacy,Branded',
      ]);
    } finally {
      branded.restore();
    }

    const empty = stubFdcFetch(() => jsonResponse({ totalHits: 0, foods: [] }));
    try {
      expect(await resolveSearch('zz-no-such-food-qx92')).toEqual({ kind: 'not_found' });
    } finally {
      empty.restore();
    }
  });

  it('fdc: a label the search refuses (HTTP 400, like "arugula/leafy greens") is searched once more without punctuation', async () => {
    // The API refuses the label as written on every request and answers the plain form.
    const stub = stubFdcFetch((url) =>
      new URL(url).searchParams.get('query') === 'arugula/leafy greens'
        ? new Response(JSON.stringify({ error: 'Bad Request' }), { status: 400 })
        : jsonResponse({ foods: [butterFixture] }),
    );
    try {
      const result = await resolveSearch('arugula/leafy greens');
      expect('per100g' in result).toBe(true);
      if (!('per100g' in result)) return;
      expect(result.source).toBe('fdc');
      expect(result.cacheKey).toBe(searchCacheKey('arugula/leafy greens'));
      // The generic search and the first-hit search each refuse the label and retry it.
      expect(stub.urls.map((url) => new URL(url).searchParams.get('query'))).toEqual([
        'arugula/leafy greens',
        'arugula leafy greens',
        'arugula/leafy greens',
        'arugula leafy greens',
      ]);
    } finally {
      stub.restore();
    }
  });

  it('fdc: a query that stays refused is a typed miss with one warn line, never a 502 for the whole scan', async () => {
    const stub = stubFdcFetch(() => new Response(JSON.stringify({ error: 'Bad Request' }), { status: 400 }));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await resolveSearch('eggs (bacon)')).toEqual({ kind: 'not_found' });
      expect(stub.urls.map((url) => new URL(url).searchParams.get('query'))).toEqual([
        'eggs (bacon)',
        'eggs bacon',
        'eggs (bacon)',
        'eggs bacon',
      ]);
      expect(warn).toHaveBeenCalledTimes(2); // one line for each of the two searches
      expect(String(warn.mock.calls[0]?.[0])).toContain('400');
      expect(String(warn.mock.calls[0]?.[0])).not.toContain('eggs'); // a label is meal content: it stays out of the log
    } finally {
      warn.mockRestore();
      stub.restore();
    }
  });

  it('fdc: a label that is punctuation only gets no retry and logs nothing', async () => {
    const stub = stubFdcFetch(() => new Response(JSON.stringify({ error: 'Bad Request' }), { status: 400 }));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await resolveSearch('"~"')).toEqual({ kind: 'not_found' });
      expect(stub.urls).toHaveLength(2); // the generic search and the first-hit search, neither retried
      expect(warn).not.toHaveBeenCalled(); // no second search ran, so no line says one did
    } finally {
      warn.mockRestore();
      stub.restore();
    }
  });

  it('fdc: a refused barcode query is a miss for the FDC tier, not an error', async () => {
    const stub = stubFdcFetch(() => new Response(JSON.stringify({ error: 'Bad Request' }), { status: 400 }));
    try {
      expect(await resolveBarcode('037600309806')).toEqual({ kind: 'not_found' });
    } finally {
      stub.restore();
    }
  });

  it('fdc: other non-OK statuses stay the typed UpstreamError', async () => {
    for (const status of [403, 429, 500, 503]) {
      const stub = stubFdcFetch(() => new Response('no', { status }));
      try {
        await expect(resolveSearch('butter')).rejects.toBeInstanceOf(UpstreamError);
        expect(stub.urls).toHaveLength(1);
      } finally {
        stub.restore();
      }
    }
  });

  it('fdc: provider failure raises the typed UpstreamError', async () => {
    const httpError = stubFdcFetch(() => new Response('service unavailable', { status: 503 }));
    try {
      await expect(resolveSearch('butter')).rejects.toBeInstanceOf(UpstreamError);
    } finally {
      httpError.restore();
    }

    const original = fdcFetch.impl;
    fdcFetch.impl = () => Promise.reject(new Error('network down'));
    try {
      await expect(resolveBarcode('3017620422003')).rejects.toBeInstanceOf(UpstreamError);
    } finally {
      fdcFetch.impl = original;
    }
  });

  it('fdc: a provider failure never exposes the request URL or the API key', async () => {
    const key = 'test-key-never-print-me';
    const restoreEnv = setEnv({ USDA_FDC_API_KEY: key });
    const logged: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      }),
    );
    // Node's fetch fails with a bare message and the details in the cause; here the cause holds
    // the request line, the worst case for the key.
    const original = fdcFetch.impl;
    fdcFetch.impl = (url) =>
      Promise.reject(new TypeError('fetch failed', { cause: new Error(`GET ${url} aborted`) }));
    try {
      for (const call of [() => resolveSearch('butter'), () => resolveBarcode('037600309806')]) {
        const error: unknown = await call().catch((thrown: unknown) => thrown);
        expect(error).toBeInstanceOf(UpstreamError);
        expect(errorChainText(error)).not.toContain(key); // neither the message nor a cause chain
      }
      expect(logged.join('\n')).not.toContain(key); // and nothing was logged on the way out
    } finally {
      fdcFetch.impl = original;
      for (const spy of spies) spy.mockRestore();
      restoreEnv();
    }
  });

  it('fdc/off: a 200 non-JSON body is the typed UpstreamError, never a 500', async () => {
    const html = stubFdcFetch(
      () =>
        new Response('<html>gateway error</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    );
    try {
      await expect(resolveSearch('butter')).rejects.toBeInstanceOf(UpstreamError);
    } finally {
      html.restore();
    }

    const originalOff = off.offFetch.impl;
    off.offFetch.impl = () => Promise.resolve(new Response('{"status":1,"pro', { status: 200 }));
    try {
      await expect(off.resolveBarcode('3017620422003')).rejects.toBeInstanceOf(UpstreamError);
    } finally {
      off.offFetch.impl = originalOff;
    }
  });

  it('fdc/off: upstream fetches carry an abort timeout', async () => {
    const seenFdc: { signal?: AbortSignal } = {};
    const originalFdc = fdcFetch.impl;
    fdcFetch.impl = (_url, init) => {
      seenFdc.signal = init?.signal ?? undefined;
      return Promise.resolve(jsonResponse({ totalHits: 0, foods: [] }));
    };
    try {
      await resolveSearch('butter');
    } finally {
      fdcFetch.impl = originalFdc;
    }
    expect(seenFdc.signal).toBeInstanceOf(AbortSignal); // the FDC fetch must receive an abort signal

    const seenOff: { signal?: AbortSignal } = {};
    const originalOff = off.offFetch.impl;
    off.offFetch.impl = (_url, init) => {
      seenOff.signal = init?.signal ?? undefined;
      return Promise.resolve(jsonResponse({ status: 0 }));
    };
    try {
      await off.resolveBarcode('3017620422003');
    } finally {
      off.offFetch.impl = originalOff;
    }
    expect(seenOff.signal).toBeInstanceOf(AbortSignal); // the OFF fetch must receive an abort signal
  });

  it('off: resolves the captured nutella fixture through GroundedFoodSchema', async () => {
    const restoreEnv = setEnv({ OFF_USER_AGENT: 'CoachCal/0.1 (test-agent)' });
    const original = off.offFetch.impl;
    const urls: string[] = [];
    let seenUserAgent: string | null = null;
    off.offFetch.impl = (url, init) => {
      urls.push(url);
      seenUserAgent = new Headers(init?.headers).get('User-Agent');
      return Promise.resolve(jsonResponse(nutellaFixture));
    };
    try {
      const result = await off.resolveBarcode('3017620422003');
      expect('per100g' in result).toBe(true); // the nutella fixture must ground
      if (!('per100g' in result)) return;
      expect(result.source).toBe('off');
      expect(result.cacheKey).toBe('barcode:3017620422003');
      expect(result.per100g.kcal).toBe(539);
      expect(result.per100g.proteinG).toBe(6.3);
      expect(result.per100g.carbsG).toBe(57.5);
      expect(result.per100g.fatG).toBe(30.9);
      expect(result.per100g.fiberG).toBe(3.4);
      expect(urls.length).toBe(1);
      const url = new URL(urls[0] as string);
      expect(url.pathname).toBe('/api/v2/product/3017620422003.json');
      expect(url.searchParams.get('fields')).toBe('code,product_name,nutriments');
      expect(seenUserAgent).toBe('CoachCal/0.1 (test-agent)');
    } finally {
      off.offFetch.impl = original;
      restoreEnv();
    }
  });

  it('off: status-0, missing-product, and missing-energy bodies are typed misses', async () => {
    const original = off.offFetch.impl;
    off.offFetch.impl = (url) => {
      if (url.includes('1000000000001')) return Promise.resolve(jsonResponse({ status: 0 }));
      if (url.includes('2000000000002')) return Promise.resolve(jsonResponse({ status: 1 }));
      return Promise.resolve(
        jsonResponse({ status: 1, product: { nutriments: { proteins_100g: 4 } } }),
      );
    };
    try {
      expect(await off.resolveBarcode('1000000000001')).toEqual({ kind: 'not_found' });
      expect(await off.resolveBarcode('2000000000002')).toEqual({ kind: 'not_found' });
      // missing energy must miss, never kcal 0
      expect(await off.resolveBarcode('3000000000003')).toEqual({ kind: 'not_found' });
    } finally {
      off.offFetch.impl = original;
    }
  });
});

interface FakeCacheRow {
  cache_key: string;
  source: string;
  payload: unknown;
  expires_at: string;
}

/** In-memory CacheStore: get honours expiry (like cache_get), put records expires_at. */
function fakeCache(seed: FakeCacheRow[] = []): { cache: CacheStore; writes: FakeCacheRow[] } {
  const rows = new Map(seed.map((row) => [row.cache_key, row]));
  const writes: FakeCacheRow[] = [];
  const cache: CacheStore = {
    get: async (key: string) => {
      const row = rows.get(key);
      return row && new Date(row.expires_at).getTime() > Date.now() ? row.payload : null;
    },
    put: async (key: string, source: CacheSource, payload: unknown, ttlMs: number) => {
      const row = {
        cache_key: key,
        source,
        payload,
        expires_at: new Date(Date.now() + ttlMs).toISOString(),
      };
      writes.push(row);
      rows.set(key, row);
    },
  };
  return { cache, writes };
}

function stubTiers(config: {
  fdcBarcode?: GroundingResult;
  fdcSearch?: GroundingResult;
  off?: GroundingResult;
  fatsecret?: GroundingResult;
  fatsecretSearch?: GroundingResult;
  fdcBarcodeThrows?: Error;
}): { tiers: CascadeTiers; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    tiers: {
      fdc: {
        resolveBarcode: async () => {
          calls.push('fdc');
          if (config.fdcBarcodeThrows) throw config.fdcBarcodeThrows;
          return config.fdcBarcode ?? { kind: 'not_found' };
        },
        resolveSearch: async () => {
          calls.push('fdcSearch');
          return config.fdcSearch ?? { kind: 'not_found' };
        },
      },
      off: {
        resolveBarcode: async () => {
          calls.push('off');
          return config.off ?? { kind: 'not_found' };
        },
      },
      fatsecret: {
        resolveBarcode: async () => {
          calls.push('fatsecret');
          return config.fatsecret ?? { kind: 'not_found' };
        },
        resolveSearch: async () => {
          calls.push('fatsecretSearch');
          return config.fatsecretSearch ?? { kind: 'not_found' };
        },
      },
    },
  };
}

function grounded(source: 'fdc' | 'off' | 'fatsecret', kcal: number): GroundedFood {
  return {
    source,
    cacheKey: 'overwritten-by-cascade',
    per100g: { kcal, proteinG: 1, carbsG: 2, fatG: 3, fiberG: 4 },
  };
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function withinTolerance(actualIso: string | undefined, expectedMs: number): void {
  const actual = new Date(actualIso as string).getTime();
  // expires_at must be within a minute of the expected time
  expect(Math.abs(actual - expectedMs)).toBeLessThan(60_000);
}

describe('cascade (cache-first tiers)', () => {
  it('cascade: barcode precedence is fdc then off then fatsecret', async () => {
    const { cache, writes } = fakeCache();
    const { tiers, calls } = stubTiers({ fatsecret: grounded('fatsecret', 250) });
    const result = await cascadeResolveBarcode(cache, '3017620422003', tiers);
    expect('per100g' in result).toBe(true);
    if (!('per100g' in result)) return;
    expect(result.source).toBe('fatsecret');
    expect(result.cacheKey).toBe('barcode:3017620422003');
    expect(calls).toEqual(['fdc', 'off', 'fatsecret']);
    expect(writes.length).toBe(1);
    expect(writes[0]?.source).toBe('fatsecret');
  });

  it('cascade: an fdc hit stops the tier chain', async () => {
    const { cache } = fakeCache();
    const { tiers, calls } = stubTiers({ fdcBarcode: grounded('fdc', 645) });
    const result = await cascadeResolveBarcode(cache, '0123456789012', tiers);
    expect('per100g' in result).toBe(true);
    if (!('per100g' in result)) return;
    expect(result.source).toBe('fdc');
    expect(calls).toEqual(['fdc']);
  });

  it('cascade: a legacy cache row (bare per100g) short-circuits with zero tier calls and answers cache', async () => {
    const { cache, writes } = fakeCache([
      {
        cache_key: 'barcode:3017620422003',
        source: 'off',
        payload: { kcal: 539, proteinG: 6.3, carbsG: 57.5, fatG: 30.9, fiberG: 3.4 },
        expires_at: new Date(Date.now() + HOUR).toISOString(),
      },
    ]);
    const { tiers, calls } = stubTiers({});
    const result = await cascadeResolveBarcode(cache, '3017620422003', tiers);
    expect('per100g' in result).toBe(true);
    if (!('per100g' in result)) return;
    expect(result.source).toBe('cache');
    expect(result.per100g.kcal).toBe(539);
    expect(calls).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('cascade: a cache row that stores a provider answers that provider, not cache', async () => {
    const per100g = { kcal: 52, proteinG: 0.3, carbsG: 14, fatG: 0.2, fiberG: 2.4 };
    const { cache, writes } = fakeCache([
      {
        cache_key: 'search:apple',
        source: 'fatsecret',
        payload: { per100g, source: 'fatsecret' },
        expires_at: new Date(Date.now() + HOUR).toISOString(),
      },
    ]);
    const { tiers, calls } = stubTiers({});
    const result = await cascadeResolveSearch(cache, 'Apple', tiers);
    expect(result).toEqual({ source: 'fatsecret', cacheKey: 'search:apple', per100g });
    expect(calls).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('cascade: a stored object whose source is not a provider answers cache', async () => {
    const per100g = { kcal: 52, proteinG: 0.3, carbsG: 14, fatG: 0.2, fiberG: 2.4 };
    const { cache } = fakeCache([
      {
        cache_key: 'search:apple',
        source: 'fdc',
        payload: { per100g, source: 'negative' },
        expires_at: new Date(Date.now() + HOUR).toISOString(),
      },
    ]);
    const result = await cascadeResolveSearch(cache, 'apple', stubTiers({}).tiers);
    expect(result).toEqual({ source: 'cache', cacheKey: 'search:apple', per100g });
  });

  it('cascade: a stored object with a broken per100g is a miss that re-grounds', async () => {
    const { cache } = fakeCache([
      {
        cache_key: 'search:apple',
        source: 'fatsecret',
        payload: { per100g: { kcal: -1 }, source: 'fatsecret' },
        expires_at: new Date(Date.now() + HOUR).toISOString(),
      },
    ]);
    const { tiers, calls } = stubTiers({ fdcSearch: grounded('fdc', 42) });
    const result = await cascadeResolveSearch(cache, 'apple', tiers);
    expect('per100g' in result && result.source).toBe('fdc');
    expect(calls).toEqual(['fdcSearch']);
  });

  it('cascade: an expired positive row is a miss that re-grounds and rewrites', async () => {
    const { cache, writes } = fakeCache([
      {
        cache_key: 'barcode:3017620422003',
        source: 'fdc',
        payload: { kcal: 1, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 },
        expires_at: new Date(Date.now() - 1000).toISOString(),
      },
    ]);
    const { tiers, calls } = stubTiers({ fdcBarcode: grounded('fdc', 645) });
    const result = await cascadeResolveBarcode(cache, '3017620422003', tiers);
    expect('per100g' in result).toBe(true);
    if (!('per100g' in result)) return;
    expect(result.per100g.kcal).toBe(645);
    expect(calls).toEqual(['fdc']);
    expect(writes.length).toBe(1);
  });

  it('cascade: a negative cache row short-circuits within TTL with zero tier calls', async () => {
    const { cache, writes } = fakeCache([
      {
        cache_key: 'search:ghost food',
        source: 'negative',
        payload: { notFound: true },
        expires_at: new Date(Date.now() + HOUR).toISOString(),
      },
    ]);
    const { tiers, calls } = stubTiers({ fdcSearch: grounded('fdc', 100) });
    const result = await cascadeResolveSearch(cache, 'Ghost Food', tiers);
    expect(result).toEqual({ kind: 'not_found' });
    expect(calls).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('cascade: an upstream provider failure raises UpstreamError and writes nothing', async () => {
    const { cache, writes } = fakeCache();
    const { tiers } = stubTiers({
      fdcBarcodeThrows: new UpstreamError('fdc search returned a non-OK status'),
    });
    await expect(cascadeResolveBarcode(cache, '3017620422003', tiers)).rejects.toBeInstanceOf(
      UpstreamError,
    );
    expect(writes).toEqual([]);
  });

  it('cascade: a positive barcode resolution writes one 30-day per-100g row', async () => {
    const { cache, writes } = fakeCache();
    const { tiers } = stubTiers({ fdcBarcode: grounded('fdc', 645) });
    const before = Date.now();
    const result = await cascadeResolveBarcode(cache, '0123456789012', tiers);
    expect('per100g' in result).toBe(true);
    if (!('per100g' in result)) return;
    expect(result.cacheKey).toBe('barcode:0123456789012');
    expect(writes.length).toBe(1);
    expect(writes[0]?.cache_key).toBe('barcode:0123456789012');
    expect(writes[0]?.source).toBe('fdc');
    expect(writes[0]?.payload).toEqual({
      per100g: { kcal: 645, proteinG: 1, carbsG: 2, fatG: 3, fiberG: 4 },
      source: 'fdc',
    });
    withinTolerance(writes[0]?.expires_at, before + 30 * DAY);
  });

  it('cascade: an unknown barcode after all tiers writes one 24h negative row', async () => {
    const { cache, writes } = fakeCache();
    const { tiers } = stubTiers({});
    const before = Date.now();
    const result = await cascadeResolveBarcode(cache, '9999999999999', tiers);
    expect(result).toEqual({ kind: 'not_found' });
    expect(writes.length).toBe(1);
    expect(writes[0]?.source).toBe('negative');
    expect(writes[0]?.payload).toEqual({ notFound: true });
    withinTolerance(writes[0]?.expires_at, before + DAY);
  });

  it('cascade: a second lookup of the same unknown barcode performs zero tier calls', async () => {
    const { cache } = fakeCache();
    const first = stubTiers({});
    await cascadeResolveBarcode(cache, '9999999999999', first.tiers);
    expect(first.calls).toEqual(['fdc', 'off', 'fatsecret']);
    const second = stubTiers({ fdcBarcode: grounded('fdc', 5) });
    const result = await cascadeResolveBarcode(cache, '9999999999999', second.tiers);
    expect(result).toEqual({ kind: 'not_found' });
    expect(second.calls).toEqual([]); // the negative row must suppress all provider calls
  });

  it('cascade: an fdc search hit caches for 7 days and never consults fatsecret', async () => {
    const { cache, writes } = fakeCache();
    const { tiers, calls } = stubTiers({ fdcSearch: grounded('fdc', 145) });
    const before = Date.now();
    const result = await cascadeResolveSearch(cache, '  Chicken   Rice ', tiers);
    expect('per100g' in result).toBe(true);
    if (!('per100g' in result)) return;
    expect(result.cacheKey).toBe('search:chicken rice');
    expect(calls).toEqual(['fdcSearch']); // an fdc hit stops the chain; off has no search tier
    expect(writes.length).toBe(1);
    expect(writes[0]?.cache_key).toBe('search:chicken rice');
    expect(writes[0]?.source).toBe('fdc');
    withinTolerance(writes[0]?.expires_at, before + 7 * DAY);
  });

  it('cascade: a search fdc misses and fatsecret answers is grounded with source fatsecret', async () => {
    const { cache } = fakeCache();
    const { tiers, calls } = stubTiers({ fatsecretSearch: grounded('fatsecret', 52) });
    const result = await cascadeResolveSearch(cache, 'Apple', tiers);
    expect('per100g' in result).toBe(true);
    if (!('per100g' in result)) return;
    expect(result.source).toBe('fatsecret');
    expect(result.cacheKey).toBe('search:apple');
    expect(result.per100g.kcal).toBe(52);
    expect(calls).toEqual(['fdcSearch', 'fatsecretSearch']);
  });

  it('cascade: a fatsecret search hit is cached for 7 days under its own source', async () => {
    const { cache, writes } = fakeCache();
    const { tiers } = stubTiers({ fatsecretSearch: grounded('fatsecret', 52) });
    const before = Date.now();
    await cascadeResolveSearch(cache, 'Apple', tiers);
    expect(writes.length).toBe(1);
    expect(writes[0]?.cache_key).toBe('search:apple');
    expect(writes[0]?.source).toBe('fatsecret');
    expect(writes[0]?.payload).toEqual({
      per100g: { kcal: 52, proteinG: 1, carbsG: 2, fatG: 3, fiberG: 4 },
      source: 'fatsecret',
    });
    withinTolerance(writes[0]?.expires_at, before + 7 * DAY);
  });

  it('cascade: a fatsecret barcode hit is cached for 30 days under its own source', async () => {
    const { cache, writes } = fakeCache();
    const { tiers } = stubTiers({ fatsecret: grounded('fatsecret', 250) });
    const before = Date.now();
    await cascadeResolveBarcode(cache, '3017620422003', tiers);
    expect(writes.length).toBe(1);
    expect(writes[0]?.source).toBe('fatsecret');
    withinTolerance(writes[0]?.expires_at, before + 30 * DAY);
  });

  it('cascade: a search every tier misses is a typed miss with a 24h negative row', async () => {
    const { cache, writes } = fakeCache();
    const { tiers, calls } = stubTiers({});
    const before = Date.now();
    expect(await cascadeResolveSearch(cache, 'ghost-food', tiers)).toEqual({ kind: 'not_found' });
    expect(calls).toEqual(['fdcSearch', 'fatsecretSearch']);
    expect(writes.length).toBe(1);
    expect(writes[0]?.source).toBe('negative');
    withinTolerance(writes[0]?.expires_at, before + DAY);
  });

  it('cascade: an fdc search failure raises UpstreamError before fatsecret is asked', async () => {
    const { cache, writes } = fakeCache();
    const { tiers, calls } = stubTiers({});
    tiers.fdc.resolveSearch = async () => {
      throw new UpstreamError('fdc search returned a non-OK status');
    };
    await expect(cascadeResolveSearch(cache, 'apple', tiers)).rejects.toBeInstanceOf(UpstreamError);
    expect(calls).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('cascade: a search miss writes a negative row and the repeat short-circuits', async () => {
    const { cache } = fakeCache();
    const first = stubTiers({});
    expect(await cascadeResolveSearch(cache, 'ghost-food', first.tiers)).toEqual({
      kind: 'not_found',
    });
    const second = stubTiers({ fdcSearch: grounded('fdc', 42) });
    expect(await cascadeResolveSearch(cache, 'ghost-food', second.tiers)).toEqual({
      kind: 'not_found',
    });
    expect(second.calls).toEqual([]);
  });
});
