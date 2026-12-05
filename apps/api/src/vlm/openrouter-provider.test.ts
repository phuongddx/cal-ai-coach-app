import { UpstreamError, VlmOutputSchema } from '@coachcal/api-contract';

import { FallbackProvider } from './fallback';
import { GeminiProvider, geminiFetch } from './gemini';
import {
  OPENROUTER_URL,
  OPENROUTER_VLM_JSON_SCHEMA,
  OpenRouterProvider,
  openRouterFetch,
} from './openrouter';
import { getVlmProvider, type VlmInput, type VlmProvider } from './provider';

/**
 * Stubbed through openRouterFetch / geminiFetch: no live network call. The last
 * test is the only live one and skips (never fails) without OPENROUTER_API_KEY.
 */

const PHOTO: VlmInput = { kind: 'photo', imageBase64: 'aGVsbG8=' };
const VALID = {
  isFood: true,
  items: [{ label: 'rice', grams: 150, gramsBasis: 'estimated', confidence: 0.8 }],
  scanConfidence: 0.85,
};

function completion(content: unknown, status = 200): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>): Promise<void> {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return fn().finally(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

describe('openrouter-provider', () => {
  let original: typeof openRouterFetch.impl;
  beforeEach(() => {
    original = openRouterFetch.impl;
  });
  afterEach(() => {
    openRouterFetch.impl = original;
  });

  it('openrouter: the wire JSON schema carries no kcal-shaped key anywhere', () => {
    expect(JSON.stringify(OPENROUTER_VLM_JSON_SCHEMA).toLowerCase().includes('kcal')).toBe(false);
  });

  it('openrouter: request is a chat completion with the image, json_schema and reasoning off', async () => {
    let seen: { url: string; init?: RequestInit } | null = null;
    openRouterFetch.impl = (url, init) => {
      seen = { url, init };
      return Promise.resolve(completion(JSON.stringify(VALID)));
    };
    await withEnv({ OPENROUTER_API_KEY: 'test-key', OPENROUTER_MODEL: undefined, OPENROUTER_DATA_COLLECTION: undefined }, async () => {
      const out = await new OpenRouterProvider().analyze(PHOTO, 'tier1');
      expect(out).toEqual(VALID);
    });
    expect(seen!.url).toBe(OPENROUTER_URL);
    const headers = seen!.init!.headers as Record<string, string>;
    expect(headers['authorization']).toBe('Bearer test-key');
    expect(seen!.url).not.toContain('test-key'); // the key never travels in the URL
    const body = JSON.parse(String(seen!.init!.body));
    expect(body.model).toBe('nvidia/nemotron-3.5-super-vl:free');
    expect(body.response_format.type).toBe('json_schema');
    expect(body.reasoning).toEqual({ enabled: false, exclude: true });
    expect(body.messages[0].content[1].image_url.url).toBe('data:image/jpeg;base64,aGVsbG8=');
    expect(body.provider).toBeUndefined();
  });

  it('openrouter: OPENROUTER_DATA_COLLECTION=deny adds the provider filter', async () => {
    let body: Record<string, unknown> = {};
    openRouterFetch.impl = (_url, init) => {
      body = JSON.parse(String(init!.body));
      return Promise.resolve(completion(JSON.stringify(VALID)));
    };
    await withEnv({ OPENROUTER_DATA_COLLECTION: 'deny' }, async () => {
      await new OpenRouterProvider().analyze(PHOTO, 'tier1');
    });
    expect(body.provider).toEqual({ data_collection: 'deny' });
  });

  it('openrouter: fenced JSON is unwrapped and returned unvalidated (caller gates kcal)', async () => {
    const malformed = { ...VALID, items: [{ ...VALID.items[0], kcal: 300 }] };
    openRouterFetch.impl = () =>
      Promise.resolve(completion('```json\n' + JSON.stringify(malformed) + '\n```'));
    const out = await new OpenRouterProvider().analyze(PHOTO, 'tier1');
    expect(out).toEqual(malformed);
    expect(() => VlmOutputSchema.parse(out)).toThrow();
  });

  it.each([
    ['429 status', () => Promise.resolve(new Response('rate limited', { status: 429 }))],
    ['network failure', () => Promise.reject(new Error('network down'))],
    ['200 with an error object', () =>
      Promise.resolve(new Response(JSON.stringify({ error: { code: 502 } }), { status: 200 }))],
    ['non-JSON content', () => Promise.resolve(completion('no json here'))],
    ['missing content', () => Promise.resolve(completion(null))],
  ])('openrouter: %s throws UpstreamError (502), never 500', async (_name, impl) => {
    openRouterFetch.impl = impl as typeof openRouterFetch.impl;
    await expect(new OpenRouterProvider().analyze(PHOTO, 'tier1')).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });

  it('openrouter: live call returns schema-valid output (skips without a key)', async () => {
    if (!process.env['OPENROUTER_LIVE'] || !process.env['OPENROUTER_API_KEY']) {
      console.warn('SKIP: OPENROUTER_LIVE/OPENROUTER_API_KEY not set — live openrouter test skipped');
      return;
    }
    const output = await new OpenRouterProvider().analyze(
      { kind: 'text', textDescription: 'a bowl of white rice and two fried eggs' },
      'tier1',
    );
    VlmOutputSchema.parse(output);
  }, 30_000);
});

describe('vlm fallback', () => {
  function stub(result: () => Promise<unknown>): VlmProvider & { calls: number } {
    const p = {
      calls: 0,
      analyze: () => {
        p.calls++;
        return result();
      },
    };
    return p as VlmProvider & { calls: number };
  }

  it('fallback: primary success never calls the secondary', async () => {
    const primary = stub(() => Promise.resolve(VALID));
    const secondary = stub(() => Promise.resolve({}));
    expect(await new FallbackProvider(primary, secondary).analyze(PHOTO, 'tier1')).toEqual(VALID);
    expect(secondary.calls).toBe(0);
  });

  it('fallback: a primary UpstreamError is answered by the secondary for the same tier', async () => {
    const tiers: string[] = [];
    const primary = stub(() => Promise.reject(new UpstreamError('quota')));
    const secondary: VlmProvider = {
      analyze: (_input, tier) => {
        tiers.push(tier);
        return Promise.resolve(VALID);
      },
    };
    const out = await new FallbackProvider(primary, secondary).analyze(PHOTO, 'tier2');
    expect(out).toEqual(VALID);
    expect(tiers).toEqual(['tier2']);
  });

  it('fallback: schema-invalid primary output passes through (stays the caller 422)', async () => {
    const bad = { isFood: true, kcal: 400 };
    const secondary = stub(() => Promise.resolve(VALID));
    const out = await new FallbackProvider(stub(() => Promise.resolve(bad)), secondary)
      .analyze(PHOTO, 'tier1');
    expect(out).toEqual(bad);
    expect(secondary.calls).toBe(0);
  });

  it('fallback: a non-upstream error (a bug) is rethrown, not masked', async () => {
    const secondary = stub(() => Promise.resolve(VALID));
    await expect(
      new FallbackProvider(stub(() => Promise.reject(new TypeError('bug'))), secondary)
        .analyze(PHOTO, 'tier1'),
    ).rejects.toBeInstanceOf(TypeError);
    expect(secondary.calls).toBe(0);
  });

  it('fallback: both failing surfaces the secondary UpstreamError', async () => {
    await expect(
      new FallbackProvider(
        stub(() => Promise.reject(new UpstreamError('a'))),
        stub(() => Promise.reject(new UpstreamError('b'))),
      ).analyze(PHOTO, 'tier1'),
    ).rejects.toThrow('b');
  });

  it('selection: gemini + openrouter fallback reaches nemotron when gemini answers 429', async () => {
    const g = geminiFetch.impl;
    const o = openRouterFetch.impl;
    const hits: string[] = [];
    geminiFetch.impl = (url) => {
      hits.push(url);
      return Promise.resolve(new Response('quota', { status: 429 }));
    };
    openRouterFetch.impl = (url) => {
      hits.push(url);
      return Promise.resolve(completion(JSON.stringify(VALID)));
    };
    try {
      await withEnv({ VLM_PROVIDER: 'gemini', VLM_FALLBACK_PROVIDER: 'openrouter' }, async () => {
        const provider = getVlmProvider();
        expect(provider).toBeInstanceOf(FallbackProvider);
        expect(await provider.analyze(PHOTO, 'tier1')).toEqual(VALID);
      });
    } finally {
      geminiFetch.impl = g;
      openRouterFetch.impl = o;
    }
    expect(hits[0]).toContain('generativelanguage.googleapis.com');
    expect(hits[1]).toBe(OPENROUTER_URL);
  });

  it('selection: no fallback env keeps the bare provider; fixture stays the default', async () => {
    await withEnv({ VLM_PROVIDER: 'gemini', VLM_FALLBACK_PROVIDER: undefined }, async () => {
      expect(getVlmProvider()).toBeInstanceOf(GeminiProvider);
    });
    await withEnv({ VLM_PROVIDER: 'openrouter', VLM_FALLBACK_PROVIDER: 'openrouter' }, async () => {
      expect(getVlmProvider()).toBeInstanceOf(OpenRouterProvider);
    });
    await withEnv({ VLM_PROVIDER: undefined, VLM_FALLBACK_PROVIDER: 'openrouter' }, async () => {
      expect(getVlmProvider()).not.toBeInstanceOf(FallbackProvider);
    });
  });
});
