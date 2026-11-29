import { assert, assertEquals, assertRejects, assertThrows } from 'jsr:@std/assert';
import { UpstreamError } from '../_shared/contracts/food.ts';
import { VlmOutputSchema } from '../_shared/contracts/vlm.ts';
import { CLOUDFLARE_VLM_JSON_SCHEMA, CloudflareProvider, cloudflareFetch, extractJsonText } from '../_shared/vlm/cloudflare.ts';
import { FixtureProvider } from '../_shared/vlm/fixture.ts';
import { getVlmProvider } from '../_shared/vlm/provider.ts';

/**
 * Request-shape and error-mapping tests run without Cloudflare credentials
 * (they stub cloudflareFetch — no live network call). The final test is the
 * only one that touches the real API, and skips cleanly when the credentials
 * are absent.
 */

interface Sent {
  url: string;
  body: Record<string, unknown>;
  authorization: string | null;
}

function workersAiResponse(content: string | null, usage = { neurons: 1.5, prompt_tokens: 10, completion_tokens: 5 }): Response {
  const result = content === null
    ? { response: null }
    : { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }], usage };
  return new Response(JSON.stringify({ result, success: true, errors: [], messages: [] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function stubReplies(replies: Array<() => Response>): Sent[] {
  const sent: Sent[] = [];
  cloudflareFetch.impl = (_url, init) => {
    const headers = new Headers(init?.headers);
    sent.push({
      url: _url,
      body: JSON.parse(String(init?.body)),
      authorization: headers.get('authorization'),
    });
    const next = replies.shift();
    if (!next) throw new Error('no stubbed reply left');
    return Promise.resolve(next());
  };
  return sent;
}

function withEnv(values: Record<string, string | undefined>, run: () => Promise<void> | void): Promise<void> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, Deno.env.get(key));
    if (value === undefined) Deno.env.delete(key);
    else Deno.env.set(key, value);
  }
  return (async () => {
    try {
      await run();
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) Deno.env.delete(key);
        else Deno.env.set(key, value);
      }
    }
  })();
}

const PHOTO = { kind: 'photo', imageBase64: 'aGVsbG8=' } as const;
// A valid 16x16 grey JPEG: the model needs a decodable image, its content does not matter.
const GRAY_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAxAP/bAEMACAoKCwoLDQ0NDQ0NEA8QEBAQEBAQEBAQEBISEhUVFRISEhAQEhIUFBUVFxcXFRUVFRcXGRkZHh4cHCMjJCsrM//EAEoAAQAAAAAAAAAAAAAAAAAAAAABAQAAAAAAAAAAAAAAAAAAAAAQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAQABADASIAAhEAAxEA/9oADAMBAAIRAxEAPwAAD//Z';
const VALID = { isFood: true, items: [], scanConfidence: 0.9 };

Deno.test('cloudflare: the wire JSON schema is generated from the no-kcal vocabulary', () => {
  const text = JSON.stringify(CLOUDFLARE_VLM_JSON_SCHEMA).toLowerCase();
  assert(!text.includes('kcal'), 'the constrained-decoding schema must never mention kcal (Pattern 5 / T-P42-01)');
  assert(!text.includes('$schema') && !text.includes('"default"'), 'validator annotations are not sent to the model');
  assertEquals(
    Object.keys(CLOUDFLARE_VLM_JSON_SCHEMA.properties as Record<string, unknown>).sort(),
    Object.keys(VlmOutputSchema.shape).sort(),
    'the wire schema carries exactly the contract keys',
  );
});

Deno.test('cloudflare: tier1 and tier2 select distinct models in the request URL', async () => {
  const original = cloudflareFetch.impl;
  const sent = stubReplies([
    () => workersAiResponse(JSON.stringify(VALID)),
    () => workersAiResponse(JSON.stringify(VALID)),
  ]);
  try {
    await withEnv({ CLOUDFLARE_VLM_MODEL: undefined, CLOUDFLARE_VLM_ESCALATION_MODEL: undefined }, async () => {
      await new CloudflareProvider().analyze(PHOTO, 'tier1');
      await new CloudflareProvider().analyze(PHOTO, 'tier2');
    });
  } finally {
    cloudflareFetch.impl = original;
  }
  assert(sent[0].url.endsWith('/ai/run/@cf/google/gemma-4-26b-a4b-it'), 'tier1 must use the compiled-in default model');
  assert(sent[1].url.endsWith('/ai/run/@cf/meta/llama-4-scout-17b-16e-instruct'), 'tier2 must use the escalation model');
  assert(sent[0].url !== sent[1].url, 'tier1/tier2 must never share a model literal');
});

