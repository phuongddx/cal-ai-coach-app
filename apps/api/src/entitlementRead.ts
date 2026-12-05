/**
 * GET /v1/entitlement (U-108): the entitlement and the free-tier quota in one read, before a scan.
 * The quota figures come from public.quota_status(), the read twin of the claim_scan_credit count
 * the 402 answers, so the pill and the 402 can never disagree. One withUser transaction: when the
 * entitlement is active the quota is a known null and no second query runs. The response is
 * self-parsed with the contract so a shape bug is a 500 INTERNAL, never a wrong body.
 */
import { EntitlementResponseSchema } from '@coachcal/api-contract';
import type { Hono } from 'hono';

import { getEntitlementState } from './entitlement';
import { json } from './http';
import { requireUser, type RequireUserOptions, type ScanAppEnv } from './middleware';
import { readQuotaStatus } from './quota';
import type { Db } from './db';

export function registerEntitlementReadRoute(app: Hono<ScanAppEnv>, deps: { db: Db }, auth: RequireUserOptions): void {
  const guard = requireUser(auth);

  app.get('/v1/entitlement', guard, async (c) => {
    const response = await deps.db.withUser(c.get('userId'), async (query) => {
      const entitlement = await getEntitlementState(query);
      // An active entitlement bypasses the quota entirely (the scan route's rule): quota is a
      // free-tier-only concept, and its figures are only read when they will be answered.
      const quota = entitlement.active ? null : await readQuotaStatus(query);
      return EntitlementResponseSchema.parse({
        entitlement,
        quota: quota === null
          ? null
          : { scansUsed: quota.used, scanLimit: quota.limit, windowResetAt: quota.resetAt },
      });
    });
    return json(200, response);
  });
}
