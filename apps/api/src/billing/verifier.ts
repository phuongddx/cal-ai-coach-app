/**
 * The App Store signed-data verifier, built from the validated configuration. The library checks
 * the certificate chain up to Apple's root, the Apple certificate extensions, the signature, the
 * bundle id and the environment (and the app Apple id in Production). The config refuses the Xcode
 * and LocalTesting environments, where the library skips all of that.
 */
import { readFileSync } from 'node:fs';

import { Environment, SignedDataVerifier, VerificationException, VerificationStatus } from '@apple/app-store-server-library';

import { ConfigError, type AppStoreConfig } from '../config';

export function buildAppStoreVerifier(config: AppStoreConfig): SignedDataVerifier {
  let root: Buffer;
  try {
    root = readFileSync(config.rootCaFile);
  } catch {
    throw new ConfigError('APPSTORE_ROOT_CA_FILE is set or defaulted but the file cannot be read');
  }
  return new SignedDataVerifier(
    [root],
    config.onlineChecks,
    config.environment === 'Production' ? Environment.PRODUCTION : Environment.SANDBOX,
    config.bundleId,
    config.appAppleId,
  );
}

/**
 * True when the library could not reach Apple's revocation service (a transient failure of ours
 * or Apple's, not a bad signature): the caller answers 503 so Apple retries.
 */
export function isRetryableVerification(error: unknown): boolean {
  return error instanceof VerificationException && error.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE;
}