Deno.test('cloudflare: the request constrains decoding to the schema, disables thinking and sends the photo as a data URL', async () => {
  const original = cloudflareFetch.impl;
  const sent = stubReplies([() => workersAiResponse(JSON.stringify(VALID))]);
  try {
    await withEnv({ CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_API_TOKEN: 'tok' }, async () => {
      await new CloudflareProvider().analyze(PHOTO, 'tier1');
    });
  } finally {
    cloudflareFetch.impl = original;
  }
  const body = sent[0].body;
  const format = body.response_format as { type: string; json_schema: { schema: unknown } };
  assertEquals(format.type, 'json_schema', 'schema mode (the default) must ask for constrained decoding');
  assertEquals(format.json_schema.schema, CLOUDFLARE_VLM_JSON_SCHEMA);
  assertEquals(body.chat_template_kwargs, { enable_thinking: false }, 'thinking is off: it multiplies latency and output tokens');
  const messages = body.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
  assertEquals(messages[0].role, 'user');
  assertEquals(messages[0].content[0].type, 'text');
  assertEquals(messages[0].content[1].type, 'image_url');
  assert(
    String((messages[0].content[1].image_url as { url: string }).url).startsWith('data:image/jpeg;base64,aGVsbG8='),
    'the photo travels as a base64 data URL',
  );
  assert(sent[0].url.startsWith('https://api.cloudflare.com/client/v4/accounts/acct/ai/run/'));
  assertEquals(sent[0].authorization, 'Bearer tok');
});

Deno.test('cloudflare: prompt mode drops response_format and spells the shape out in the prompt', async () => {
  const original = cloudflareFetch.impl;
  const sent = stubReplies([() => workersAiResponse(JSON.stringify(VALID))]);
  try {
    await withEnv({ CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_VLM_JSON_MODE: 'prompt' }, async () => {
      await new CloudflareProvider().analyze(PHOTO, 'tier1');
    });
  } finally {
    cloudflareFetch.impl = original;
  }
  assert(!('response_format' in sent[0].body), 'prompt mode must not send response_format');
  const text = String((sent[0].body.messages as Array<{ content: Array<{ text?: string }> }>)[0].content[0].text);
  assert(text.includes('isFood') && text.includes('scanConfidence') && text.includes('no markdown fences'));
});

Deno.test('cloudflare: analyze() returns the raw parsed JSON unvalidated — the caller gates it', async () => {
  const original = cloudflareFetch.impl;
  // Deliberately kcal-shaped and otherwise malformed: proves CloudflareProvider
  // does not validate or mutate its own output.
  const malformed = {
    isFood: true,
    items: [{ label: 'burger', grams: 200, gramsBasis: 'estimated', confidence: 0.9, kcal: 500 }],
    scanConfidence: 0.9,
  };
  const sent = stubReplies([() => workersAiResponse(JSON.stringify(malformed))]);
  try {
    await withEnv({ CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_VLM_RETRY_INVALID: undefined }, async () => {
      const result = await new CloudflareProvider().analyze(PHOTO, 'tier1');
      assertEquals(result, malformed, 'the provider must pass the JSON through unchanged');
      // the caller-side schema, not the provider, is what rejects the kcal key
      assertThrows(() => VlmOutputSchema.parse(result));
    });
  } finally {
    cloudflareFetch.impl = original;
  }
  assertEquals(sent.length, 1, 'no retry is spent unless CLOUDFLARE_VLM_RETRY_INVALID=1');
});

Deno.test('cloudflare: markdown fences and surrounding prose are stripped before parsing', () => {
  const json = '{"isFood":true,"items":[],"scanConfidence":0.8}';
  assertEquals(JSON.parse(extractJsonText(`\`\`\`json\n${json}\n\`\`\``)), JSON.parse(json));
  assertEquals(JSON.parse(extractJsonText(`Here is the result:\n\`\`\` ${json} \`\`\``)), JSON.parse(json));
  assertEquals(JSON.parse(extractJsonText(json)), JSON.parse(json));
});

