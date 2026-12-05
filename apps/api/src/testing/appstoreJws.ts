/**
 * A throwaway Apple-shaped CA for tests: no key material lives in the repo. The `openssl` CLI makes
 * an EC P-256 root, an intermediate (carrying Apple's critical OID 1.2.840.113635.100.6.2.1) and a
 * leaf (OID 1.2.840.113635.100.6.11.1) in a temp dir that is removed afterwards; `jose` signs
 * notifications and transactions as ES256 JWS with `x5c: [leaf, intermediate, root]`, the shape
 * the App Store library demands in Sandbox and Production.
 *
 * `openssl` must be on PATH: when it is not, `createTestCa` throws a sentence that says so, and the
 * suite fails. It never skips silently.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Environment, SignedDataVerifier } from '@apple/app-store-server-library';
import { importPKCS8, SignJWT } from 'jose';

import type { AppStoreVerifiers } from '../billing/verifier';
import type { AppStoreEnvironmentName } from '../config';

export const TEST_BUNDLE_ID = 'com.nextlabs.coachcal';
/** The App Store Connect Apple id the test Production verifier and notifications use. */
export const TEST_APP_APPLE_ID = 1234567890;

export interface TestCa {
  /** DER of the throwaway root: what the verifier trusts. */
  rootDer: Buffer;
  /** Builds a verifier on this root, online checks off, in the given environment. */
  verifier(environment?: Environment, bundleId?: string, appAppleId?: number): SignedDataVerifier;
  /** One verifier per environment on this root, online checks off: what the routes take. */
  verifiers(environments?: AppStoreEnvironmentName[]): AppStoreVerifiers;
  /** Signs a payload as a JWS whose x5c chain is leaf, intermediate, root. */
  sign(payload: Record<string, unknown>, options?: { chain?: 'valid' | 'short' }): Promise<string>;
  /** A JWS signed by a second, unrelated CA: the library must refuse it. */
  signWithOtherCa(payload: Record<string, unknown>): Promise<string>;
  dispose(): void;
}

function openssl(args: string[], cwd: string): string {
  try {
    return execFileSync('openssl', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      throw new Error('The App Store tests need the `openssl` command on PATH to build a throwaway certificate authority; it was not found.');
    }
    throw error;
  }
}

function derBase64(pemFile: string, cwd: string): string {
  const pem = readFileSync(join(cwd, pemFile), 'utf8');
  return pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
}

interface Chain {
  dir: string;
  x5c: string[];
  leafKeyPem: string;
  rootDer: Buffer;
}

