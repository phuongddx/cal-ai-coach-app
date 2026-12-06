import { UpstreamError, VlmOutputSchema } from '@coachcal/api-contract';
import { z } from 'zod';
import type { VlmInput, VlmOutputLike, VlmProvider, VlmTier } from './provider';

/**
 * Cloudflare Workers AI VLM provider (VLM_PROVIDER=cloudflare, or the fallback
 * behind another provider through VLM_FALLBACK_PROVIDER=cloudflare).
 *
 * Same contract as GeminiProvider: analyze() returns the model's JSON
 * UNVALIDATED and the caller's VlmOutputSchema.parse() stays the single
 * validation point. Nothing here relaxes the no-kcal strictObject contract;
 * the JSON Schema sent to the model is generated from that same zod contract,
 * so the wire schema can never carry a key the vocabulary does not have.
 *
 * Two JSON strategies, selected by CLOUDFLARE_VLM_JSON_MODE:
 *   schema (default) — response_format json_schema (constrained decoding).
 *   prompt           — no response_format; the prompt spells out the shape
 *                      (Workers AI documents JSON Mode for a fixed model list
 *                      that has no vision model on it).
 * CLOUDFLARE_VLM_RETRY_INVALID=1 retries once when an attempt is not JSON or
 * does not satisfy VlmOutputSchema; the schema is read here only to decide
 * whether to spend a second call, never to accept or mutate the output.
 * Off by default: an invalid reply is the caller's typed 422, as with every
 * other provider.
 *
 * Model names live here ONLY: getVlmProvider() stays the one switch point.
 * All fetches flow through cloudflareFetch so tests stub one place.
 */

export type FetchSeam = (url: string, init?: RequestInit) => Promise<Response>;
export const cloudflareFetch: { impl: FetchSeam } = { impl: (url, init) => fetch(url, init) };

// Measured 2026-11-29 on 40 Nutrition5k plates (docs/rn-migration/spike-vlm-cloudflare.md
// on branch spike/vlm-cloudflare): 40/40 schema-valid, p50 4.9 s, p95 11.1 s, 8.3 neurons a plate
// on the Workers Free plan (10,000 neurons a day).
const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it';
// Both passes ask the same vision model, as the Nemotron and Gemini defaults do: llama-4-scout
// was 4x slower, 3.7x the neurons and less accurate, and the second pass of the same photo
// adds little (low confidence asked for it once in 180 stored runs).
const DEFAULT_ESCALATION_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_COMPLETION_TOKENS = 800;

const PROMPT = [
  'Analyze the food shown (or described) and identify each distinct food item.',
  'For each item estimate grams, how that gram estimate was derived (gramsBasis),',
  'and your confidence in the identification (0-1). Set scanConfidence to your',
  'overall confidence in the full analysis. Set isFood to false if the input',
  'contains no food. Never estimate or output a calorie/kcal value of any kind —',
  'calories are computed deterministically downstream from grams alone.',
].join(' ');

const SHAPE_INSTRUCTION = [
  'Return only a JSON object, no markdown fences and no extra text, with exactly these keys:',
  'isFood (boolean), items (array of {label: string, grams: number, gramsBasis: one of',
  '"estimated" | "reference-object" | "packaged-serving", confidence: number from 0 to 1,',
  'hiddenFatLikely: boolean}), scanConfidence (number from 0 to 1), note (string or null).',
].join(' ');

const RETRY_INSTRUCTION = [
  'That reply is not a valid JSON object with exactly the requested keys.',
  'Return only the corrected JSON object, no markdown fences and no extra text.',
].join(' ');

/**
 * Wire schema for constrained decoding, generated from the zod vocabulary.
 * zod's $schema and default annotations describe the validator, not the
 * model's output grammar, and are dropped.
 */
export const CLOUDFLARE_VLM_JSON_SCHEMA = stripValidatorAnnotations(
  z.toJSONSchema(VlmOutputSchema, { io: 'input' }),
) as Record<string, unknown>;

function stripValidatorAnnotations(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripValidatorAnnotations);
  if (node === null || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === '$schema' || key === 'default') continue;
    out[key] = stripValidatorAnnotations(value);
  }
  return out;
}

type JsonMode = 'schema' | 'prompt';

function jsonMode(): JsonMode {
  return process.env['CLOUDFLARE_VLM_JSON_MODE'] === 'prompt' ? 'prompt' : 'schema';
}

function retryInvalid(): boolean {
  return process.env['CLOUDFLARE_VLM_RETRY_INVALID'] === '1';
}