Deno.test('cloudflare: with retries on, an invalid reply is retried exactly once and the corrected reply wins', async () => {
  const original = cloudflareFetch.impl;
  const sent = stubReplies([
    () => workersAiResponse('```json\n{"foodItems": [], "scanConfidence": 0.9}\n```'),
    () => workersAiResponse(JSON.stringify(VALID)),
    () => workersAiResponse(JSON.stringify(VALID)),
  ]);
  try {
    await withEnv(
      { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_VLM_JSON_MODE: 'prompt', CLOUDFLARE_VLM_RETRY_INVALID: '1' },
      async () => {
        assertEquals(await new CloudflareProvider().analyze(PHOTO, 'tier1'), VALID);
      },
    );
  } finally {
    cloudflareFetch.impl = original;
  }
  assertEquals(sent.length, 2, 'one retry, never more');
  const messages = sent[1].body.messages as Array<{ role: string; content: unknown }>;
  assertEquals(messages.map((m) => m.role), ['user', 'assistant', 'user'], 'the retry quotes the bad reply back');
});

Deno.test('cloudflare: a non-OK response throws UpstreamError naming the API code, never silently returns', async () => {
  const original = cloudflareFetch.impl;
  stubReplies([
    () => new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }), { status: 403 }),
  ]);
  try {
    const error = await assertRejects(
      () => new CloudflareProvider().analyze(PHOTO, 'tier1'),
      UpstreamError,
    );
    assert(error.message.includes('10000'), 'the API error code is kept for the server log');
    // A gateway page instead of the API envelope is still a typed upstream failure.
    stubReplies([() => new Response('bad gateway', { status: 502 })]);
    const untyped = await assertRejects(
      () => new CloudflareProvider().analyze(PHOTO, 'tier1'),
      UpstreamError,
    );
    assert(untyped.message.includes('code unknown'));
  } finally {
    cloudflareFetch.impl = original;
  }
});

Deno.test('cloudflare: a network failure throws UpstreamError (502 upstream, not 500 internal)', async () => {
  const original = cloudflareFetch.impl;
  cloudflareFetch.impl = () => Promise.reject(new Error('network down'));
  try {
    await assertRejects(
      () => new CloudflareProvider().analyze(PHOTO, 'tier1'),
      UpstreamError,
    );
  } finally {
    cloudflareFetch.impl = original;
  }
});

Deno.test('cloudflare: a non-JSON body and a body without text both throw UpstreamError', async () => {
  const original = cloudflareFetch.impl;
  try {
    stubReplies([() => new Response('<html>gateway</html>', { status: 200 })]);
    await assertRejects(() => new CloudflareProvider().analyze(PHOTO, 'tier1'), UpstreamError, 'non-JSON body');
    stubReplies([() => workersAiResponse(null)]);
    await assertRejects(() => new CloudflareProvider().analyze(PHOTO, 'tier1'), UpstreamError, 'no text candidate');
  } finally {
    cloudflareFetch.impl = original;
  }
});

Deno.test('provider: VLM_PROVIDER=cloudflare selects CloudflareProvider and the default stays the fixture', async () => {
  const name = Deno.env.get('VLM_PROVIDER');
  try {
    await withEnv({ VLM_PROVIDER: 'cloudflare' }, () => {
      assert(getVlmProvider() instanceof CloudflareProvider);
    });
    await withEnv({ VLM_PROVIDER: undefined }, () => {
      assert(getVlmProvider() instanceof FixtureProvider, 'the default provider must not change');
    });
  } finally {
    if (name === undefined) Deno.env.delete('VLM_PROVIDER');
    else Deno.env.set('VLM_PROVIDER', name);
  }
});

Deno.test('cloudflare: live call against the real API returns schema-valid output (skips without credentials)', async () => {
  if (!Deno.env.get('CLOUDFLARE_ACCOUNT_ID') || !Deno.env.get('CLOUDFLARE_API_TOKEN')) {
    console.log('SKIP: CLOUDFLARE_ACCOUNT_ID/CLOUDFLARE_API_TOKEN not set — live call skipped, not failed');
    return;
  }
  // Schema-validity needs no particular image content; an operator running
  // this for an isFood assertion should point at a real food photo.
  const output = await new CloudflareProvider().analyze(
    { kind: 'photo', imageBase64: GRAY_JPEG_BASE64 },
    'tier1',
  );
  VlmOutputSchema.parse(output);
});
