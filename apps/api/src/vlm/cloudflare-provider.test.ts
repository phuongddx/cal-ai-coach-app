import { UpstreamError, VlmOutputSchema } from '@coachcal/api-contract';

import { FixtureProvider } from './fixture';
import { CloudflareProvider, CLOUDFLARE_VLM_JSON_SCHEMA, cloudflareFetch, extractJsonText } from './cloudflare';
import { getVlmProvider } from './provider';

/**
 * Request-shape and error-mapping tests run without Cloudflare credentials (they stub cloudflareFetch:
 * no live network call). The final test is the only one that touches the real API, and skips cleanly
 * when the credentials are absent.
 */

interface Sent {
  url: string;
  body: Record<string, unknown>;
  authorization: string | null;
}

function workersAiResponse(
  content: string | null,
  usage = { neurons: 1.5, prompt_tokens: 10, completion_tokens: 5 },
): Response {
  const result =
    content === null
      ? { response: null }
      : { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }], usage };
  return new Response(JSON.stringify({ result, success: true, errors: [], messages: [] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function stubReplies(replies: Array<() => Response>): Sent[] {
  const sent: Sent[] = [];
  cloudflareFetch.impl = (url, init) => {
    const headers = new Headers(init?.headers);
    sent.push({ url, body: JSON.parse(String(init?.body)), authorization: headers.get('authorization') });
    const next = replies.shift();
    if (!next) return Promise.reject(new Error('no stubbed reply left'));
    return Promise.resolve(next());
  };
  return sent;
}

const ENV_KEYS = [
  'VLM_PROVIDER',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_VLM_MODEL',
  'CLOUDFLARE_VLM_ESCALATION_MODEL',
  'CLOUDFLARE_VLM_JSON_MODE',
  'CLOUDFLARE_VLM_RETRY_INVALID',
] as const;

// The live test reads the credentials from this copy: beforeEach clears the
// environment so a stubbed test can never reach the real API by accident.
const liveCredentials = {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
  token: process.env.CLOUDFLARE_API_TOKEN,
};
const originalEnv = new Map<string, string | undefined>();

beforeEach(() => {
  for (const key of ENV_KEYS) {
    originalEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(() => {
  for (const [key, value] of originalEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  cloudflareFetch.impl = (url, init) => fetch(url, init);
});

const PHOTO = { kind: 'photo', imageBase64: 'aGVsbG8=' } as const;
// A valid 16x16 grey JPEG: the model needs a decodable image, its content does not matter.
const GRAY_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAxAP/bAEMACAoKCwoLDQ0NDQ0NEA8QEBAQEBAQEBAQEBISEhUVFRISEhAQEhIUFBUVFxcXFRUVFRcXGRkZHh4cHCMjJCsrM//EAEoAAQAAAAAAAAAAAAAAAAAAAAABAQAAAAAAAAAAAAAAAAAAAAAQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAQABADASIAAhEAAxEA/9oADAMBAAIRAxEAPwAAD//Z';
const VALID = { isFood: true, items: [], scanConfidence: 0.9 };

describe('cloudflare-provider', () => {
  it('cloudflare: the wire JSON schema is generated from the no-kcal vocabulary', () => {
    const text = JSON.stringify(CLOUDFLARE_VLM_JSON_SCHEMA).toLowerCase();
    expect(text.includes('kcal')).toBe(false); // constrained decoding must never mention kcal (Pattern 5 / T-P42-01)
    expect(text.includes('$schema')).toBe(false); // validator annotations are not sent to the model
    expect(text.includes('"default"')).toBe(false);
    const properties = (CLOUDFLARE_VLM_JSON_SCHEMA as { properties: Record<string, unknown> }).properties;
    expect(Object.keys(properties).sort()).toEqual(Object.keys(VlmOutputSchema.shape).sort());
  });

  it('cloudflare: tier1 and tier2 select distinct models in the request URL', async () => {
    const sent = stubReplies([
      () => workersAiResponse(JSON.stringify(VALID)),
      () => workersAiResponse(JSON.stringify(VALID)),
    ]);
    await new CloudflareProvider().analyze(PHOTO, 'tier1');
    await new CloudflareProvider().analyze(PHOTO, 'tier2');
    expect(sent[0]!.url.endsWith('/ai/run/@cf/google/gemma-4-26b-a4b-it')).toBe(true); // compiled-in default
    expect(sent[1]!.url.endsWith('/ai/run/@cf/meta/llama-4-scout-17b-16e-instruct')).toBe(true); // escalation model
    expect(sent[0]!.url).not.toBe(sent[1]!.url); // tier1/tier2 must never share a model literal
  });

  it('cloudflare: the request constrains decoding to the schema, disables thinking and sends the photo as a data URL', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'acct';
    process.env.CLOUDFLARE_API_TOKEN = 'tok';
    const sent = stubReplies([() => workersAiResponse(JSON.stringify(VALID))]);
    await new CloudflareProvider().analyze(PHOTO, 'tier1');
    const body = sent[0]!.body;
    const format = body.response_format as { type: string; json_schema: { schema: unknown } };
    expect(format.type).toBe('json_schema'); // schema mode (the default) asks for constrained decoding
    expect(format.json_schema.schema).toEqual(CLOUDFLARE_VLM_JSON_SCHEMA);
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: false }); // thinking multiplies latency and tokens
    const messages = body.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
    expect(messages[0]!.role).toBe('user');
    expect(messages[0]!.content[0]!.type).toBe('text');
    expect(messages[0]!.content[1]!.type).toBe('image_url');
    const imageUrl = (messages[0]!.content[1]!.image_url as { url: string }).url;
    expect(imageUrl.startsWith('data:image/jpeg;base64,aGVsbG8=')).toBe(true); // the photo travels as a data URL
    expect(sent[0]!.url.startsWith('https://api.cloudflare.com/client/v4/accounts/acct/ai/run/')).toBe(true);
    expect(sent[0]!.authorization).toBe('Bearer tok');
  });

  it('cloudflare: prompt mode drops response_format and spells the shape out in the prompt', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'acct';
    process.env.CLOUDFLARE_VLM_JSON_MODE = 'prompt';
    const sent = stubReplies([() => workersAiResponse(JSON.stringify(VALID))]);
    await new CloudflareProvider().analyze(PHOTO, 'tier1');
    expect('response_format' in sent[0]!.body).toBe(false); // prompt mode must not send response_format
    const text = String(
      (sent[0]!.body.messages as Array<{ content: Array<{ text?: string }> }>)[0]!.content[0]!.text,
    );
    expect(text).toContain('isFood');
    expect(text).toContain('scanConfidence');
    expect(text).toContain('no markdown fences');
  });

  it('cloudflare: analyze() returns the raw parsed JSON unvalidated — the caller gates it', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'acct';
    // Deliberately kcal-shaped and otherwise malformed: proves CloudflareProvider does not validate
    // or mutate its own output (Pitfall 7).
    const malformed = {
      isFood: true,
      items: [{ label: 'burger', grams: 200, gramsBasis: 'estimated', confidence: 0.9, kcal: 500 }],
      scanConfidence: 0.9,
    };
    const sent = stubReplies([() => workersAiResponse(JSON.stringify(malformed))]);
    const result = await new CloudflareProvider().analyze(PHOTO, 'tier1');
    expect(result).toEqual(malformed); // the provider must pass the JSON through unchanged
    expect(() => VlmOutputSchema.parse(result)).toThrow(); // the caller-side schema rejects the kcal key
    expect(sent).toHaveLength(1); // no retry is spent unless CLOUDFLARE_VLM_RETRY_INVALID=1
  });

  it('cloudflare: markdown fences and surrounding prose are stripped before parsing', () => {
    const json = '{"isFood":true,"items":[],"scanConfidence":0.8}';
    expect(JSON.parse(extractJsonText('```json\n' + json + '\n```'))).toEqual(JSON.parse(json));
    expect(JSON.parse(extractJsonText('Here is the result:\n``` ' + json + ' ```'))).toEqual(JSON.parse(json));
    expect(JSON.parse(extractJsonText(json))).toEqual(JSON.parse(json));
  });

  it('cloudflare: with retries on, an invalid reply is retried exactly once and the corrected reply wins', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'acct';
    process.env.CLOUDFLARE_VLM_JSON_MODE = 'prompt';
    process.env.CLOUDFLARE_VLM_RETRY_INVALID = '1';
    const sent = stubReplies([
      () => workersAiResponse('```json\n{"foodItems": [], "scanConfidence": 0.9}\n```'),
      () => workersAiResponse(JSON.stringify(VALID)),
      () => workersAiResponse(JSON.stringify(VALID)),
    ]);
    await expect(new CloudflareProvider().analyze(PHOTO, 'tier1')).resolves.toEqual(VALID);
    expect(sent).toHaveLength(2); // one retry, never more
    const messages = sent[1]!.body.messages as Array<{ role: string; content: unknown }>;
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']); // the retry quotes the bad reply back
  });

  it('cloudflare: a non-OK response throws UpstreamError naming the API code, never silently returns', async () => {
    stubReplies([
      () =>
        new Response(
          JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }),
          { status: 403 },
        ),
    ]);
    await expect(new CloudflareProvider().analyze(PHOTO, 'tier1')).rejects.toThrow(
      new UpstreamError('cloudflare workers ai returned a non-OK status (code 10000)'),
    );
    // A gateway page instead of the API envelope is still a typed upstream failure.
    stubReplies([() => new Response('bad gateway', { status: 502 })]);
    await expect(new CloudflareProvider().analyze(PHOTO, 'tier1')).rejects.toThrow(
      new UpstreamError('cloudflare workers ai returned a non-OK status (code unknown)'),
    );
  });

  it('cloudflare: a network failure throws UpstreamError (502 upstream, not 500 internal)', async () => {
    const original = cloudflareFetch.impl;
    cloudflareFetch.impl = () => Promise.reject(new Error('network down'));
    try {
      await expect(new CloudflareProvider().analyze(PHOTO, 'tier1')).rejects.toBeInstanceOf(UpstreamError);
    } finally {
      cloudflareFetch.impl = original;
    }
  });

  it('cloudflare: a non-JSON body and a body without text both throw UpstreamError', async () => {
    stubReplies([() => new Response('<html>gateway</html>', { status: 200 })]);
    await expect(new CloudflareProvider().analyze(PHOTO, 'tier1')).rejects.toThrow('non-JSON body');
    stubReplies([() => workersAiResponse(null)]);
    await expect(new CloudflareProvider().analyze(PHOTO, 'tier1')).rejects.toThrow('no text candidate');
  });

  it('provider: VLM_PROVIDER=cloudflare selects CloudflareProvider and the default stays the fixture', () => {
    process.env.VLM_PROVIDER = 'cloudflare';
    expect(getVlmProvider()).toBeInstanceOf(CloudflareProvider);
    delete process.env.VLM_PROVIDER;
    expect(getVlmProvider()).toBeInstanceOf(FixtureProvider); // the default provider must not change
  });

  it('cloudflare: live call against the real API returns schema-valid output (skips without credentials)', async () => {
    if (!liveCredentials.accountId || !liveCredentials.token) {
      console.warn('SKIP: CLOUDFLARE_ACCOUNT_ID/CLOUDFLARE_API_TOKEN not set — live call skipped, not failed');
      return;
    }
    process.env.CLOUDFLARE_ACCOUNT_ID = liveCredentials.accountId;
    process.env.CLOUDFLARE_API_TOKEN = liveCredentials.token;
    // Schema-validity needs no particular image content; an operator running this for an isFood
    // assertion should point at a real food photo.
    const output = await new CloudflareProvider().analyze({ kind: 'photo', imageBase64: GRAY_JPEG_BASE64 }, 'tier1');
    VlmOutputSchema.parse(output);
  });
});
