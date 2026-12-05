/**
 * The App Store signed-data verifiers, one per configured environment, built from the validated configuration. The library checks
 * the certificate chain up to Apple's root, the Apple certificate extensions, the signature, the
 * bundle id and the environment (and the app Apple id in Production). The config refuses the Xcode
 * and LocalTesting environments, where the library skips all of that.
 */
import { readFileSync } from 'node:fs';

import { Environment, SignedDataVerifier, VerificationException, VerificationStatus } from '@apple/app-store-server-library';
import { decodeJwt } from 'jose';

import { ConfigError, type AppStoreConfig, type AppStoreEnvironmentName } from '../config';

/** One verifier per configured environment. */
export type AppStoreVerifiers = Partial<Record<AppStoreEnvironmentName, SignedDataVerifier>>;

export function buildAppStoreVerifiers(config: AppStoreConfig): AppStoreVerifiers {
  let root: Buffer;
  try {
    root = readFileSync(config.rootCaFile);
  } catch {
    throw new ConfigError('APPSTORE_ROOT_CA_FILE is set or defaulted but the file cannot be read');
  }
  const verifiers: AppStoreVerifiers = {};
  for (const environment of config.environments) {
    verifiers[environment] = new SignedDataVerifier(
      [root],
      config.onlineChecks,
      environment === 'Production' ? Environment.PRODUCTION : Environment.SANDBOX,
      config.bundleId,
      config.appAppleId,
    );
  }
  return verifiers;
}

/**
 * Picks the verifier by the payload's own `environment` claim. The claim is read WITHOUT
 * verification and only to choose: the chosen verifier then verifies the whole JWS, including a
 * re-check of that claim, so a forged claim only selects a verifier that will refuse it.
 * Returns undefined when the JWS cannot be decoded, the claim is absent, or its environment is not
 * configured.
 */
export function pickVerifier(
  verifiers: AppStoreVerifiers,
  jws: string,
  kind: 'notification' | 'transaction',
): SignedDataVerifier | undefined {
  let claim: unknown;
  try {
    const payload = decodeJwt(jws) as { environment?: unknown; data?: { environment?: unknown }; summary?: { environment?: unknown } };
    claim = kind === 'transaction' ? payload.environment : (payload.data?.environment ?? payload.summary?.environment);
  } catch {
    return undefined;
  }
  if (claim !== 'Sandbox' && claim !== 'Production') return undefined;
  return verifiers[claim];
}

/**
 * True when the library could not reach Apple's revocation service (a transient failure of ours
 * or Apple's, not a bad signature): the caller answers 502 UPSTREAM_ERROR so Apple retries.
 */
export function isRetryableVerification(error: unknown): boolean {
  return error instanceof VerificationException && error.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE;
}
