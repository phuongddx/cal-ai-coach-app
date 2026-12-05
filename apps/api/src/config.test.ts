import { ConfigError, loadConfig } from './config';

const base = {
  DATABASE_URL: 'postgres://u:pw-in-url@h/db',
  AUTH_JWT_SECRET: 'j'.repeat(40),
  AUTH_ENCRYPTION_KEY: 'e'.repeat(40),
  APPSTORE_ENVIRONMENT: 'Sandbox',
  OTP_SENDER: 'log',
};

describe('startup configuration', () => {
  it('accepts a complete minimal environment with the social providers unconfigured', () => {
    const config = loadConfig({ ...base });
    expect(config.otp.sender).toBe('log');
    expect(config.apple.configured).toBe(false);
    expect(config.google.configured).toBe(false);
    expect(config.devTokens).toBe(false);
  });

  it.each(['DATABASE_URL', 'AUTH_JWT_SECRET', 'AUTH_ENCRYPTION_KEY', 'APPSTORE_ENVIRONMENT', 'OTP_SENDER'])(
    'a missing %s is a startup error that names the variable',
    (name) => {
      const env: Record<string, string | undefined> = { ...base };
      delete env[name];
      expect(() => loadConfig(env)).toThrow(ConfigError);
      expect(() => loadConfig(env)).toThrow(name);
    },
  );

  it('rejects short secrets without echoing them', () => {
    try {
      loadConfig({ ...base, AUTH_JWT_SECRET: 'tooshort' });
      throw new Error('expected a ConfigError');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).toContain('AUTH_JWT_SECRET');
      expect((error as Error).message).not.toContain('tooshort');
    }
  });

  it('requires the mail variables when OTP_SENDER is resend and rejects unknown senders', () => {
    expect(() => loadConfig({ ...base, OTP_SENDER: 'resend' })).toThrow('RESEND_API_KEY');
    expect(() => loadConfig({ ...base, OTP_SENDER: 'resend', RESEND_API_KEY: 'k' })).toThrow('OTP_FROM');
    expect(loadConfig({ ...base, OTP_SENDER: 'resend', RESEND_API_KEY: 'k', OTP_FROM: 'a@b.c' }).otp.sender).toBe('resend');
    expect(() => loadConfig({ ...base, OTP_SENDER: 'smtp' })).toThrow('OTP_SENDER');
  });

  it('reports a provider with missing variables as unconfigured and names the missing ones', () => {
    const apple = loadConfig({ ...base, APPLE_BUNDLE_ID: 'com.example.app' }).apple;
    expect(apple.configured).toBe(false);
    expect(apple.missing).toEqual(['APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY_PATH']);
    const google = loadConfig({ ...base, GOOGLE_CLIENT_ID: 'id' }).google;
    expect(google.configured).toBe(false);
    expect(google.missing).toEqual(['GOOGLE_CLIENT_SECRET', 'PUBLIC_BASE_URL']);
  });

  it('turns the dev tokens on only for AUTH_DEV_TOKENS=1', () => {
    expect(loadConfig({ ...base, AUTH_DEV_TOKENS: '1' }).devTokens).toBe(true);
    expect(loadConfig({ ...base, AUTH_DEV_TOKENS: 'true' }).devTokens).toBe(false);
  });
  it('reads the App Store settings with the bundle id, online checks and root file defaulted', () => {
    const { appstore } = loadConfig({ ...base });
    expect(appstore.environments).toEqual(['Sandbox']);
    expect(appstore.bundleId).toBe('com.nextlabs.coachcal');
    expect(appstore.onlineChecks).toBe(true);
    expect(appstore.appAppleId).toBeUndefined();
    expect(appstore.rootCaFile).toMatch(/deploy[\\/]apple[\\/]AppleRootCA-G3\.cer$/);
    const custom = loadConfig({
      ...base,
      APPSTORE_BUNDLE_ID: 'com.example.app',
      APPSTORE_ONLINE_CHECKS: '0',
      APPSTORE_ROOT_CA_FILE: '/etc/root.cer',
      APPSTORE_APP_APPLE_ID: '1234567890',
    }).appstore;
    expect(custom).toMatchObject({ bundleId: 'com.example.app', onlineChecks: false, rootCaFile: '/etc/root.cer', appAppleId: 1234567890 });
  });

  it.each(['Xcode', 'LocalTesting', 'sandbox', 'Sandbox,Xcode', 'Sandbox,,Production', 'Sandbox;Production'])(
    'refuses APPSTORE_ENVIRONMENTS %j without echoing it, because the library skips verification in Xcode and LocalTesting',
    (value) => {
      try {
        loadConfig({ ...base, APPSTORE_ENVIRONMENTS: value, APPSTORE_APP_APPLE_ID: '42' });
        throw new Error('expected a ConfigError');
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        expect((error as Error).message).toContain('APPSTORE_ENVIRONMENTS');
        expect((error as Error).message).not.toContain(value);
      }
    },
  );

  it('reads a comma list of environments, trims, drops duplicates, and keeps the singular name as an alias', () => {
    const both = { ...base, APPSTORE_APP_APPLE_ID: '42' };
    expect(loadConfig({ ...both, APPSTORE_ENVIRONMENTS: 'Sandbox, Production' }).appstore.environments).toEqual(['Sandbox', 'Production']);
    expect(loadConfig({ ...both, APPSTORE_ENVIRONMENTS: 'Production,Sandbox,Production' }).appstore.environments).toEqual(['Production', 'Sandbox']);
    expect(loadConfig({ ...both, APPSTORE_ENVIRONMENT: 'Production' }).appstore.environments).toEqual(['Production']);
    expect(loadConfig(base).appstore.environments).toEqual(['Sandbox']);
    // The plural wins when both are set.
    expect(loadConfig({ ...both, APPSTORE_ENVIRONMENTS: 'Sandbox', APPSTORE_ENVIRONMENT: 'Production' }).appstore.environments).toEqual(['Sandbox']);
  });

  it('refuses the singular alias with an unknown environment, naming that variable', () => {
    expect(() => loadConfig({ ...base, APPSTORE_ENVIRONMENT: 'Xcode' })).toThrow('APPSTORE_ENVIRONMENT must');
  });

  it('requires the App Store Connect Apple ID in Production and a valid one when given', () => {
    expect(() => loadConfig({ ...base, APPSTORE_ENVIRONMENT: 'Production' })).toThrow('APPSTORE_APP_APPLE_ID');
    expect(() => loadConfig({ ...base, APPSTORE_ENVIRONMENTS: 'Sandbox,Production' })).toThrow('APPSTORE_APP_APPLE_ID');
    expect(loadConfig({ ...base, APPSTORE_ENVIRONMENT: 'Production', APPSTORE_APP_APPLE_ID: '42' }).appstore.environments).toEqual(['Production']);
    expect(() => loadConfig({ ...base, APPSTORE_APP_APPLE_ID: 'abc' })).toThrow('APPSTORE_APP_APPLE_ID');
    expect(() => loadConfig({ ...base, APPSTORE_APP_APPLE_ID: '-1' })).toThrow('APPSTORE_APP_APPLE_ID');
  });

  it('accepts only 0 or 1 for APPSTORE_ONLINE_CHECKS', () => {
    expect(loadConfig({ ...base, APPSTORE_ONLINE_CHECKS: '1' }).appstore.onlineChecks).toBe(true);
    expect(() => loadConfig({ ...base, APPSTORE_ONLINE_CHECKS: 'no' })).toThrow('APPSTORE_ONLINE_CHECKS');
  });
});
