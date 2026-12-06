import { CloudflareProvider } from './cloudflare';
import { FallbackProvider } from './fallback';
import { FixtureProvider } from './fixture';
import { GeminiProvider } from './gemini';
import { OpenRouterProvider } from './openrouter';

/**
 * VLM provider seam (RESEARCH Pattern 1). No call site knows which provider is
 * active: selection reads VLM_PROVIDER at call time — never at import time —
 * so the Phase 4 fixture→gemini flip is a config change only.
 */

export type VlmTier = 'tier1' | 'tier2';

export interface VlmInput {
  kind: 'photo' | 'label' | 'text';
  imageBase64?: string;
  textDescription?: string;
}

export interface VlmProvider {
  analyze(input: VlmInput, tier: VlmTier): Promise<VlmOutputLike>;
}

// Provider output is untrusted data: the handler strict-parses it against
// VlmOutputSchema before use, so the interface deliberately carries unknown.
export type VlmOutputLike = unknown;

let providerOverride: VlmProvider | null = null;

/** Test-only seam: suites install a counting/stub provider; null restores env selection. */
export function overrideVlmProvider(provider: VlmProvider | null): void {
  providerOverride = provider;
}

function namedProvider(name: string | undefined): VlmProvider | null {
  if (name === 'gemini') return new GeminiProvider();
  if (name === 'openrouter') return new OpenRouterProvider();
  if (name === 'cloudflare') return new CloudflareProvider();
  return null;
}

/**
 * VLM_PROVIDER picks the primary (gemini | openrouter | cloudflare; anything else is the
 * fixture). VLM_FALLBACK_PROVIDER (one of the same three) optionally wraps it:
 * the fallback answers the same tier when the primary fails upstream.
 */
export function getVlmProvider(): VlmProvider {
  if (providerOverride) return providerOverride;
  const primaryName = process.env.VLM_PROVIDER ?? 'fixture';
  const primary = namedProvider(primaryName);
  if (!primary) return new FixtureProvider();
  const fallbackName = process.env.VLM_FALLBACK_PROVIDER;
  const fallback = fallbackName && fallbackName !== primaryName ? namedProvider(fallbackName) : null;
  return fallback ? new FallbackProvider(primary, fallback) : primary;
}
