import { BillingVerifyResponseSchema } from '@coachcal/api-contract';

import { getEntitlementState } from '../entitlement';
import { createTestCa, signedNotification, transactionPayload, type TestCa } from '../testing/appstoreJws';
import { describeSql, type Harness } from '../testing/sqlHarness';

const DAY = 86_400_000;
let ca: TestCa;
beforeAll(() => {
  ca = createTestCa();
});
afterAll(() => ca?.dispose());

describeSql(
  'POST /v1/billing/verify (SQL-backed, throwaway CA)',
  (harness) => {
    const oti = (h: Harness) => {
      const id = `oti-${crypto.randomUUID()}`;
      h.trackTransaction(id);
      return id;
    };
    const verify = (h: Harness, signedTransaction: string, token?: string) =>
      h.post('/v1/billing/verify', { signedTransaction }, token);

    it('answers 401 without a token, before looking at the body', async () => {
      const h = harness();
      const res = await h.post('/v1/billing/verify', {});
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: { code: 'UNAUTHORIZED' } });
    });

    it('answers 400 for a body that is not the request schema', async () => {
      const h = harness();
      const { token } = await h.newUser();
      expect((await h.post('/v1/billing/verify', {}, token)).status).toBe(400);
      expect((await h.post('/v1/billing/verify', 'nope', token)).status).toBe(400);
      expect((await h.post('/v1/billing/verify', { signedTransaction: 'x', extra: 1 }, token)).status).toBe(400);
    });

    it('answers 400 with signedTransaction in the details for garbage, a foreign CA and the wrong bundle', async () => {
      const h = harness();
      const { token } = await h.newUser();
      const payload = transactionPayload({ originalTransactionId: oti(h) });
      for (const jws of ['garbage', await ca.signWithOtherCa(payload), await ca.sign({ ...payload, bundleId: 'com.other.app' })]) {
        const res = await verify(h, jws, token);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: { code: 'VALIDATION_ERROR', details: ['signedTransaction'] } });
      }
    });

    it('answers 400 for a verified transaction that is not an auto-renewable subscription', async () => {
      const h = harness();
      const { token } = await h.newUser();
      const jws = await ca.sign(transactionPayload({ originalTransactionId: oti(h), type: 'Consumable' }));
      const res = await verify(h, jws, token);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'VALIDATION_ERROR', details: ['signedTransaction'] } });
    });

    it('answers 400 with appAccountToken in the details when the purchase carries no token, a malformed one or another user\'s, and writes nothing', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const other = await h.newUser();
      const id = oti(h);
      const expiresDate = Date.now() + DAY;
      for (const appAccountToken of [undefined, 'not-a-uuid', other.userId]) {
        const jws = await ca.sign(transactionPayload({ originalTransactionId: id, expiresDate, ...(appAccountToken ? { appAccountToken } : {}) }));
        const res = await verify(h, jws, token);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: { code: 'VALIDATION_ERROR', details: ['appAccountToken'] } });
      }
      expect(await h.owner`SELECT 1 FROM public.entitlements WHERE app_user_id = ${id}`).toHaveLength(0);
      expect(userId).not.toBe(other.userId);
    });

    it('compares the account token as a UUID without regard to case', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const id = oti(h);
      const res = await verify(h, await ca.sign(transactionPayload({ originalTransactionId: id, expiresDate: Date.now() + DAY, appAccountToken: userId.toUpperCase() })), token);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { entitlement: { tier: string } }).entitlement.tier).toBe('premium');
    });

    it('binds an active subscription to the caller and answers the premium entitlement', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const id = oti(h);
      const expiresDate = Date.now() + 30 * DAY;
      const res = await verify(h, await ca.sign(transactionPayload({ originalTransactionId: id, expiresDate, appAccountToken: userId })), token);
      expect(res.status).toBe(200);
      const body = BillingVerifyResponseSchema.parse(await res.json());
      // get_entitlement prints the instant in the database session's offset: compare instants.
      expect(body.entitlement).toMatchObject({ tier: 'premium', active: true });
      expect(new Date(body.entitlement.expiresAt ?? '').getTime()).toBe(expiresDate);
      const [row] = await h.owner<{ user_id: string; active: boolean }[]>`SELECT user_id, active FROM public.entitlements WHERE app_user_id = ${id}`;
      expect(row).toEqual({ user_id: userId, active: true });
      expect((await h.db.withUser(userId, (query) => getEntitlementState(query))).tier).toBe('premium');
    });

    it('an expired or revoked transaction binds but answers the free tier', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const expired = await verify(h, await ca.sign(transactionPayload({ originalTransactionId: oti(h), expiresDate: Date.now() - DAY, appAccountToken: userId })), token);
      expect((await expired.json())).toEqual({ entitlement: { tier: 'free', active: false, expiresAt: null } });
      const revoked = await verify(
        h,
        await ca.sign(transactionPayload({ originalTransactionId: oti(h), expiresDate: Date.now() + DAY, revocationDate: Date.now() - 1000, appAccountToken: userId })),
        token,
      );
      expect((await revoked.json())).toEqual({ entitlement: { tier: 'free', active: false, expiresAt: null } });
    });

    it('a restore of the same transaction is idempotent', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const jws = await ca.sign(transactionPayload({ originalTransactionId: oti(h), expiresDate: Date.now() + DAY, appAccountToken: userId }));
      const first = await (await verify(h, jws, token)).json();
      const second = await (await verify(h, jws, token)).json();
      expect(second).toEqual(first);
    });

    it('an older signed transaction never undoes a newer notification, but still binds the caller', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const id = oti(h);
      const now = Date.now();
      await h.post(
        '/webhooks/appstore',
        {
          signedPayload: await signedNotification(ca, {
            uuid: (() => { const n = `n-${crypto.randomUUID()}`; h.trackEvent(n); return n; })(),
            type: 'REFUND',
            signedDate: now,
            transaction: transactionPayload({ originalTransactionId: id, expiresDate: now + DAY, revocationDate: now - 10 }),
          }),
        },
      );
      const res = await verify(h, await ca.sign(transactionPayload({ originalTransactionId: id, expiresDate: now + DAY, signedDate: now - 60_000, appAccountToken: userId })), token);
      expect((await res.json())).toEqual({ entitlement: { tier: 'free', active: false, expiresAt: null } });
      const [row] = await h.owner<{ user_id: string; active: boolean }[]>`SELECT user_id, active FROM public.entitlements WHERE app_user_id = ${id}`;
      expect(row).toEqual({ user_id: userId, active: false });
    });

    it('the webhook of a subscription first seen without an account token reaches the user the app bound', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const id = oti(h);
      const now = Date.now();
      await verify(h, await ca.sign(transactionPayload({ originalTransactionId: id, expiresDate: now + DAY, signedDate: now - 1000, appAccountToken: userId })), token);
      await h.post('/webhooks/appstore', {
        signedPayload: await signedNotification(ca, {
          uuid: (() => { const n = `n-${crypto.randomUUID()}`; h.trackEvent(n); return n; })(),
          type: 'DID_RENEW',
          signedDate: now,
          transaction: transactionPayload({ originalTransactionId: id, expiresDate: now + 2 * DAY }),
        }),
      });
      const [row] = await h.owner<{ user_id: string; active: boolean }[]>`SELECT user_id, active FROM public.entitlements WHERE app_user_id = ${id}`;
      expect(row).toEqual({ user_id: userId, active: true });
    });
  },
  () => ({ verifiers: ca.verifiers(['Sandbox']) }),
);
