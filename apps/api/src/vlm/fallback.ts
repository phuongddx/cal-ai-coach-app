import { UpstreamError } from '@coachcal/api-contract';
import type { VlmInput, VlmOutputLike, VlmProvider, VlmTier } from './provider';

/**
 * Tries the primary provider and, when it fails upstream (429 quota, non-OK
 * status, timeout, network, non-JSON), asks the secondary for the same tier.
 *
 * Only UpstreamError falls through: output the primary did return is passed on
 * unvalidated, so a schema-invalid answer still reaches the caller's single
 * VlmOutputSchema.parse() and becomes the typed 422, never a silent retry.
 * When both fail, the secondary's UpstreamError surfaces (502).
 */
export class FallbackProvider implements VlmProvider {
  constructor(
    private readonly primary: VlmProvider,
    private readonly secondary: VlmProvider,
  ) {}

  async analyze(input: VlmInput, tier: VlmTier): Promise<VlmOutputLike> {
    try {
      return await this.primary.analyze(input, tier);
    } catch (error) {
      if (!(error instanceof UpstreamError)) throw error;
      // The message names the failure class only; no URL, key or payload.
      console.warn(`[vlm] primary provider failed (${error.message}); trying the fallback`);
      return this.secondary.analyze(input, tier);
    }
  }
}
