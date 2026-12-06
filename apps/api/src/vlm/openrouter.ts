import { UpstreamError, VlmOutputSchema } from '@coachcal/api-contract';
import { z } from 'zod';
import type { VlmInput, VlmOutputLike, VlmProvider, VlmTier } from './provider';

/**
 * OpenRouter VLM provider (OpenAI-compatible chat completions). Production
 * runs it alone (VLM_PROVIDER=openrouter, Phương 2026-12-05: Nemotron :free
 * until there is revenue); it can also be the fallback behind Gemini or
 * Cloudflare Workers AI (VLM_FALLBACK_PROVIDER=openrouter).
 *
 * Same contract as GeminiProvider: analyze() returns the model's JSON
 * UNVALIDATED and the caller's VlmOutputSchema.parse() stays the single
 * validation point. The JSON Schema sent to the model is generated from that
 * same zod contract, so the wire schema can never carry a key (kcal included)
 * the vocabulary does not have.
 *
 * Model names live here ONLY: getVlmProvider() stays the one switch point.
 * All fetches flow through openRouterFetch so tests stub one place.
 */

export type FetchSeam = (url: string, init?: RequestInit) => Promise<Response>;
export const openRouterFetch: { impl: FetchSeam } = { impl: (url, init) => fetch(url, init) };

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
// Measured 2026-12-05 on 10 Nutrition5k plates: 10/10 schema-valid, p50 2.4 s,
// kcal MAPE 32.9% (median error 24.8%). n=10 is too small for a quality verdict.
// The :free variant trains on inputs (OpenRouter refuses it under data_collection
// deny), which is accepted only while there are no users.
const DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TOKENS = 800;

const PROMPT = [
  'Analyze the food shown (or described) and identify each distinct food item.',
  'For each item estimate grams, how that gram estimate was derived (gramsBasis),',
  'and your confidence in the identification (0-1). Set scanConfidence to your',
  'overall confidence in the full analysis. Set isFood to false if the input',
  'contains no food. Never estimate or output a calorie/kcal value of any kind —',
  'calories are computed deterministically downstream from grams alone.',
].join(' ');

/**
 * Wire schema for constrained decoding, generated from the zod vocabulary.
 * zod's $schema and default annotations describe the validator, not the
 * model's output grammar, and are dropped.
 */
export const OPENROUTER_VLM_JSON_SCHEMA = stripValidatorAnnotations(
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

function envNumber(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

interface ChatCompletionResponse {
  error?: unknown;
  choices?: Array<{ message?: { content?: unknown } }>;
}

export class OpenRouterProvider implements VlmProvider {
  async analyze(input: VlmInput, tier: VlmTier): Promise<VlmOutputLike> {
    const model = tier === 'tier1'
      ? process.env['OPENROUTER_MODEL'] || DEFAULT_MODEL
      : process.env['OPENROUTER_ESCALATION_MODEL'] || process.env['OPENROUTER_MODEL'] || DEFAULT_MODEL;
    const content = input.kind === 'text'
      ? `${PROMPT}\n\nDescription: ${input.textDescription ?? ''}`
      : [
        { type: 'text', text: PROMPT },
        {
          type: 'image_url',
          image_url: { url: `data:image/jpeg;base64,${input.imageBase64 ?? ''}` },
        },
      ];
    const body: Record<string, unknown> = {
      model,
      messages: [{ role: 'user', content }],
      temperature: 0,
      max_tokens: MAX_TOKENS,
      // Reasoning multiplies latency and tokens; the scan needs the answer only.
      reasoning: { enabled: false, exclude: true },
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'food_scan', strict: true, schema: OPENROUTER_VLM_JSON_SCHEMA },
      },
    };
    // Set to deny once a paid, no-training model replaces the :free default.
    if (process.env['OPENROUTER_DATA_COLLECTION'] === 'deny') {
      body.provider = { data_collection: 'deny' };
    }

    let response: Response;
    try {
      response = await openRouterFetch.impl(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${process.env['OPENROUTER_API_KEY'] ?? ''}`,
          'x-title': 'CoachCal',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(envNumber('OPENROUTER_TIMEOUT_MS', DEFAULT_TIMEOUT_MS)),
      });
    } catch {
      throw new UpstreamError('openrouter chat completion request failed');
    }
    if (!response.ok) throw new UpstreamError('openrouter chat completion returned a non-OK status');

    let parsed: ChatCompletionResponse;
    try {
      parsed = await response.json() as ChatCompletionResponse;
    } catch {
      throw new UpstreamError('openrouter chat completion returned a non-JSON body');
    }
    // OpenRouter can answer 200 with an error object (e.g. an upstream failure mid-stream).
    if (parsed.error !== undefined) {
      throw new UpstreamError('openrouter chat completion returned an error object');
    }
    const text = parsed.choices?.[0]?.message?.content;
    if (typeof text !== 'string') {
      throw new UpstreamError('openrouter chat completion returned no text content');
    }

    // Returned UNVALIDATED — the caller's VlmOutputSchema.parse() is the single
    // validation point for every provider.
    try {
      return JSON.parse(extractJsonText(text));
    } catch {
      throw new UpstreamError('openrouter chat completion returned non-JSON text');
    }
  }
}
