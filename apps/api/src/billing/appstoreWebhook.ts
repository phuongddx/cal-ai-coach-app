/**
 * POST /webhooks/appstore: App Store Server Notifications V2. Not behind `requireUser`: Apple's
 * signature on the JWS is the credential.
 *
 * Gate order (fixed): raw body -> JSON (400) -> envelope schema (400) -> JWS verification (401) ->
 * policy -> `appstore_notification_apply` (200; 500 INTERNAL only on a database error).
 */
import type { SignedDataVerifier } from '@apple/app-store-server-library';
import type { Hono } from 'hono';
import { z } from 'zod';

import { callJson } from '../auth/sql';
import type { Db } from '../db';
import { errorJson, json, zodIssues } from '../http';
import { decide, buildApplyEvent } from './notificationPolicy';
import { isRetryableVerification } from './verifier';

export interface AppStoreWebhookDeps {
  db: Db;
  verifier: SignedDataVerifier;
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

    let notification;
    let transaction;
    try {
      notification = await deps.verifier.verifyAndDecodeNotification(parsed.data.signedPayload);
      const signedTransaction = notification.data?.signedTransactionInfo;
      if (decide(notification.notificationType) !== 'ledger' && signedTransaction) {
        transaction = await deps.verifier.verifyAndDecodeTransaction(signedTransaction);
      }
    } catch (error) {
      // Apple retries any non-2xx answer; a transient failure of the revocation check is not the
      // sender's fault, so it is 503 rather than 401.
      if (isRetryableVerification(error)) return errorJson(503, 'UPSTREAM_ERROR');
      return errorJson(401, 'UNAUTHORIZED', ['signedPayload']);
    }

    const eventId = notification.notificationUUID;
    if (!eventId || eventId.length > 255) return errorJson(400, 'VALIDATION_ERROR', ['notificationUUID']);

    const event = buildApplyEvent(notification, eventId, transaction);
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
