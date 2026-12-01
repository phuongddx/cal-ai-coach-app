/**
 * POST /webhooks/appstore: App Store Server Notifications V2. Not behind `requireUser`: Apple's
 * signature on the JWS is the credential.
 *
 * Gate order (fixed): raw body -> JSON (400) -> envelope schema (400) -> verifier chosen by the
 * payload's environment claim, then JWS verification (401; 502 when Apple's revocation check is
 * unreachable) -> policy -> `appstore_notification_apply` (200; 500 INTERNAL only on a database error).
 */
import type { JWSRenewalInfoDecodedPayload } from '@apple/app-store-server-library';
import type { Hono } from 'hono';
import { z } from 'zod';

import { callJson } from '../auth/sql';
import type { Db } from '../db';
import { errorJson, json, zodIssues } from '../http';
import { decide, buildApplyEvent } from './notificationPolicy';
import { isRetryableVerification, pickVerifier, type AppStoreVerifiers } from './verifier';

export interface AppStoreWebhookDeps {
  db: Db;
  verifiers: AppStoreVerifiers;
}

const EnvelopeSchema = z.strictObject({ signedPayload: z.string().min(1).max(65536) });

export function registerAppStoreWebhook(app: Hono<any>, deps: AppStoreWebhookDeps): void {
  app.post('/webhooks/appstore', async (c) => {
    const raw = await c.req.text();
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return errorJson(400, 'VALIDATION_ERROR', ['body must be valid JSON']);
    }
    const parsed = EnvelopeSchema.safeParse(payload);
    if (!parsed.success) return errorJson(400, 'VALIDATION_ERROR', zodIssues(parsed.error));

    // An environment that is absent or not configured has no verifier: refused like a bad signature.
    const verifier = pickVerifier(deps.verifiers, parsed.data.signedPayload, 'notification');
    if (!verifier) return errorJson(401, 'UNAUTHORIZED', ['signedPayload']);

    let notification;
    let transaction;
    let renewal: JWSRenewalInfoDecodedPayload | undefined;
    try {
      notification = await verifier.verifyAndDecodeNotification(parsed.data.signedPayload);
      const decision = decide(notification.notificationType, notification.subtype);
      const signedTransaction = notification.data?.signedTransactionInfo;
      if (decision !== 'ledger' && signedTransaction) {
        transaction = await verifier.verifyAndDecodeTransaction(signedTransaction);
      }
      const signedRenewal = notification.data?.signedRenewalInfo;
      if (decision === 'retain' && signedRenewal) {
        try {
          renewal = await verifier.verifyAndDecodeRenewalInfo(signedRenewal);
        } catch (error) {
          // Renewal info only extends the end date: when it does not verify, the transaction's own
          // expiry stands. A transient failure of the revocation check still gets retried.
          if (isRetryableVerification(error)) throw error;
        }
      }
    } catch (error) {
      // Apple retries any non-2xx answer; a transient failure of the revocation check is not the
      // sender's fault, so it is 502 UPSTREAM_ERROR (as the scan routes answer an upstream failure).
      if (isRetryableVerification(error)) return errorJson(502, 'UPSTREAM_ERROR');
      return errorJson(401, 'UNAUTHORIZED', ['signedPayload']);
    }

    const eventId = notification.notificationUUID;
    if (!eventId || eventId.length > 255) return errorJson(400, 'VALIDATION_ERROR', ['notificationUUID']);

    const event = buildApplyEvent(notification, eventId, transaction, renewal);
    try {
      const result = await deps.db.withoutUser((query) =>
        callJson<{ applied?: boolean }>(query, 'public.appstore_notification_apply($1::jsonb)', [event]),
      );
      return json(200, { received: true, applied: result?.applied === true });
    } catch (error) {
      console.error(`[api] appstore_notification_apply failed: ${error instanceof Error ? error.message : 'error'}`);
      return errorJson(500, 'INTERNAL');
    }
  });
}
