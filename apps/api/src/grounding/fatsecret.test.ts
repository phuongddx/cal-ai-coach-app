import type { GroundedFood, GroundingResult } from '@coachcal/api-contract';

import {
  createFatSecretTier,
  fatsecretFetch,
  resolveBarcode as defaultResolveBarcode,
  resolveSearch as defaultResolveSearch,
  type FetchSeam,
} from './fatsecret';
import { fdcFetch, resolveSearch as fdcResolveSearch } from './fdc';
import { searchCacheKey } from './normalize';

// Every case drives the tier through a stubbed fetch that records its calls: no test opens a
// socket, and the no-credential cases assert zero requests.

const CLIENT_ID = 'test-client-id-xyz';
const CLIENT_SECRET = 'test-client-secret-abc';
const BASIC_KEY = { FATSECRET_CLIENT_ID: CLIENT_ID, FATSECRET_CLIENT_SECRET: CLIENT_SECRET };
const IP_MESSAGE = 'Invalid IP address detected: 203.0.113.7';
const DAY_SECONDS = 86_400;

interface Call {
  url: string;
  init: RequestInit | undefined;
}

type Responder = (call: Call, index: number) => Response | Promise<Response>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function tokenBody(accessToken = 'token-1', expiresIn = DAY_SECONDS): unknown {
  return { access_token: accessToken, token_type: 'Bearer', expires_in: expiresIn };
}

function serving(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    serving_id: '1',
    metric_serving_amount: '100.000',
    metric_serving_unit: 'g',
    calories: '52',
    carbohydrate: '13.81',
    protein: '0.26',
    fat: '0.17',
    fiber: '2.4',
    ...overrides,
  };
}

function food(servings: unknown[], name = 'Apple'): Record<string, unknown> {
  return { food_id: '1', food_name: name, food_type: 'Generic', servings: { serving: servings } };
}

function searchBody(foods: unknown[]): unknown {
  return {
    foods_search: {
      max_results: '5',
      total_results: String(foods.length),
      page_number: '0',
      results: { food: foods },
    },
  };
}

function isTokenCall(call: Call): boolean {
  return call.url.startsWith('https://oauth.fatsecret.com/connect/token');
}

/** A fetch stub: token requests answer `token`, every API request is answered by `api`. */
function stubFetch(
  api: Responder,
  token: Responder = () => jsonResponse(tokenBody()),
): { fetch: FetchSeam; calls: Call[]; tokenCalls: Call[]; apiCalls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchSeam = async (url, init) => {
    const call = { url, init };
    calls.push(call);
    return isTokenCall(call) ? token(call, calls.length - 1) : api(call, calls.length - 1);
  };
  return {
    fetch,
    calls,
    get tokenCalls() {
      return calls.filter(isTokenCall);
    },
    get apiCalls() {
      return calls.filter((call) => !isTokenCall(call));
    },
  };
}

function header(call: Call, name: string): string | null {
  return new Headers(call.init?.headers).get(name);
}

function grounded(result: GroundingResult): GroundedFood {
  expect(result).toHaveProperty('per100g'); // a typed miss prints the miss, never "expected true"
  if (!('per100g' in result)) throw new Error('unreachable: the assertion above already failed');
  return result;
}

let warnings: string[];
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  warnings = [];
  warnSpy = jest.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  warnSpy.mockRestore();
});

