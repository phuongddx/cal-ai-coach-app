/**
 * POST /v1/billing/verify: the paywall sends the signed transaction (JWS) StoreKit 2 returned after
 * a purchase or a restore. The API verifies it against Apple's chain, binds the subscription to
 * the signed-in user and answers the entitlement now in force.
 *
 * Chain: auth (401) -> JSON and schema (400) -> JWS verification and product type (400) -> bind.
 */
import { BillingVerifyRequestSchema, BillingVerifyResponseSchema, type BillingVerifyRequest } from '@coachcal/api-contract';
import type { SignedDataVerifier } from '@apple/app-store-server-library';
import type { Hono } from 'hono';

import { callJson } from '../auth/sql';
import type { Db } from '../db';
import { getEntitlementState } from '../entitlement';
import { errorJson, json } from '../http';
import { requireUser, validateJson, type RequireUserOptions } from '../middleware';
import { isRetryableVerification } from './verifier';

export interface BillingVerifyDeps {
  db: Db;
  verifier: SignedDataVerifier;
  now?: () => number;
}

const AUTO_RENEWABLE = 'Auto-Renewable Subscription';

export function registerBillingVerify(app: Hono<any>, deps: BillingVerifyDeps, auth: RequireUserOptions = {}): void {
  const now = deps.now ?? Date.now;

  app.post('/v1/billing/verify', requireUser(auth), validateJson(BillingVerifyRequestSchema), async (c) => {
    const { signedTransaction } = c.get('body') as BillingVerifyRequest;
    const userId = c.get('userId') as string;

    let transaction;
    try {
      transaction = await deps.verifier.verifyAndDecodeTransaction(signedTransaction);
    } catch (error) {
      if (isRetryableVerification(error)) return errorJson(503, 'UPSTREAM_ERROR');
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
