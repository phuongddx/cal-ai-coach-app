/**
 * POST /v1/billing/verify: the paywall sends the signed transaction (JWS) StoreKit 2 returned after
 * a purchase or a restore. The API verifies it against Apple's chain, binds the subscription to
 * the signed-in user and answers the entitlement now in force.
 *
 * The JWS is a bearer token: anyone holding it could replay it, so the API binds it only to the user
 * whose id the purchase carried as `appAccountToken` (the paywall requires a session before a
 * purchase). Family Sharing (inAppOwnershipType FAMILY_SHARED) is not supported in the first release.
 *
 * Chain: auth (401) -> JSON and schema (400) -> verifier by environment claim, JWS verification and
 * product type (400; 502 when Apple's revocation check is unreachable) -> appAccountToken equals the
 * caller (400) -> bind.
 */
import { BillingVerifyRequestSchema, BillingVerifyResponseSchema, type BillingVerifyRequest } from '@coachcal/api-contract';
import type { Hono } from 'hono';

import { callJson } from '../auth/sql';
import type { Db } from '../db';
import { getEntitlementState } from '../entitlement';
import { errorJson, json } from '../http';
import { requireUser, validateJson, type RequireUserOptions } from '../middleware';
import { userIdFromToken } from './notificationPolicy';
import { isRetryableVerification, pickVerifier, type AppStoreVerifiers } from './verifier';

export interface BillingVerifyDeps {
  db: Db;
  verifiers: AppStoreVerifiers;
  now?: () => number;
}

const AUTO_RENEWABLE = 'Auto-Renewable Subscription';

export function registerBillingVerify(app: Hono<any>, deps: BillingVerifyDeps, auth: RequireUserOptions = {}): void {
  const now = deps.now ?? Date.now;

  app.post('/v1/billing/verify', requireUser(auth), validateJson(BillingVerifyRequestSchema), async (c) => {
    const { signedTransaction } = c.get('body') as BillingVerifyRequest;
    const userId = c.get('userId') as string;

    // An environment that is absent or not configured has no verifier.
    const verifier = pickVerifier(deps.verifiers, signedTransaction, 'transaction');
    if (!verifier) return errorJson(400, 'VALIDATION_ERROR', ['signedTransaction']);

    let transaction;
    try {
      transaction = await verifier.verifyAndDecodeTransaction(signedTransaction);
    } catch (error) {
      if (isRetryableVerification(error)) return errorJson(502, 'UPSTREAM_ERROR');
      return errorJson(400, 'VALIDATION_ERROR', ['signedTransaction']);
    }
    if (
      transaction.type !== AUTO_RENEWABLE ||
      !transaction.originalTransactionId ||
      !transaction.productId ||
      typeof transaction.signedDate !== 'number'
    ) {
      return errorJson(400, 'VALIDATION_ERROR', ['signedTransaction']);
    }
    // Absent, malformed or another user's token: nothing is written.
    if (userIdFromToken(transaction.appAccountToken) !== userId.toLowerCase()) {
      return errorJson(400, 'VALIDATION_ERROR', ['appAccountToken']);
    }

    const expiresMs = transaction.expiresDate;
    const active = transaction.revocationDate === undefined && (expiresMs === undefined || expiresMs > now());
    const event = {
      originalTransactionId: transaction.originalTransactionId,
      productId: transaction.productId,
      active,
      expiresAt: expiresMs === undefined ? null : new Date(expiresMs).toISOString(),
      userId,
      timestampMs: Math.trunc(transaction.signedDate),
    };

    const entitlement = await deps.db.withUser(userId, async (query) => {
      await callJson(query, 'public.appstore_entitlement_bind($1::jsonb)', [event]);
      return getEntitlementState(query);
    });
    return json(200, BillingVerifyResponseSchema.parse({ entitlement }));
  });
}
