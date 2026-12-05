import { UpstreamError, VlmOutputSchema } from '@coachcal/api-contract';

import { GEMINI_VLM_SCHEMA, GeminiProvider, geminiFetch } from './gemini';

/**
 * Request-shape and error-mapping tests run without GEMINI_API_KEY (they stub geminiFetch:
 * no live network call). The final test is the only one that touches the real API, and
 * skips cleanly (never fails closed) when the key is absent, per the plan's acceptance criteria.
 */

function candidateResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

describe('gemini-provider', () => {
  it('gemini: the request responseSchema carries no kcal-shaped key anywhere', () => {
    // the Gemini responseSchema must never mention kcal (Pattern 5 / T-P42-01)
    expect(JSON.stringify(GEMINI_VLM_SCHEMA).toLowerCase().includes('kcal')).toBe(false);
  });

  it('gemini: tier1/tier2 use the free-tier default, an escalation override, and ignore empty env', async () => {
    const original = geminiFetch.impl;
    const saved = { m: process.env.GEMINI_MODEL, e: process.env.GEMINI_ESCALATION_MODEL };
    const urls: string[] = [];
    geminiFetch.impl = (url) => {
      urls.push(url);
      return Promise.resolve(candidateResponse({ isFood: true, items: [], scanConfidence: 0.9 }));
    };
    const photo = { kind: 'photo' as const, imageBase64: 'aGVsbG8=' };
    try {
      // docker-compose passes unset variables as empty strings: they must not become the model.
      process.env.GEMINI_MODEL = '';
      process.env.GEMINI_ESCALATION_MODEL = '';
      await new GeminiProvider().analyze(photo, 'tier1');
      await new GeminiProvider().analyze(photo, 'tier2');
      process.env.GEMINI_ESCALATION_MODEL = 'gemini-override-model';
      await new GeminiProvider().analyze(photo, 'tier2');
    } finally {
      geminiFetch.impl = original;
      for (const [k, v] of [['GEMINI_MODEL', saved.m], ['GEMINI_ESCALATION_MODEL', saved.e]] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    expect(urls[0]).toContain('/models/gemini-3.6-flash:generateContent');
    expect(urls[1]).toContain('/models/gemini-3.6-flash:generateContent');
    expect(urls[2]).toContain('/models/gemini-override-model:generateContent');
  });

  it('gemini: the API key travels in the x-goog-api-key header, never the URL', async () => {
    const original = geminiFetch.impl;
    const saved = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    let seen: { url: string; init?: RequestInit } | null = null;
    geminiFetch.impl = (url, init) => {
      seen = { url, init };
      return Promise.resolve(candidateResponse({ isFood: true, items: [], scanConfidence: 0.9 }));
    };
    try {
      await new GeminiProvider().analyze({ kind: 'photo', imageBase64: 'aGVsbG8=' }, 'tier1');
    } finally {
      geminiFetch.impl = original;
      if (saved === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = saved;
    }
    expect(seen!.url).not.toContain('test-gemini-key');
    expect((seen!.init!.headers as Record<string, string>)['x-goog-api-key']).toBe('test-gemini-key');
  });

  it('gemini: analyze() returns the raw parsed JSON unvalidated — the caller gates it', async () => {
    const original = geminiFetch.impl;
    // Deliberately kcal-shaped and otherwise malformed: proves GeminiProvider does not validate
    // or mutate its own output (that would fail Pitfall 7's "GeminiProvider validates output
    // itself" regression check).
    const malformed = {
      isFood: true,
      items: [{ label: 'burger', grams: 200, gramsBasis: 'estimated', confidence: 0.9, kcal: 500 }],
      scanConfidence: 0.9,
    };
    geminiFetch.impl = () => Promise.resolve(candidateResponse(malformed));
    try {
      const result = await new GeminiProvider().analyze(
        { kind: 'photo', imageBase64: 'aGVsbG8=' },
        'tier1',
      );
      expect(result).toEqual(malformed); // the provider must pass the JSON through unchanged
      // the caller-side schema, not the provider, is what rejects the kcal key
      expect(() => VlmOutputSchema.parse(result)).toThrow();
    } finally {
      geminiFetch.impl = original;
    }
  });

  it('gemini: a non-OK response throws UpstreamError, never silently returns', async () => {
    const original = geminiFetch.impl;
    geminiFetch.impl = () => Promise.resolve(new Response('rate limited', { status: 429 }));
    try {
      await expect(
        new GeminiProvider().analyze({ kind: 'photo', imageBase64: 'aGVsbG8=' }, 'tier1'),
      ).rejects.toBeInstanceOf(UpstreamError);
    } finally {
      geminiFetch.impl = original;
    }
  });

  it('gemini: a network failure throws UpstreamError (502 upstream, not 500 internal)', async () => {
    const original = geminiFetch.impl;
    geminiFetch.impl = () => Promise.reject(new Error('network down'));
    try {
      await expect(
        new GeminiProvider().analyze({ kind: 'photo', imageBase64: 'aGVsbG8=' }, 'tier1'),
      ).rejects.toBeInstanceOf(UpstreamError);
    } finally {
      geminiFetch.impl = original;
    }
  });

  it('gemini: live call against the real API returns schema-valid output (skips without a key)', async () => {
    if (!process.env.GEMINI_API_KEY) {
      console.warn('SKIP: GEMINI_API_KEY not set — live gemini call test skipped, not failed');
      return;
    }
    // A text scan: the bytes of a placeholder "image" are not a JPEG and the
    // real API rejects them with 400 (seen 2026-12-05 with the first real key).
    const output = await new GeminiProvider().analyze(
      { kind: 'text', textDescription: 'a bowl of white rice and two fried eggs' },
      'tier1',
    );
    VlmOutputSchema.parse(output);
  }, 30_000);
});
