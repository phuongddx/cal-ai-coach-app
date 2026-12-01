/**
 * One API, Sandbox and Production: each route picks the verifier by the payload's own environment
 * claim. TestFlight and App Review buy in the Sandbox, the store in Production.
 */
import { VerificationException, VerificationStatus, type SignedDataVerifier } from '@apple/app-store-server-library';

import { createTestCa, signedNotification, transactionPayload, type TestCa } from '../testing/appstoreJws';
import { describeSql, type Harness } from '../testing/sqlHarness';

const DAY = 86_400_000;
let ca: TestCa;
beforeAll(() => {
  ca = createTestCa();
});
afterAll(() => ca?.dispose());

const entitlementRow = (h: Harness, oti: string) =>
  h.owner<{ active: boolean; user_id: string | null }[]>`SELECT active, user_id FROM public.entitlements WHERE app_user_id = ${oti}`;

describeSql(
  'App Store environments: Sandbox and Production configured',
  (harness) => {
    const track = (h: Harness) => {
      const oti = `oti-${crypto.randomUUID()}`;
      h.trackTransaction(oti);
      return oti;
    };
    const eventId = (h: Harness) => {
      const id = `n-${crypto.randomUUID()}`;
      h.trackEvent(id);
      return id;
    };

    it('the webhook accepts a Sandbox notification and a Production notification', async () => {
      const h = harness();
      const now = Date.now();
      for (const environment of ['Sandbox', 'Production'] as const) {
        const oti = track(h);
        const { userId } = await h.newUser();
        const res = await h.post('/webhooks/appstore', {
          signedPayload: await signedNotification(ca, {
            uuid: eventId(h),
            type: 'SUBSCRIBED',
            signedDate: now,
            environment,
            transaction: transactionPayload({ originalTransactionId: oti, environment, expiresDate: now + DAY, appAccountToken: userId }),
          }),
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ received: true, applied: true });
        expect(await entitlementRow(h, oti)).toEqual([{ active: true, user_id: userId }]);
      }
    });

    it('the webhook refuses a notification whose nested transaction is from the other environment', async () => {
      const h = harness();
      const now = Date.now();
      const oti = track(h);
      const res = await h.post('/webhooks/appstore', {
        signedPayload: await signedNotification(ca, {
          uuid: eventId(h),
          type: 'SUBSCRIBED',
          signedDate: now,
          environment: 'Production',
          transaction: transactionPayload({ originalTransactionId: oti, environment: 'Sandbox', expiresDate: now + DAY }),
        }),
      });
      expect(res.status).toBe(401);
      expect(await entitlementRow(h, oti)).toHaveLength(0);
    });

    it('the webhook refuses a notification without an environment or with an unknown one', async () => {
      const h = harness();
      const base = { notificationType: 'TEST', notificationUUID: eventId(h), signedDate: Date.now(), version: '2.0' };
      for (const data of [{ bundleId: 'com.nextlabs.coachcal' }, { environment: 'Xcode', bundleId: 'com.nextlabs.coachcal' }, undefined]) {
        const res = await h.post('/webhooks/appstore', { signedPayload: await ca.sign({ ...base, ...(data ? { data } : {}) }) });
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: { code: 'UNAUTHORIZED', details: ['signedPayload'] } });
      }
    });

    it('verify accepts a Sandbox transaction and a Production transaction of the caller', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      for (const environment of ['Sandbox', 'Production'] as const) {
        const oti = track(h);
        const res = await h.post(
          '/v1/billing/verify',
          { signedTransaction: await ca.sign(transactionPayload({ originalTransactionId: oti, environment, expiresDate: Date.now() + DAY, appAccountToken: userId })) },
          token,
        );
        expect(res.status).toBe(200);
        expect(((await res.json()) as { entitlement: { tier: string } }).entitlement.tier).toBe('premium');
        expect(await entitlementRow(h, oti)).toEqual([{ active: true, user_id: userId }]);
      }
    });

    it('verify answers 400 for a transaction without an environment or with an unknown one', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const oti = track(h);
      const { environment: _drop, ...noEnvironment } = transactionPayload({ originalTransactionId: oti, appAccountToken: userId });
      for (const payload of [noEnvironment, { ...noEnvironment, environment: 'Xcode' }, { ...noEnvironment, environment: 'LocalTesting' }]) {
        const res = await h.post('/v1/billing/verify', { signedTransaction: await ca.sign(payload) }, token);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: { code: 'VALIDATION_ERROR', details: ['signedTransaction'] } });
      }
      expect(await entitlementRow(h, oti)).toHaveLength(0);
    });
  },
  () => ({ verifiers: ca.verifiers(['Sandbox', 'Production']) }),
);

describeSql(
  'App Store environments: Sandbox only configured',
  (harness) => {
    it('the webhook answers 401 for a Production notification', async () => {
      const h = harness();
      const id = `n-${crypto.randomUUID()}`;
      h.trackEvent(id);
      const res = await h.post('/webhooks/appstore', {
        signedPayload: await signedNotification(ca, { uuid: id, type: 'TEST', signedDate: Date.now(), environment: 'Production' }),
      });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: { code: 'UNAUTHORIZED', details: ['signedPayload'] } });
      expect(await h.owner`SELECT 1 FROM public.webhook_events WHERE event_id = ${id}`).toHaveLength(0);
    });

    it('verify answers 400 for a Production transaction and writes nothing', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const oti = `oti-${crypto.randomUUID()}`;
      h.trackTransaction(oti);
      const res = await h.post(
        '/v1/billing/verify',
        { signedTransaction: await ca.sign(transactionPayload({ originalTransactionId: oti, environment: 'Production', appAccountToken: userId })) },
        token,
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'VALIDATION_ERROR', details: ['signedTransaction'] } });
      expect(await entitlementRow(h, oti)).toHaveLength(0);
    });
  },
  () => ({ verifiers: ca.verifiers(['Sandbox']) }),
);

describeSql(
  'App Store verification that cannot reach Apple',
  (harness) => {
    it('the webhook answers 502 UPSTREAM_ERROR so Apple retries', async () => {
      const h = harness();
      const res = await h.post('/webhooks/appstore', {
        signedPayload: await signedNotification(ca, { uuid: `n-${crypto.randomUUID()}`, type: 'TEST', signedDate: Date.now() }),
      });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: { code: 'UPSTREAM_ERROR' } });
    });

    it('verify answers 502 UPSTREAM_ERROR', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const res = await h.post(
        '/v1/billing/verify',
        { signedTransaction: await ca.sign(transactionPayload({ originalTransactionId: 'unreachable', appAccountToken: userId })) },
        token,
      );
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: { code: 'UPSTREAM_ERROR' } });
    });
  },
  () => ({
    verifiers: {
      Sandbox: {
        verifyAndDecodeNotification: async () => {
          throw new VerificationException(VerificationStatus.RETRYABLE_VERIFICATION_FAILURE);
        },
        verifyAndDecodeTransaction: async () => {
          throw new VerificationException(VerificationStatus.RETRYABLE_VERIFICATION_FAILURE);
        },
      } as unknown as SignedDataVerifier,
    },
  }),
);
