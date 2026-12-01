import { getEntitlementState } from '../entitlement';
import { createTestCa, renewalInfoPayload, signedNotification, transactionPayload, type TestCa } from '../testing/appstoreJws';
import { describeSql, type Harness } from '../testing/sqlHarness';

const DAY = 86_400_000;
let ca: TestCa;
beforeAll(() => {
  ca = createTestCa();
});
afterAll(() => ca?.dispose());

interface Row {
  active: boolean;
  user_id: string | null;
  product_id: string;
  entitlement_id: string;
  expires_at: Date | null;
  last_event_ms: string;
}

async function rows(h: Harness, oti: string): Promise<Row[]> {
  return h.owner<Row[]>`
    SELECT active, user_id, product_id, entitlement_id, expires_at, last_event_ms::text
      FROM public.entitlements WHERE app_user_id = ${oti} ORDER BY entitlement_id`;
}

async function ledger(h: Harness, uuid: string): Promise<number> {
  const [row] = await h.owner<{ n: number }[]>`SELECT count(*)::int AS n FROM public.webhook_events WHERE event_id = ${uuid}`;
  return row?.n ?? 0;
}

describeSql(
  'POST /webhooks/appstore (SQL-backed, throwaway CA)',
  (harness) => {
    let seq = 0;
    const fresh = (h: Harness) => {
      seq += 1;
      const oti = `oti-${crypto.randomUUID()}`;
      h.trackTransaction(oti);
      return { oti, uuid: () => { const id = `n-${crypto.randomUUID()}`; h.trackEvent(id); return id; }, n: seq };
    };
    const send = (h: Harness, jws: string) => h.post('/webhooks/appstore', { signedPayload: jws });

    it('answers 400 for a body that is not JSON, not the envelope, or carries an extra key', async () => {
      const h = harness();
      expect((await h.post('/webhooks/appstore', 'not json')).status).toBe(400);
      expect((await h.post('/webhooks/appstore', {})).status).toBe(400);
      expect((await h.post('/webhooks/appstore', { signedPayload: '' })).status).toBe(400);
      const extra = await h.post('/webhooks/appstore', { signedPayload: 'x', extra: 1 });
      expect(extra.status).toBe(400);
      expect(await extra.json()).toEqual({ error: { code: 'VALIDATION_ERROR', details: ['Unrecognized key: "extra"'] } });
    });

    it('answers 401 with the uniform envelope for garbage, a foreign CA, the wrong bundle and the wrong environment', async () => {
      const h = harness();
      const { uuid } = fresh(h);
      const note = { uuid: uuid(), type: 'SUBSCRIBED', signedDate: Date.now() };
      const bad = [
        'x',
        'a.b.c',
        await ca.signWithOtherCa({ notificationType: 'TEST', notificationUUID: 'f', signedDate: 1, data: { environment: 'Sandbox', bundleId: 'com.nextlabs.coachcal' } }),
        await signedNotification(ca, { ...note, bundleId: 'com.other.app' }),
        await signedNotification(ca, { ...note, environment: 'Production' }),
      ];
      for (const jws of bad) {
        const res = await send(h, jws);
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: { code: 'UNAUTHORIZED', details: ['signedPayload'] } });
      }
      expect(await ledger(h, note.uuid)).toBe(0);
    });

    it('a SUBSCRIBED notification grants the entitlement of the user in appAccountToken', async () => {
      const h = harness();
      const { oti, uuid } = fresh(h);
      const { userId } = await h.newUser();
      const id = uuid();
      const now = Date.now();
      const res = await send(
        h,
        await signedNotification(ca, {
          uuid: id,
          type: 'SUBSCRIBED',
          subtype: 'INITIAL_BUY',
          signedDate: now,
          transaction: transactionPayload({ originalTransactionId: oti, expiresDate: now + 30 * DAY, appAccountToken: userId }),
        }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ received: true, applied: true });
      const [row] = await rows(h, oti);
      expect(row).toMatchObject({ active: true, user_id: userId, product_id: 'coachcal_pro_monthly', entitlement_id: 'coachcal_pro_monthly' });
      expect(row?.last_event_ms).toBe(String(now));
      const state = await h.db.withUser(userId, (query) => getEntitlementState(query));
      expect(state).toMatchObject({ tier: 'premium', active: true });
      expect(await ledger(h, id)).toBe(1);
    });

    it('the same notificationUUID is applied once: the second delivery answers applied false', async () => {
      const h = harness();
      const { oti, uuid } = fresh(h);
      const { userId } = await h.newUser();
      const now = Date.now();
      const jws = await signedNotification(ca, {
        uuid: uuid(),
        type: 'DID_RENEW',
        signedDate: now,
        transaction: transactionPayload({ originalTransactionId: oti, expiresDate: now + DAY, appAccountToken: userId }),
      });
      expect(await (await send(h, jws)).json()).toEqual({ received: true, applied: true });
      expect(await (await send(h, jws)).json()).toEqual({ received: true, applied: false });
      expect(await rows(h, oti)).toHaveLength(1);
    });

    it('an older notification delivered after a newer one never overwrites it', async () => {
      const h = harness();
      const { oti, uuid } = fresh(h);
      const { userId } = await h.newUser();
      const now = Date.now();
      const tx = (extra = {}) => transactionPayload({ originalTransactionId: oti, expiresDate: now + 30 * DAY, appAccountToken: userId, ...extra });
      const renew = await signedNotification(ca, { uuid: uuid(), type: 'DID_RENEW', signedDate: now, transaction: tx() });
      const oldExpired = await signedNotification(ca, { uuid: uuid(), type: 'EXPIRED', subtype: 'VOLUNTARY', signedDate: now - 5000, transaction: tx() });
      expect((await (await send(h, renew)).json())).toEqual({ received: true, applied: true });
      const stale = await send(h, oldExpired);
      expect(stale.status).toBe(200);
      expect(await stale.json()).toEqual({ received: true, applied: false });
      expect((await rows(h, oti))[0]).toMatchObject({ active: true });
    });

    it('a newer EXPIRED revokes and keeps the stored expiry; a later REFUND_REVERSED grants again', async () => {
      const h = harness();
      const { oti, uuid } = fresh(h);
      const { userId } = await h.newUser();
      const now = Date.now();
      const expiresDate = now + 10 * DAY;
      const tx = () => transactionPayload({ originalTransactionId: oti, expiresDate, appAccountToken: userId });
      await send(h, await signedNotification(ca, { uuid: uuid(), type: 'SUBSCRIBED', signedDate: now, transaction: tx() }));
      await send(h, await signedNotification(ca, { uuid: uuid(), type: 'REFUND', signedDate: now + 1000, transaction: transactionPayload({ originalTransactionId: oti, expiresDate, appAccountToken: userId, revocationDate: now + 900 }) }));
      const [revoked] = await rows(h, oti);
      expect(revoked).toMatchObject({ active: false });
      expect(revoked?.expires_at?.getTime()).toBe(new Date(expiresDate).getTime());
      expect((await h.db.withUser(userId, (query) => getEntitlementState(query))).active).toBe(false);
      await send(h, await signedNotification(ca, { uuid: uuid(), type: 'REFUND_REVERSED', signedDate: now + 2000, transaction: tx() }));
      expect((await rows(h, oti))[0]).toMatchObject({ active: true });
    });

    it('an upgrade moves the subscription to the new product and leaves the old row inactive', async () => {
      const h = harness();
      const { oti, uuid } = fresh(h);
      const { userId } = await h.newUser();
      const now = Date.now();
      const tx = (productId: string) => transactionPayload({ originalTransactionId: oti, productId, expiresDate: now + 30 * DAY, appAccountToken: userId });
      await send(h, await signedNotification(ca, { uuid: uuid(), type: 'SUBSCRIBED', signedDate: now, transaction: tx('coachcal_pro_monthly') }));
      await send(h, await signedNotification(ca, { uuid: uuid(), type: 'DID_CHANGE_RENEWAL_PREF', subtype: 'UPGRADE', signedDate: now + 500, transaction: tx('coachcal_pro_yearly') }));
      await send(h, await signedNotification(ca, { uuid: uuid(), type: 'OFFER_REDEEMED', subtype: 'UPGRADE', signedDate: now + 1000, transaction: tx('coachcal_pro_yearly') }));
      const all = await rows(h, oti);
      expect(all.map((r) => [r.entitlement_id, r.active])).toEqual([
        ['coachcal_pro_monthly', false],
        ['coachcal_pro_yearly', true],
      ]);
      expect((await h.db.withUser(userId, (query) => getEntitlementState(query))).tier).toBe('premium');
    });

    describe('DID_FAIL_TO_RENEW keeps access until the end of the period', () => {
      const entitlementOf = (h: Harness, userId: string) => h.db.withUser(userId, (query) => getEntitlementState(query));

      it('keeps the entitlement active to the transaction expiry when no renewal info comes', async () => {
        const h = harness();
        const { oti, uuid } = fresh(h);
        const { userId } = await h.newUser();
        const now = Date.now();
        const expiresDate = now + 3 * DAY;
        const tx = () => transactionPayload({ originalTransactionId: oti, expiresDate, appAccountToken: userId });
        await send(h, await signedNotification(ca, { uuid: uuid(), type: 'SUBSCRIBED', signedDate: now, transaction: tx() }));
        const res = await send(h, await signedNotification(ca, { uuid: uuid(), type: 'DID_FAIL_TO_RENEW', signedDate: now + 1000, transaction: tx() }));
        expect(await res.json()).toEqual({ received: true, applied: true });
        const [row] = await rows(h, oti);
        expect(row).toMatchObject({ active: true });
        expect(row?.expires_at?.getTime()).toBe(expiresDate);
        expect((await entitlementOf(h, userId)).tier).toBe('premium');
      });

      it('extends access to a later gracePeriodExpiresDate from the verified renewal info', async () => {
        const h = harness();
        const { oti, uuid } = fresh(h);
        const { userId } = await h.newUser();
        const now = Date.now();
        const grace = now + 16 * DAY;
        await send(
          h,
          await signedNotification(ca, {
            uuid: uuid(),
            type: 'DID_FAIL_TO_RENEW',
            subtype: 'GRACE_PERIOD',
            signedDate: now,
            transaction: transactionPayload({ originalTransactionId: oti, expiresDate: now + DAY, appAccountToken: userId }),
            renewal: renewalInfoPayload({ gracePeriodExpiresDate: grace }),
          }),
        );
        const [row] = await rows(h, oti);
        expect(row).toMatchObject({ active: true, user_id: userId });
        expect(row?.expires_at?.getTime()).toBe(grace);
      });

      it('falls back to the transaction expiry (never a 500) when the renewal info does not verify', async () => {
        const h = harness();
        const { oti, uuid } = fresh(h);
        const { userId } = await h.newUser();
        const now = Date.now();
        const res = await send(
          h,
          await signedNotification(ca, {
            uuid: uuid(),
            type: 'DID_FAIL_TO_RENEW',
            subtype: 'GRACE_PERIOD',
            signedDate: now,
            transaction: transactionPayload({ originalTransactionId: oti, expiresDate: now + DAY, appAccountToken: userId }),
            renewal: renewalInfoPayload({ gracePeriodExpiresDate: now + 16 * DAY }),
            renewalFromOtherCa: true,
          }),
        );
        expect(res.status).toBe(200);
        const [row] = await rows(h, oti);
        expect(row).toMatchObject({ active: true });
        expect(row?.expires_at?.getTime()).toBe(now + DAY);
      });

      it('GRACE_PERIOD_EXPIRED revokes, as a notification type and as the subtype of DID_FAIL_TO_RENEW', async () => {
        const h = harness();
        const { oti, uuid } = fresh(h);
        const { userId } = await h.newUser();
        const now = Date.now();
        const tx = () => transactionPayload({ originalTransactionId: oti, expiresDate: now + DAY, appAccountToken: userId });
        await send(h, await signedNotification(ca, { uuid: uuid(), type: 'DID_FAIL_TO_RENEW', subtype: 'GRACE_PERIOD', signedDate: now, transaction: tx() }));
        expect((await rows(h, oti))[0]).toMatchObject({ active: true });
        await send(h, await signedNotification(ca, { uuid: uuid(), type: 'GRACE_PERIOD_EXPIRED', signedDate: now + 1000, transaction: tx() }));
        expect((await rows(h, oti))[0]).toMatchObject({ active: false });
        await send(h, await signedNotification(ca, { uuid: uuid(), type: 'DID_RENEW', subtype: 'BILLING_RECOVERY', signedDate: now + 2000, transaction: tx() }));
        expect((await rows(h, oti))[0]).toMatchObject({ active: true });
        await send(h, await signedNotification(ca, { uuid: uuid(), type: 'DID_FAIL_TO_RENEW', subtype: 'GRACE_PERIOD_EXPIRED', signedDate: now + 3000, transaction: tx() }));
        expect((await rows(h, oti))[0]).toMatchObject({ active: false });
        expect((await entitlementOf(h, userId)).active).toBe(false);
      });

      it('EXPIRED after a failed renewal ends access', async () => {
        const h = harness();
        const { oti, uuid } = fresh(h);
        const { userId } = await h.newUser();
        const now = Date.now();
        const tx = () => transactionPayload({ originalTransactionId: oti, expiresDate: now + DAY, appAccountToken: userId });
        await send(h, await signedNotification(ca, { uuid: uuid(), type: 'DID_FAIL_TO_RENEW', signedDate: now, transaction: tx() }));
        await send(h, await signedNotification(ca, { uuid: uuid(), type: 'EXPIRED', subtype: 'BILLING_RETRY', signedDate: now + 1000, transaction: tx() }));
        expect((await rows(h, oti))[0]).toMatchObject({ active: false });
      });
    });

    it('a ledger-only notification is recorded and changes nothing', async () => {
      const h = harness();
      const { oti, uuid } = fresh(h);
      const id = uuid();
      const res = await send(
        h,
        await signedNotification(ca, {
          uuid: id,
          type: 'DID_CHANGE_RENEWAL_STATUS',
          subtype: 'AUTO_RENEW_DISABLED',
          signedDate: Date.now(),
          transaction: transactionPayload({ originalTransactionId: oti }),
        }),
      );
      expect(await res.json()).toEqual({ received: true, applied: false });
      expect(await ledger(h, id)).toBe(1);
      expect(await rows(h, oti)).toHaveLength(0);
    });

    it('a TEST notification without data or transaction is recorded', async () => {
      const h = harness();
      const { uuid } = fresh(h);
      const id = uuid();
      const jws = await ca.sign({ notificationType: 'TEST', notificationUUID: id, signedDate: Date.now(), version: '2.0', data: { environment: 'Sandbox', bundleId: 'com.nextlabs.coachcal' } });
      expect(await (await send(h, jws)).json()).toEqual({ received: true, applied: false });
      expect(await ledger(h, id)).toBe(1);
    });

    it('a notification without an account token keeps no user, and a later one without a token keeps the user it had', async () => {
      const h = harness();
      const { oti, uuid } = fresh(h);
      const { userId } = await h.newUser();
      const now = Date.now();
      await send(h, await signedNotification(ca, { uuid: uuid(), type: 'SUBSCRIBED', signedDate: now, transaction: transactionPayload({ originalTransactionId: oti, expiresDate: now + DAY }) }));
      expect((await rows(h, oti))[0]?.user_id).toBeNull();
      await h.owner`UPDATE public.entitlements SET user_id = ${userId}::uuid WHERE app_user_id = ${oti}`;
      await send(h, await signedNotification(ca, { uuid: uuid(), type: 'DID_RENEW', signedDate: now + 1000, transaction: transactionPayload({ originalTransactionId: oti, expiresDate: now + 2 * DAY }) }));
      expect((await rows(h, oti))[0]).toMatchObject({ user_id: userId, active: true });
    });

    it('concurrent deliveries in any order end on the newest state with every notification in the ledger', async () => {
      const h = harness();
      const { oti, uuid } = fresh(h);
      const { userId } = await h.newUser();
      const now = Date.now();
      const tx = () => transactionPayload({ originalTransactionId: oti, expiresDate: now + 30 * DAY, appAccountToken: userId });
      const ids = [uuid(), uuid(), uuid(), uuid()];
      const jwsList = [
        await signedNotification(ca, { uuid: ids[0]!, type: 'EXPIRED', subtype: 'VOLUNTARY', signedDate: now + 3000, transaction: tx() }),
        await signedNotification(ca, { uuid: ids[1]!, type: 'DID_RENEW', signedDate: now + 1000, transaction: tx() }),
        await signedNotification(ca, { uuid: ids[2]!, type: 'SUBSCRIBED', signedDate: now, transaction: tx() }),
        await signedNotification(ca, { uuid: ids[3]!, type: 'DID_RENEW', signedDate: now + 2000, transaction: tx() }),
      ];
      const results = await Promise.all(jwsList.map((jws) => send(h, jws)));
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      const [row] = await rows(h, oti);
      expect(row?.last_event_ms).toBe(String(now + 3000));
      expect(row?.active).toBe(false);
      for (const id of ids) expect(await ledger(h, id)).toBe(1);
    });

    it('a signed payload the database rejects answers 500 INTERNAL and leaves no ledger row', async () => {
      const h = harness();
      const { uuid } = fresh(h);
      const id = uuid();
      const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const res = await send(
          h,
          await signedNotification(ca, {
            uuid: id,
            type: 'SUBSCRIBED',
            signedDate: Date.now(),
            transaction: transactionPayload({ originalTransactionId: 'x'.repeat(300), expiresDate: Date.now() + DAY }),
          }),
        );
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: { code: 'INTERNAL' } });
        expect(await ledger(h, id)).toBe(0);
      } finally {
        spy.mockRestore();
      }
    });
  },
  () => ({ verifiers: ca.verifiers(['Sandbox']) }),
);