function envNumber(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

interface WorkersAiRunResponse {
  success?: boolean;
  errors?: Array<{ code?: number }>;
  result?: {
    choices?: Array<{ message?: { content?: unknown } }>;
    response?: unknown;
  };
}

type ContentPart = { type: 'text'; text: string } | {
  type: 'image_url';
  image_url: { url: string };
};

/** Markdown fences and surrounding prose are stripped before JSON.parse. */
export function extractJsonText(text: string): string {
  let body = text.trim();
  const fence = body.indexOf('```');
  if (fence !== -1) {
    const start = body.indexOf('\n', fence);
    const end = body.lastIndexOf('```');
    if (start !== -1 && end > start) body = body.slice(start + 1, end).trim();
  }
  const first = body.indexOf('{');
  const last = body.lastIndexOf('}');
  if (first !== -1 && last > first) body = body.slice(first, last + 1);
  return body;
}

export class CloudflareProvider implements VlmProvider {
  async analyze(input: VlmInput, tier: VlmTier): Promise<VlmOutputLike> {
    // `||`, never `??`: compose passes an unset variable as an empty string.
    const model = tier === 'tier1'
      ? process.env['CLOUDFLARE_VLM_MODEL'] || DEFAULT_MODEL
      : process.env['CLOUDFLARE_VLM_ESCALATION_MODEL'] || DEFAULT_ESCALATION_MODEL;
    const mode = jsonMode();
    const prompt = mode === 'prompt' ? `${PROMPT} ${SHAPE_INSTRUCTION}` : PROMPT;
    const content: string | ContentPart[] = input.kind === 'text'
      ? `${prompt}\n\nDescription: ${input.textDescription ?? ''}`
      : [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${input.imageBase64 ?? ''}` } },
      ];
    const messages: Array<{ role: string; content: unknown }> = [{ role: 'user', content }];

    const timeoutMs = envNumber('CLOUDFLARE_VLM_TIMEOUT_MS', DEFAULT_TIMEOUT_MS);
    let text: string | null = null;
    let parsed: unknown = undefined;
    let valid = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt === 1) {
        if (!retryInvalid() || valid) break;
        messages.push({ role: 'assistant', content: text ?? '' });
        messages.push({ role: 'user', content: RETRY_INSTRUCTION });
      }
      text = await this.run(model, messages, mode, timeoutMs);
      try {
        parsed = JSON.parse(extractJsonText(text));
        valid = VlmOutputSchema.safeParse(parsed).success;
      } catch {
        parsed = undefined;
        valid = false;
      }
      if (valid) break;
    }
    if (parsed === undefined) {
      throw new UpstreamError('cloudflare workers ai returned non-JSON text');
    }
    // Returned UNVALIDATED — the caller's VlmOutputSchema.parse() is the
    // single validation point for every provider.
    return parsed;
  }

  private async run(
    model: string,
    messages: Array<{ role: string; content: unknown }>,
    mode: JsonMode,
    timeoutMs: number,
  ): Promise<string> {
    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: 0,
      max_completion_tokens: MAX_COMPLETION_TOKENS,
      // Thinking is on by default for reasoning models and multiplies both
      // latency and output tokens; the scan needs the answer, not the reasoning.
      chat_template_kwargs: { enable_thinking: false },
    };
    if (mode === 'schema') {
      body.response_format = {
        type: 'json_schema',
        json_schema: { name: 'food_scan', strict: true, schema: CLOUDFLARE_VLM_JSON_SCHEMA },
      };
    }

    const accountId = process.env['CLOUDFLARE_ACCOUNT_ID'] ?? '';
    const token = process.env['CLOUDFLARE_API_TOKEN'] ?? '';
    let response: Response;
    try {
      response = await cloudflareFetch.impl(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
    } catch (error) {
      // The class alone, never the cause text: a timeout and a connection failure lead different
      // fixes, and neither line can carry a URL, a key or a payload. (A DOMException is not an
      // Error instance everywhere, so the name is read without `instanceof`.)
      const name = (error as { name?: unknown } | null)?.name;
      throw new UpstreamError(
        name === 'TimeoutError' || name === 'AbortError'
          ? 'cloudflare workers ai request timed out'
          : 'cloudflare workers ai request failed',
      );
    }
    if (!response.ok) {
      // An edge or gateway error body is not the API envelope; it still maps
      // to the same typed upstream failure, never to an unhandled parse error.
      let code: number | undefined;
      try {
        code = (await response.json() as WorkersAiRunResponse).errors?.[0]?.code;
      } catch {
        // a non-JSON error body carries no code
      }
      throw new UpstreamError(`cloudflare workers ai returned a non-OK status (code ${code ?? 'unknown'})`);
    }

    let parsedBody: WorkersAiRunResponse;
    try {
      parsedBody = await response.json() as WorkersAiRunResponse;
    } catch {
      throw new UpstreamError('cloudflare workers ai returned a non-JSON body');
    }
    const result = parsedBody.result;
    const content = result?.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content;
    // Legacy-shape results carry the answer in `response` (text or object).
    const legacy = result?.response;
    if (typeof legacy === 'string') return legacy;
    if (legacy !== undefined && legacy !== null) return JSON.stringify(legacy);
    throw new UpstreamError('cloudflare workers ai returned no text candidate');
  }
}