describe('fatsecret tier', () => {
  it('fatsecret: without credentials every call is a typed miss and makes no request', async () => {
    const stub = stubFetch(() => jsonResponse(searchBody([])));
    for (const env of [{}, { FATSECRET_CLIENT_ID: CLIENT_ID }, { FATSECRET_CLIENT_SECRET: CLIENT_SECRET }]) {
      const tier = createFatSecretTier({ env, fetch: stub.fetch });
      expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
      expect(await tier.resolveBarcode('037600309806')).toEqual({ kind: 'not_found' });
    }
    expect(stub.calls.length).toBe(0);
    expect(warnings).toEqual([]);
  });

  it('fatsecret: the default tier without credentials makes no request through the fetch seam', async () => {
    const saved = { id: process.env.FATSECRET_CLIENT_ID, secret: process.env.FATSECRET_CLIENT_SECRET };
    delete process.env.FATSECRET_CLIENT_ID;
    delete process.env.FATSECRET_CLIENT_SECRET;
    const original = fatsecretFetch.impl;
    let requests = 0;
    fatsecretFetch.impl = () => {
      requests++;
      return Promise.resolve(jsonResponse({}));
    };
    try {
      expect(await defaultResolveSearch('apple')).toEqual({ kind: 'not_found' });
      expect(await defaultResolveBarcode('3017620422003')).toEqual({ kind: 'not_found' });
      expect(requests).toBe(0);
    } finally {
      fatsecretFetch.impl = original;
      if (saved.id !== undefined) process.env.FATSECRET_CLIENT_ID = saved.id;
      if (saved.secret !== undefined) process.env.FATSECRET_CLIENT_SECRET = saved.secret;
    }
  });

  it('fatsecret: two concurrent searches share one token request', async () => {
    let releaseToken: (response: Response) => void = () => undefined;
    const stub = stubFetch(
      () => jsonResponse(searchBody([food([serving()])])),
      () => new Promise<Response>((resolve) => (releaseToken = resolve)),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    const first = tier.resolveSearch('apple');
    const second = tier.resolveSearch('banana');
    await new Promise((resolve) => setImmediate(resolve)); // both callers are waiting on the token
    expect(stub.tokenCalls.length).toBe(1);
    releaseToken(jsonResponse(tokenBody()));
    grounded(await first);
    grounded(await second);
    expect(stub.tokenCalls.length).toBe(1);
    expect(stub.apiCalls.length).toBe(2);
  });

  it('fatsecret: the token is reused inside its lifetime and requested again after it', async () => {
    let now = 1_000_000;
    let issued = 0;
    const stub = stubFetch(
      () => jsonResponse(searchBody([food([serving()])])),
      () => jsonResponse(tokenBody(`token-${++issued}`)),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch, now: () => now });
    grounded(await tier.resolveSearch('apple'));
    now += (DAY_SECONDS - 120) * 1000; // 120 s before expiry: still outside the 60 s refresh margin
    grounded(await tier.resolveSearch('apple'));
    expect(stub.tokenCalls.length).toBe(1);
    expect(header(stub.apiCalls[1] as Call, 'authorization')).toBe('Bearer token-1');
    now += 90 * 1000; // 30 s before expiry: inside the margin
    grounded(await tier.resolveSearch('apple'));
    expect(stub.tokenCalls.length).toBe(2);
    expect(header(stub.apiCalls[2] as Call, 'authorization')).toBe('Bearer token-2');
  });

  it('fatsecret: the token request carries the Basic header, the form body and the scope', async () => {
    const stub = stubFetch(() => jsonResponse(searchBody([food([serving()])])));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    await tier.resolveSearch('apple');
    const [call] = stub.tokenCalls as [Call];
    expect(call.url).toBe('https://oauth.fatsecret.com/connect/token');
    expect(call.init?.method).toBe('POST');
    expect(header(call, 'authorization')).toBe(
      `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`,
    );
    expect(header(call, 'content-type')).toBe('application/x-www-form-urlencoded');
    expect(call.init?.body).toBe('grant_type=client_credentials&scope=basic');
  });

  it('fatsecret: the search request carries the bearer, the path and the query', async () => {
    const stub = stubFetch(() => jsonResponse(searchBody([food([serving()])])), () =>
      jsonResponse(tokenBody('bearer-abc')),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    await tier.resolveSearch('  Fried   Rice & Egg ');
    const [call] = stub.apiCalls as [Call];
    const url = new URL(call.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://platform.fatsecret.com/rest/foods/search/v1');
    expect(url.searchParams.get('search_expression')).toBe('Fried   Rice & Egg');
    expect(url.searchParams.get('max_results')).toBe('5');
    expect(url.searchParams.get('format')).toBe('json');
    expect(call.url).toContain('Rice+%26+Egg'); // the label is URL-encoded
    expect(call.init?.method ?? 'GET').toBe('GET');
    expect(header(call, 'authorization')).toBe('Bearer bearer-abc');
    expect(call.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('fatsecret: a 100 g serving maps one to one', async () => {
    const stub = stubFetch(() => jsonResponse(searchBody([food([serving()])])));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    const result = grounded(await tier.resolveSearch('apple'));
    expect(result.source).toBe('fatsecret');
    expect(result.per100g).toEqual({ kcal: 52, proteinG: 0.26, carbsG: 13.81, fatG: 0.17, fiberG: 2.4 });
  });

  it('fatsecret: a 150 g serving is normalised to 100 g', async () => {
    const stub = stubFetch(() =>
      jsonResponse(
        searchBody([
          food([serving({ metric_serving_amount: '150.000', calories: '78', carbohydrate: '30', protein: '3', fat: '1.5', fiber: '3' })]),
        ]),
      ),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    const result = grounded(await tier.resolveSearch('rice'));
    expect(result.per100g).toEqual({ kcal: 52, proteinG: 2, carbsG: 20, fatG: 1, fiberG: 2 });
  });

  it('fatsecret: a food without fiber grounds with fiber 0', async () => {
    const stub = stubFetch(() => jsonResponse(searchBody([food([serving({ fiber: undefined })])])));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(grounded(await tier.resolveSearch('apple')).per100g.fiberG).toBe(0);
  });

  it('fatsecret: the v1 answer with only food_description grounds from its Per 100g line', async () => {
    const stub = stubFetch(() =>
      jsonResponse({
        foods: {
          food: [
            { food_name: 'Apple', food_description: 'Per 1 serving - Calories: 95kcal | Fat: 0.31g | Carbs: 25.1g | Protein: 0.47g' },
            { food_name: 'Apple, raw', food_description: 'Per 100g - Calories: 52kcal | Fat: 0.17g | Carbs: 13.81g | Protein: 0.26g' },
          ],
        },
      }),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    const result = grounded(await tier.resolveSearch('apple'));
    expect(result.per100g).toEqual({ kcal: 52, proteinG: 0.26, carbsG: 13.81, fatG: 0.17, fiberG: 0 });
  });

  it('fatsecret: a food_description without a Per 100g line is skipped', async () => {
    const stub = stubFetch(() =>
      jsonResponse({
        foods: { food: { food_name: 'Apple', food_description: 'Per 1 serving - Calories: 95kcal | Fat: 0.31g | Carbs: 25.1g | Protein: 0.47g' } },
      }),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
  });

  it('fatsecret: a one-result answer collapsed to bare objects still grounds', async () => {
    const stub = stubFetch(() =>
      jsonResponse({
        foods_search: { total_results: '1', results: { food: { food_name: 'Apple', servings: { serving: serving() } } } },
      }),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(grounded(await tier.resolveSearch('apple')).per100g.kcal).toBe(52);
  });

  it('fatsecret: a food with a non-numeric calories falls through to the next food', async () => {
    const stub = stubFetch(() =>
      jsonResponse(
        searchBody([
          food([serving({ calories: 'n/a' })], 'Broken'),
          food([serving({ calories: '95' })], 'Fine'),
        ]),
      ),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(grounded(await tier.resolveSearch('apple')).per100g.kcal).toBe(95);
  });

  it('fatsecret: a serving without a usable figure falls through to the next serving of the food', async () => {
    const stub = stubFetch(() =>
      jsonResponse(searchBody([food([serving({ protein: '' }), serving({ calories: '60' })])])),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(grounded(await tier.resolveSearch('apple')).per100g.kcal).toBe(60);
  });

  it('fatsecret: an ml-only or oz-only food is skipped', async () => {
    const stub = stubFetch(() =>
      jsonResponse(
        searchBody([
          food([serving({ metric_serving_unit: 'ml', metric_serving_amount: '240.000' })], 'Milk'),
          food([serving({ metric_serving_unit: 'oz', metric_serving_amount: '3.000' })], 'Cheese'),
          food([serving({ calories: '41' })], 'Carrot'),
        ]),
      ),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(grounded(await tier.resolveSearch('x')).per100g.kcal).toBe(41);

    const onlyMl = stubFetch(() =>
      jsonResponse(searchBody([food([serving({ metric_serving_unit: 'ml' })])])),
    );
    const mlTier = createFatSecretTier({ env: BASIC_KEY, fetch: onlyMl.fetch });
    expect(await mlTier.resolveSearch('milk')).toEqual({ kind: 'not_found' });
  });

  it('fatsecret: a zero-amount serving is skipped, never divided by', async () => {
    const stub = stubFetch(() =>
      jsonResponse(searchBody([food([serving({ metric_serving_amount: '0.000' })])])),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
  });

  it('fatsecret: zero results and a body without foods are misses', async () => {
    const zero = stubFetch(() =>
      jsonResponse({ foods_search: { max_results: '5', total_results: '0', page_number: '0' } }),
    );
    expect(await createFatSecretTier({ env: BASIC_KEY, fetch: zero.fetch }).resolveSearch('zzz')).toEqual({
      kind: 'not_found',
    });
    const empty = stubFetch(() => jsonResponse({}));
    expect(await createFatSecretTier({ env: BASIC_KEY, fetch: empty.fetch }).resolveSearch('zzz')).toEqual({
      kind: 'not_found',
    });
    expect(warnings).toEqual([]); // an honest "nothing found" is not a failure
  });

  it('fatsecret: a non-JSON body is a miss with one warn line', async () => {
    const stub = stubFetch(() => new Response('<html>gateway</html>', { status: 200 }));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(warnings.length).toBe(1);
  });

  it('fatsecret: a timeout is a miss with one warn line', async () => {
    const stub = stubFetch(() =>
      Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(warnings.length).toBe(1);
  });

  it('fatsecret: a 500 is a miss with one warn line that names the status', async () => {
    const stub = stubFetch(() => new Response('upstream exploded', { status: 500 }));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('500');
    expect(warnings[0]).not.toContain('exploded'); // never the response body
  });

  it.each([5, 11, 14, 21, 24])('fatsecret: error code %i (HTTP 200) is a miss with one warn line', async (code) => {
    const stub = stubFetch(() => jsonResponse({ error: { code, message: IP_MESSAGE } }));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(stub.apiCalls.length).toBe(1);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain(String(code));
    expect(warnings.join('\n')).not.toContain('203.0.113.7'); // the message of error 21 carries the IP
    expect(warnings.join('\n')).not.toContain('Invalid IP');
    expect(stub.tokenCalls.length).toBe(1); // only error 13 asks for a second token
  });

  it('fatsecret: an error body on a non-200 answer is read as that error code, not as a status', async () => {
    const stub = stubFetch(() => jsonResponse({ error: { code: 21, message: IP_MESSAGE } }, 403));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('error code 21');
    expect(warnings.join('\n')).not.toContain('203.0.113.7');
  });

  it('fatsecret: error 21 from the token endpoint is a miss, makes no API call and hides the IP', async () => {
    const stub = stubFetch(
      () => jsonResponse(searchBody([food([serving()])])),
      () => jsonResponse({ error: { code: 21, message: IP_MESSAGE } }),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(stub.apiCalls.length).toBe(0);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('error code 21');
    expect(warnings.join('\n')).not.toContain('203.0.113.7');
  });

  it('fatsecret: a token answer with HTTP 200 and an error object is a miss, not a token', async () => {
    const stub = stubFetch(
      () => jsonResponse(searchBody([food([serving()])])),
      () => jsonResponse({ access_token: 'looks-valid', expires_in: DAY_SECONDS, error: { code: 5 } }),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(stub.apiCalls.length).toBe(0);
    expect(warnings.length).toBe(1);
  });

  it('fatsecret: a search that fails never throws, whatever the failure', async () => {
    const failures: Responder[] = [
      () => Promise.reject(new Error('socket hang up')),
      () => new Response('', { status: 502 }),
      () => new Response('not json', { status: 200 }),
      () => jsonResponse({ error: { code: 21 } }),
      () => jsonResponse({ error: { code: 'x' } }),
    ];
    for (const failure of failures) {
      const stub = stubFetch(failure);
      const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
      await expect(tier.resolveSearch('apple')).resolves.toEqual({ kind: 'not_found' });
    }
  });

  it('fatsecret: error 13 drops the token and retries once with a fresh one', async () => {
    let issued = 0;
    const stub = stubFetch(
      (call) =>
        header(call, 'authorization') === 'Bearer token-1'
          ? jsonResponse({ error: { code: 13, message: 'Invalid token' } })
          : jsonResponse(searchBody([food([serving()])])),
      () => jsonResponse(tokenBody(`token-${++issued}`)),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(grounded(await tier.resolveSearch('apple')).per100g.kcal).toBe(52);
    expect(stub.tokenCalls.length).toBe(2);
    expect(stub.apiCalls.length).toBe(2);
    expect(header(stub.apiCalls[1] as Call, 'authorization')).toBe('Bearer token-2');
    expect(warnings).toEqual([]);
  });

  it('fatsecret: a second error 13 after the retry is a miss with one warn line', async () => {
    const stub = stubFetch(() => jsonResponse({ error: { code: 13, message: 'Invalid token' } }));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(stub.apiCalls.length).toBe(2); // one retry, never a loop
    expect(warnings.length).toBe(1);
  });

  it('fatsecret: a token endpoint 401 is a miss and the warn line holds neither the id nor the secret', async () => {
    const stub = stubFetch(
      () => jsonResponse(searchBody([food([serving()])])),
      () => jsonResponse({ error: 'invalid_client', detail: `${CLIENT_ID}:${CLIENT_SECRET}` }, 401),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(stub.apiCalls.length).toBe(0); // no API call without a token
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('401');
    const basic = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
    for (const secretValue of [CLIENT_ID, CLIENT_SECRET, basic, 'invalid_client']) {
      expect(warnings.join('\n')).not.toContain(secretValue);
    }
  });

  it('fatsecret: a token answer without a usable token is a miss with one warn line', async () => {
    const stub = stubFetch(
      () => jsonResponse(searchBody([])),
      () => jsonResponse({ token_type: 'Bearer' }),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    expect(warnings.length).toBe(1);
  });

  it('fatsecret: a failed token request is not cached, the next call asks again', async () => {
    let attempt = 0;
    const stub = stubFetch(
      () => jsonResponse(searchBody([food([serving()])])),
      () => (++attempt === 1 ? new Response('no', { status: 503 }) : jsonResponse(tokenBody())),
    );
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    expect(await tier.resolveSearch('apple')).toEqual({ kind: 'not_found' });
    grounded(await tier.resolveSearch('apple'));
    expect(stub.tokenCalls.length).toBe(2);
  });

  it('fatsecret: the cache key of a search equals the one FDC builds for the same label', async () => {
    const stub = stubFetch(() => jsonResponse(searchBody([food([serving()])])));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    const label = '  Chicken   Rice ';
    const fromFatSecret = grounded(await tier.resolveSearch(label));

    const originalFdc = fdcFetch.impl;
    fdcFetch.impl = () =>
      Promise.resolve(
        jsonResponse({
          foods: [{ foodNutrients: [{ nutrientId: 1008, unitName: 'KCAL', value: 100 }] }],
        }),
      );
    try {
      const fromFdc = grounded(await fdcResolveSearch(label));
      expect(fromFatSecret.cacheKey).toBe(fromFdc.cacheKey);
      expect(fromFatSecret.cacheKey).toBe(searchCacheKey(label));
    } finally {
      fdcFetch.impl = originalFdc;
    }
  });
});

describe('fatsecret tier: barcode', () => {
  it('fatsecret: a barcode is a typed miss with zero requests, even with credentials', async () => {
    // Premier Exclusive endpoint (scopes premier + barcode): the Basic edition cannot call it.
    const stub = stubFetch(() => jsonResponse({ food: food([serving()]) }));
    const tier = createFatSecretTier({ env: BASIC_KEY, fetch: stub.fetch });
    for (const barcode of ['037600309806', '0037600309806', '3017620422003', '12345', 'not-digits']) {
      expect(await tier.resolveBarcode(barcode)).toEqual({ kind: 'not_found' });
    }
    expect(stub.calls.length).toBe(0); // not even a token request
    expect(warnings).toEqual([]);
  });
});