function buildChain(): Chain {
  const dir = mkdtempSync(join(tmpdir(), 'coachcal-appstore-ca-'));
  // A config file works on LibreSSL (macOS) and OpenSSL 3 alike, unlike `-addext`.
  writeFileSync(
    join(dir, 'ext.cnf'),
    [
      '[req]',
      'distinguished_name = dn',
      '[dn]',
      '[root]',
      'basicConstraints = critical, CA:TRUE',
      'keyUsage = critical, keyCertSign, cRLSign',
      '[inter]',
      'basicConstraints = critical, CA:TRUE',
      'keyUsage = critical, keyCertSign, cRLSign',
      '1.2.840.113635.100.6.2.1 = critical, DER:0500',
      '[leaf]',
      'basicConstraints = critical, CA:FALSE',
      'keyUsage = critical, digitalSignature',
      '1.2.840.113635.100.6.11.1 = critical, DER:0500',
      '',
    ].join('\n'),
  );
  try {
    for (const name of ['root', 'inter', 'leaf']) {
      openssl(['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${name}.sec1.pem`], dir);
      openssl(['pkcs8', '-topk8', '-nocrypt', '-in', `${name}.sec1.pem`, '-out', `${name}.key.pem`], dir);
    }
    openssl(['req', '-new', '-x509', '-key', 'root.key.pem', '-subj', '/CN=Test Root CA', '-days', '7000', '-extensions', 'root', '-config', 'ext.cnf', '-out', 'root.pem'], dir);
    for (const [name, parent] of [['inter', 'root'], ['leaf', 'inter']] as const) {
      openssl(['req', '-new', '-key', `${name}.key.pem`, '-subj', `/CN=Test ${name}`, '-out', `${name}.csr`], dir);
      openssl(
        ['x509', '-req', '-in', `${name}.csr`, '-CA', `${parent}.pem`, '-CAkey', `${parent}.key.pem`, '-CAcreateserial', '-days', '7000', '-extfile', 'ext.cnf', '-extensions', name, '-out', `${name}.pem`],
        dir,
      );
    }
    return {
      dir,
      x5c: [derBase64('leaf.pem', dir), derBase64('inter.pem', dir), derBase64('root.pem', dir)],
      leafKeyPem: readFileSync(join(dir, 'leaf.key.pem'), 'utf8'),
      rootDer: Buffer.from(derBase64('root.pem', dir), 'base64'),
    };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

async function signJws(chain: Chain, payload: Record<string, unknown>, x5c: string[]): Promise<string> {
  const key = await importPKCS8(chain.leafKeyPem, 'ES256');
  return new SignJWT(payload).setProtectedHeader({ alg: 'ES256', x5c }).sign(key);
}

export function createTestCa(): TestCa {
  const chain = buildChain();
  const other = buildChain();
  return {
    rootDer: chain.rootDer,
    verifier: (environment = Environment.SANDBOX, bundleId = TEST_BUNDLE_ID, appAppleId) =>
      new SignedDataVerifier([chain.rootDer], false, environment, bundleId, appAppleId),
    verifiers: (environments = ['Sandbox']) => {
      const out: AppStoreVerifiers = {};
      for (const environment of environments) {
        out[environment] =
          environment === 'Production'
            ? new SignedDataVerifier([chain.rootDer], false, Environment.PRODUCTION, TEST_BUNDLE_ID, TEST_APP_APPLE_ID)
            : new SignedDataVerifier([chain.rootDer], false, Environment.SANDBOX, TEST_BUNDLE_ID);
      }
      return out;
    },
    sign: (payload, options = {}) => signJws(chain, payload, options.chain === 'short' ? chain.x5c.slice(0, 2) : chain.x5c),
    signWithOtherCa: (payload) => signJws(other, payload, other.x5c),
    dispose: () => {
      rmSync(chain.dir, { recursive: true, force: true });
      rmSync(other.dir, { recursive: true, force: true });
    },
  };
}

/** A notification of Apple's shape; `transaction` is signed into `data.signedTransactionInfo`. */
export async function signedNotification(
  ca: TestCa,
  options: {
    uuid: string;
    type: string;
    subtype?: string;
    signedDate: number;
    transaction?: Record<string, unknown>;
    environment?: 'Sandbox' | 'Production';
    bundleId?: string;
    /** The renewal info, signed into `data.signedRenewalInfo`. */
    renewal?: Record<string, unknown>;
    /** Signs the renewal info with a CA the verifier does not trust. */
    renewalFromOtherCa?: boolean;
  },
): Promise<string> {
  const environment = options.environment ?? 'Sandbox';
  const bundleId = options.bundleId ?? TEST_BUNDLE_ID;
  const data: Record<string, unknown> = { environment, bundleId };
  // Apple states the app's Apple id in Production notifications; the Production verifier checks it.
  if (environment === 'Production') data['appAppleId'] = TEST_APP_APPLE_ID;
  if (options.transaction) data['signedTransactionInfo'] = await ca.sign(options.transaction);
  if (options.renewal) {
    data['signedRenewalInfo'] = options.renewalFromOtherCa ? await ca.signWithOtherCa(options.renewal) : await ca.sign(options.renewal);
  }
  return ca.sign({
    notificationType: options.type,
    ...(options.subtype ? { subtype: options.subtype } : {}),
    notificationUUID: options.uuid,
    version: '2.0',
    signedDate: options.signedDate,
    data,
  });
}

export function transactionPayload(fields: {
  originalTransactionId: string;
  productId?: string;
  expiresDate?: number;
  revocationDate?: number;
  appAccountToken?: string;
  signedDate?: number;
  type?: string;
  environment?: 'Sandbox' | 'Production';
  bundleId?: string;
}): Record<string, unknown> {
  return {
    transactionId: fields.originalTransactionId,
    originalTransactionId: fields.originalTransactionId,
    bundleId: fields.bundleId ?? TEST_BUNDLE_ID,
    productId: fields.productId ?? 'coachcal_pro_monthly',
    type: fields.type ?? 'Auto-Renewable Subscription',
    environment: fields.environment ?? 'Sandbox',
    signedDate: fields.signedDate ?? Date.now(),
    ...(fields.expiresDate !== undefined ? { expiresDate: fields.expiresDate } : {}),
    ...(fields.revocationDate !== undefined ? { revocationDate: fields.revocationDate } : {}),
    ...(fields.appAccountToken !== undefined ? { appAccountToken: fields.appAccountToken } : {}),
  };
}

export function renewalInfoPayload(fields: { gracePeriodExpiresDate?: number; environment?: 'Sandbox' | 'Production'; signedDate?: number }): Record<string, unknown> {
  return {
    autoRenewStatus: 1,
    environment: fields.environment ?? 'Sandbox',
    signedDate: fields.signedDate ?? Date.now(),
    ...(fields.gracePeriodExpiresDate !== undefined ? { gracePeriodExpiresDate: fields.gracePeriodExpiresDate } : {}),
  };
}
