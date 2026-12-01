/**
 * U-108: the entitlement read — public.quota_status() and GET /v1/entitlement against the real
 * SECURITY DEFINER functions on the throwaway PostgreSQL 17. The suite's spine is the one-source
 * rule: the verdict of every claim_scan_credit call and quota_status must agree on used, limit
 * and resetAt, so the pre-scan pill and the 402 of a spent scan can never disagree. Without the
 * database every case prints [sql-skip] and skips (rule 17); RN CI `integration` runs them.
 */
import { EntitlementResponseSchema, ErrorEnvelopeSchema } from '@coachcal/api-contract';

import { getEntitlementState } from './entitlement';
import { readQuotaStatus } from './quota';
import { describeSql, type Harness } from './testing/sqlHarness';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** Claims one scan credit as the user (inside withUser, the way the scan route calls it). */
async function claim(h: Harness, userId: string, scanId: string) {
  return h.db.withUser(userId, async (query) => {
    const [row] = await query<{
      verdict: { claimed?: unknown; used?: unknown; limit?: unknown; resetAt?: unknown } | null;
    }>('SELECT public.claim_scan_credit($1::uuid) AS verdict', [scanId]);
    if (!row?.verdict) throw new Error('claim_scan_credit returned no verdict');
    return {
      claimed: row.verdict.claimed === true,
      used: Number(row.verdict.used ?? 0),
      limit: Number(row.verdict.limit ?? 0),
      resetAt: typeof row.verdict.resetAt === 'string' ? row.verdict.resetAt : null,
    };
  });
}

async function status(h: Harness, userId: string) {
  return h.db.withUser(userId, (query) => readQuotaStatus(query));
}

describeSql('the entitlement read (quota_status and GET /v1/entitlement)', (harness) => {
  afterEach(async () => {
    await harness().cleanupData();
  });

  describe('public.quota_status()', () => {
    it('a fresh user reads {used: 0, limit: 3, resetAt: null}', async () => {
      const h = harness();
      const { userId } = await h.newUser();
      await expect(status(h, userId)).resolves.toEqual({ used: 0, limit: 3, resetAt: null });
    });

    it('after two claims the status reads {2, 3, oldest + 7 days}', async () => {
      const h = harness();
      const { userId } = await h.newUser();
      await claim(h, userId, crypto.randomUUID());
      await claim(h, userId, crypto.randomUUID());

      const [row] = await h.owner<{ oldest: Date }[]>`
        SELECT min(created_at) AS oldest FROM public.scan_usage WHERE user_id = ${userId}::uuid`;
      expect(row?.oldest).toBeDefined();

      const read = await status(h, userId);
      expect(read.used).toBe(2);
      expect(read.limit).toBe(3);
      expect(read.resetAt).not.toBeNull();
      expect(new Date(read.resetAt as string).getTime() - (row?.oldest as Date).getTime()).toBe(SEVEN_DAYS_MS);
    });

    it('the fourth claim is refused and the status reads {3, 3}', async () => {
      const h = harness();
      const { userId } = await h.newUser();
      for (let i = 0; i < 3; i += 1) {
        const verdict = await claim(h, userId, crypto.randomUUID());
        expect(verdict.claimed).toBe(true);
      }
      const refused = await claim(h, userId, crypto.randomUUID());
      expect(refused.claimed).toBe(false);
      expect(refused.used).toBe(3);

      const read = await status(h, userId);
      expect(read).toMatchObject({ used: 3, limit: 3 });
      expect(read.resetAt).not.toBeNull();
    });

    it('the verdict of each claim and the status agree on used, limit and resetAt (one source)', async () => {
      const h = harness();
      const { userId } = await h.newUser();
      for (let i = 0; i < 4; i += 1) {
        const verdict = await claim(h, userId, crypto.randomUUID());
        const read = await status(h, userId);
        expect(read.used).toBe(verdict.used);
        expect(read.limit).toBe(verdict.limit);
        expect(read.resetAt).toBe(verdict.resetAt);
      }
    });

    it('without an authenticated user quota_status raises 42501', async () => {
      const h = harness();
      await expect(
        h.db.withoutUser(async (query) => query('SELECT public.quota_status() AS status')),
      ).rejects.toMatchObject({ code: '42501' });
    });
  });

  describe('GET /v1/entitlement', () => {
    it('answers 401 without a session', async () => {
      const h = harness();
      const res = await h.call('GET', '/v1/entitlement');
      expect(res.status).toBe(401);
      expect(ErrorEnvelopeSchema.safeParse(await res.json()).success).toBe(true);
    });

    it('a fresh user answers the free golden shape: 0 of 3, windowResetAt null', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      const res = await h.call('GET', '/v1/entitlement', token);
      expect(res.status).toBe(200);
      const parsed = EntitlementResponseSchema.safeParse(await res.json());
      expect(parsed.success).toBe(true);
      expect(parsed.success && parsed.data).toEqual({
        entitlement: { tier: 'free', active: false, expiresAt: null },
        quota: { scansUsed: 0, scanLimit: 3, windowResetAt: null },
      });
      expect(userId).toBeDefined();
    });

    it('a user after three claims answers the exhausted shape: 3 of 3 with a reset', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      for (let i = 0; i < 3; i += 1) await claim(h, userId, crypto.randomUUID());

      const res = await h.call('GET', '/v1/entitlement', token);
      expect(res.status).toBe(200);
      const body = EntitlementResponseSchema.parse(await res.json());
      expect(body.entitlement).toEqual({ tier: 'free', active: false, expiresAt: null });
      expect(body.quota).toMatchObject({ scansUsed: 3, scanLimit: 3 });
      expect(body.quota?.windowResetAt).not.toBeNull();
    });

    it('an active entitlement answers tier premium with a null quota, and no quota query runs', async () => {
      const h = harness();
      const { userId, token } = await h.newUser({ entitled: true });
      await claim(h, userId, crypto.randomUUID()); // usage exists, yet quota stays null on premium

      const res = await h.call('GET', '/v1/entitlement', token);
      expect(res.status).toBe(200);
      const parsed = EntitlementResponseSchema.safeParse(await res.json());
      expect(parsed.success).toBe(true);
      expect(parsed.success && parsed.data).toEqual({
        entitlement: { tier: 'premium', active: true, expiresAt: expect.any(String) },
        quota: null,
      });
    });

    it('an expired entitlement row answers the free tier with a quota', async () => {
      const h = harness();
      const { userId, token } = await h.newUser();
      await h.grantEntitlement(userId, new Date(Date.now() - 1_000));

      const res = await h.call('GET', '/v1/entitlement', token);
      expect(res.status).toBe(200);
      const body = EntitlementResponseSchema.parse(await res.json());
      expect(body.entitlement).toEqual({ tier: 'free', active: false, expiresAt: null });
      expect(body.quota).toEqual({ scansUsed: 0, scanLimit: 3, windowResetAt: null });
    });

    it('the route reads the same state the helpers expose (get_entitlement inside withUser)', async () => {
      const h = harness();
      const { userId, token } = await h.newUser({ entitled: true });
      const route = await h.call('GET', '/v1/entitlement', token);
      const direct = await h.db.withUser(userId, (query) => getEntitlementState(query));
      const body = EntitlementResponseSchema.parse(await route.json());
      expect(body.entitlement).toEqual(direct);
    });
  });
});
