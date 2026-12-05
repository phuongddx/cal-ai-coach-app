import { Environment, VerificationException } from '@apple/app-store-server-library';

import { loadConfig } from '../config';
import { createTestCa, signedNotification, transactionPayload, type TestCa } from '../testing/appstoreJws';
import { buildAppStoreVerifiers, pickVerifier } from './verifier';

const NOW = Date.now();

describe('App Store verifier on a throwaway CA', () => {
  let ca: TestCa;
  beforeAll(() => {
    ca = createTestCa();
  });
  afterAll(() => ca?.dispose());

  it('accepts a notification and its nested transaction signed by the chain it trusts', async () => {
    const jws = await signedNotification(ca, {
      uuid: 'v-1',
      type: 'SUBSCRIBED',
      signedDate: NOW,
      transaction: transactionPayload({ originalTransactionId: '1', expiresDate: NOW + 1000 }),
    });
    const verifier = ca.verifier();
    const decoded = await verifier.verifyAndDecodeNotification(jws);
    expect(decoded.notificationUUID).toBe('v-1');
    const nested = await verifier.verifyAndDecodeTransaction(decoded.data?.signedTransactionInfo ?? '');
    expect(nested.originalTransactionId).toBe('1');
  });

  it('refuses a JWS signed by an unrelated CA', async () => {
    const jws = await ca.signWithOtherCa({ notificationType: 'TEST', notificationUUID: 'x', signedDate: NOW, data: { environment: 'Sandbox', bundleId: 'com.nextlabs.coachcal' } });
    await expect(ca.verifier().verifyAndDecodeNotification(jws)).rejects.toBeInstanceOf(VerificationException);
  });

  it('refuses a chain of the wrong length', async () => {
    const jws = await ca.sign(transactionPayload({ originalTransactionId: '1' }), { chain: 'short' });
    await expect(ca.verifier().verifyAndDecodeTransaction(jws)).rejects.toBeInstanceOf(VerificationException);
  });

  it('refuses another bundle id and another environment', async () => {
    const other = await ca.sign(transactionPayload({ originalTransactionId: '1', bundleId: 'com.other.app' }));
    await expect(ca.verifier().verifyAndDecodeTransaction(other)).rejects.toBeInstanceOf(VerificationException);
    const sandbox = await ca.sign(transactionPayload({ originalTransactionId: '1' }));
    await expect(ca.verifier(Environment.PRODUCTION, undefined, 42).verifyAndDecodeTransaction(sandbox)).rejects.toBeInstanceOf(
      VerificationException,
    );
  });

  it('refuses a tampered payload', async () => {
    const jws = await ca.sign(transactionPayload({ originalTransactionId: '1' }));
    const [head, body, sig] = jws.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, 'base64url').toString()), productId: 'free_for_all' })).toString('base64url');
    await expect(ca.verifier().verifyAndDecodeTransaction(`${head}.${forged}.${sig}`)).rejects.toBeInstanceOf(VerificationException);
  });
});

describe('the production verifier build', () => {
  const env = {
    DATABASE_URL: 'postgres://u@h/db',
    AUTH_JWT_SECRET: 'j'.repeat(40),
    AUTH_ENCRYPTION_KEY: 'e'.repeat(40),
    OTP_SENDER: 'log',
    APPSTORE_ENVIRONMENT: 'Sandbox',
  };

  it("loads Apple's root from the checked-in file and refuses a JWS from the test CA", async () => {
    const ca = createTestCa();
    try {
      const verifier = buildAppStoreVerifiers(loadConfig(env).appstore).Sandbox!;
      const jws = await ca.sign(transactionPayload({ originalTransactionId: '1' }));
      await expect(verifier.verifyAndDecodeTransaction(jws)).rejects.toBeInstanceOf(VerificationException);
    } finally {
      ca.dispose();
    }
  });

  it('names the variable, not the path, when the root file cannot be read', () => {
    const config = loadConfig({ ...env, APPSTORE_ROOT_CA_FILE: '/nonexistent/root.cer' });
    expect(() => buildAppStoreVerifiers(config.appstore)).toThrow('APPSTORE_ROOT_CA_FILE');
    expect(() => buildAppStoreVerifiers(config.appstore)).not.toThrow(/nonexistent/);
  });

  it('builds one verifier per configured environment', () => {
    const config = loadConfig({ ...env, APPSTORE_ENVIRONMENTS: 'Sandbox,Production', APPSTORE_APP_APPLE_ID: '1234567890' });
    const verifiers = buildAppStoreVerifiers(config.appstore);
    expect(Object.keys(verifiers).sort()).toEqual(['Production', 'Sandbox']);
    expect(Object.keys(buildAppStoreVerifiers(loadConfig(env).appstore))).toEqual(['Sandbox']);
  });
});

describe('choosing the verifier by the payload environment claim', () => {
  let ca: TestCa;
  beforeAll(() => {
    ca = createTestCa();
  });
  afterAll(() => ca?.dispose());

  it('picks by data.environment for a notification and by environment for a transaction', async () => {
    const verifiers = ca.verifiers(['Sandbox', 'Production']);
    const sandboxNote = await signedNotification(ca, { uuid: 'p-1', type: 'TEST', signedDate: NOW, environment: 'Sandbox' });
    const productionNote = await signedNotification(ca, { uuid: 'p-2', type: 'TEST', signedDate: NOW, environment: 'Production' });
    expect(pickVerifier(verifiers, sandboxNote, 'notification')).toBe(verifiers.Sandbox);
    expect(pickVerifier(verifiers, productionNote, 'notification')).toBe(verifiers.Production);
    const sandboxTx = await ca.sign(transactionPayload({ originalTransactionId: '1' }));
    const productionTx = await ca.sign(transactionPayload({ originalTransactionId: '1', environment: 'Production' }));
    expect(pickVerifier(verifiers, sandboxTx, 'transaction')).toBe(verifiers.Sandbox);
    expect(pickVerifier(verifiers, productionTx, 'transaction')).toBe(verifiers.Production);
  });

  it('picks nothing for an environment that is not configured, absent, not a known name, or not a JWS', async () => {
    const sandboxOnly = ca.verifiers(['Sandbox']);
    const productionTx = await ca.sign(transactionPayload({ originalTransactionId: '1', environment: 'Production' }));
    expect(pickVerifier(sandboxOnly, productionTx, 'transaction')).toBeUndefined();
    expect(pickVerifier(ca.verifiers(['Sandbox', 'Production']), await ca.sign({ productId: 'x' }), 'transaction')).toBeUndefined();
    expect(pickVerifier(ca.verifiers(['Sandbox', 'Production']), await ca.sign({ environment: 'Xcode' }), 'transaction')).toBeUndefined();
    expect(pickVerifier(ca.verifiers(['Sandbox', 'Production']), 'garbage', 'notification')).toBeUndefined();
  });

  it('a forged claim only selects a verifier that then refuses the payload', async () => {
    const verifiers = ca.verifiers(['Sandbox', 'Production']);
    // Signed as Sandbox, but the (unverified) claim is edited to Production: the Production verifier refuses it.
    const jws = await ca.sign(transactionPayload({ originalTransactionId: '1' }));
    const [head, body, sig] = jws.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, 'base64url').toString()), environment: 'Production' })).toString('base64url');
    const chosen = pickVerifier(verifiers, `${head}.${forged}.${sig}`, 'transaction');
    expect(chosen).toBe(verifiers.Production);
    await expect(chosen!.verifyAndDecodeTransaction(`${head}.${forged}.${sig}`)).rejects.toBeInstanceOf(VerificationException);
  });
});
