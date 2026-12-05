import { join } from 'node:path';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export interface ProviderConfig {
  configured: boolean;
  /** Names (never values) of the variables that are still unset. */
  missing: string[];
}

export interface AppleConfig extends ProviderConfig {
  bundleId: string;
  teamId: string;
  keyId: string;
  privateKeyPath: string;
}

export interface GoogleConfig extends ProviderConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export type AppStoreEnvironmentName = 'Sandbox' | 'Production';

export interface AppStoreConfig {
  /**
   * The environments this API accepts, one verifier each. Sandbox and Production only: Xcode and
   * LocalTesting skip the signature check in the library. TestFlight and App Review buy in the
   * Sandbox, so a store build needs both.
   */
  environments: AppStoreEnvironmentName[];
  bundleId: string;
  /** The App Store Connect Apple ID of the app; the library requires it in Production. */
  appAppleId: number | undefined;
  /** Revocation (OCSP) checks of the certificate chain; on unless APPSTORE_ONLINE_CHECKS=0. */
  onlineChecks: boolean;
  rootCaFile: string;
}

export interface Config {
  databaseUrl: string;
  ownerDatabaseUrl: string | undefined;
  jwtSecret: Buffer;
  encryptionSecret: string;
  appstore: AppStoreConfig;
  devTokens: boolean;
  otp: { sender: 'log' | 'resend'; resendApiKey: string; from: string };
  apple: AppleConfig;
  google: GoogleConfig;
  publicBaseUrl: string;
  port: number;
  host: string;
  runMigrationsOnStart: boolean;
}

type Env = Record<string, string | undefined>;

const MIN_SECRET_LENGTH = 32;

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new ConfigError(`${name} is required`);
  return value;
}

function secret(env: Env, name: string): string {
  const value = required(env, name);
  if (value.length < MIN_SECRET_LENGTH) throw new ConfigError(`${name} must be at least ${MIN_SECRET_LENGTH} characters`);
  return value;
}

function provider(env: Env, names: string[]): { values: string[]; missing: string[] } {
  const values = names.map((name) => env[name]?.trim() ?? '');
  return { values, missing: names.filter((_, i) => !values[i]) };
}

const DEFAULT_BUNDLE_ID = 'com.nextlabs.coachcal';
const DEFAULT_ROOT_CA_FILE = join(__dirname, '..', 'deploy', 'apple', 'AppleRootCA-G3.cer');

function appStoreConfig(env: Env): AppStoreConfig {
  // APPSTORE_ENVIRONMENTS is a comma list; the singular APPSTORE_ENVIRONMENT stays as an alias
  // for one environment. The plural wins when both are set. Messages name the variable, never the value.
  const name = env['APPSTORE_ENVIRONMENTS']?.trim() ? 'APPSTORE_ENVIRONMENTS' : 'APPSTORE_ENVIRONMENT';
  const raw = required(env, name);
  const environments: AppStoreEnvironmentName[] = [];
  for (const item of raw.split(',').map((part) => part.trim())) {
    // The library skips every check for Xcode and LocalTesting: a server that accepted them would
    // accept forged purchases.
    if (item !== 'Sandbox' && item !== 'Production') {
      throw new ConfigError(`${name} must list only Sandbox and Production, comma separated`);
    }
    if (!environments.includes(item)) environments.push(item);
  }
  let appAppleId: number | undefined;
  const appleIdRaw = env['APPSTORE_APP_APPLE_ID']?.trim();
  if (appleIdRaw) {
    appAppleId = Number(appleIdRaw);
    if (!Number.isSafeInteger(appAppleId) || appAppleId <= 0) {
      throw new ConfigError('APPSTORE_APP_APPLE_ID must be a positive integer');
    }
  }
  if (environments.includes('Production') && appAppleId === undefined) {
    throw new ConfigError(`APPSTORE_APP_APPLE_ID is required when ${name} lists Production`);
  }
  const onlineRaw = env['APPSTORE_ONLINE_CHECKS']?.trim();
  if (onlineRaw !== undefined && onlineRaw !== '' && onlineRaw !== '0' && onlineRaw !== '1') {
    throw new ConfigError('APPSTORE_ONLINE_CHECKS must be 0 or 1');
  }
  return {
    environments,
    bundleId: env['APPSTORE_BUNDLE_ID']?.trim() || DEFAULT_BUNDLE_ID,
    appAppleId,
    onlineChecks: onlineRaw !== '0',
    rootCaFile: env['APPSTORE_ROOT_CA_FILE']?.trim() || DEFAULT_ROOT_CA_FILE,
  };
}

/**
 * Reads and validates the process environment once at startup. Anything the API cannot run
 * without is a ConfigError (the process exits); the Apple and Google providers are optional and
 * answer 503 UPSTREAM_ERROR per request while their variables are missing.
 */
export function loadConfig(env: Env = process.env): Config {
  const databaseUrl = required(env, 'DATABASE_URL');
  const jwtSecret = secret(env, 'AUTH_JWT_SECRET');
  const encryptionSecret = secret(env, 'AUTH_ENCRYPTION_KEY');
  const appstore = appStoreConfig(env);

  const senderRaw = required(env, 'OTP_SENDER');
  if (senderRaw !== 'log' && senderRaw !== 'resend') throw new ConfigError('OTP_SENDER must be log or resend');
  let resendApiKey = '';
  let from = '';
  if (senderRaw === 'resend') {
    resendApiKey = required(env, 'RESEND_API_KEY');
    from = required(env, 'OTP_FROM');
  }

  const publicBaseUrl = (env['PUBLIC_BASE_URL']?.trim() ?? '').replace(/\/+$/, '');

  const appleVars = provider(env, ['APPLE_BUNDLE_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY_PATH']);
  const googleVars = provider(env, ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'PUBLIC_BASE_URL']);

  const port = Number(env['PORT'] ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError('PORT must be a port number');

  return {
    databaseUrl,
    ownerDatabaseUrl: env['OWNER_DATABASE_URL']?.trim() || undefined,
    jwtSecret: Buffer.from(jwtSecret, 'utf8'),
    encryptionSecret,
    appstore,
    devTokens: env['AUTH_DEV_TOKENS'] === '1',
    otp: { sender: senderRaw, resendApiKey, from },
    apple: {
      configured: appleVars.missing.length === 0,
      missing: appleVars.missing,
      bundleId: appleVars.values[0]!,
      teamId: appleVars.values[1]!,
      keyId: appleVars.values[2]!,
      privateKeyPath: appleVars.values[3]!,
    },
    google: {
      configured: googleVars.missing.length === 0,
      missing: googleVars.missing,
      clientId: googleVars.values[0]!,
      clientSecret: googleVars.values[1]!,
      redirectUri: `${publicBaseUrl}/v1/auth/google/callback`,
    },
    publicBaseUrl,
    port,
    host: env['HOST']?.trim() || '127.0.0.1',
    runMigrationsOnStart: env['RUN_MIGRATIONS_ON_START'] === '1',
  };
}
