/**
 * What an App Store Server Notification V2 does to an entitlement. Pure: the webhook route decodes
 * and verifies, this file decides, the SQL function applies.
 *
 * Mapping (notificationType[/subtype], from Apple's NotificationType and Subtype docs):
 *   grant   SUBSCRIBED (INITIAL_BUY, RESUBSCRIBE), DID_RENEW (also BILLING_RECOVERY),
 *           OFFER_REDEEMED (also UPGRADE, DOWNGRADE), RENEWAL_EXTENDED, REFUND_REVERSED
 *   retain  DID_FAIL_TO_RENEW (no subtype, or GRACE_PERIOD): the renewal failed but access goes on
 *           until the end of the paid period, or of the grace period when Apple states a later one
 *           (data.signedRenewalInfo.gracePeriodExpiresDate). `get_entitlement` ends the access at `expires_at` by itself.
 *   revoke  EXPIRED (VOLUNTARY, BILLING_RETRY, PRICE_INCREASE, PRODUCT_NOT_FOR_SALE),
 *           GRACE_PERIOD_EXPIRED (as a notification type or as the subtype of DID_FAIL_TO_RENEW),
 *           REVOKE, REFUND
 *   ledger  everything else (renewal preference and status changes, price increase consent,
 *           refund declined, consumption request, test, extension in progress, ...): recorded for
 *           exactly-once and changing no entitlement.
 */
import type {
  JWSRenewalInfoDecodedPayload,
  JWSTransactionDecodedPayload,
  ResponseBodyV2DecodedPayload,
} from '@apple/app-store-server-library';

export type Decision = 'grant' | 'retain' | 'revoke' | 'ledger';

const GRANT = new Set(['SUBSCRIBED', 'DID_RENEW', 'OFFER_REDEEMED', 'RENEWAL_EXTENDED', 'REFUND_REVERSED']);
const REVOKE = new Set(['EXPIRED', 'GRACE_PERIOD_EXPIRED', 'REVOKE', 'REFUND']);

export function decide(notificationType: string | undefined, subtype?: string): Decision {
  if (notificationType === undefined) return 'ledger';
  if (notificationType === 'DID_FAIL_TO_RENEW') return subtype === 'GRACE_PERIOD_EXPIRED' ? 'revoke' : 'retain';
  if (GRANT.has(notificationType)) return 'grant';
  if (REVOKE.has(notificationType)) return 'revoke';
  return 'ledger';
}

/** The jsonb argument of `appstore_notification_apply` (the key set is exact). */
export interface ApplyEvent {
  eventId: string;
  originalTransactionId: string | null;
  productId: string | null;
  /** true grants, false revokes, null only records the notification. */
  active: boolean | null;
  expiresAt: string | null;
  userId: string | null;
  timestampMs: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** appAccountToken is the session user's id when the app set it; anything else binds nobody. */
export function userIdFromToken(token: string | undefined): string | null {
  return token !== undefined && UUID.test(token) ? token.toLowerCase() : null;
}

function isoOrNull(ms: number | undefined): string | null {
  if (ms === undefined || !Number.isFinite(ms)) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function ledgerOnly(eventId: string, signedDate: number | undefined): ApplyEvent {
  return {
    eventId,
    originalTransactionId: null,
    productId: null,
    active: null,
    expiresAt: null,
    userId: null,
    timestampMs: typeof signedDate === 'number' && Number.isFinite(signedDate) ? Math.trunc(signedDate) : null,
  };
}

/**
 * Builds the apply event of a verified notification. `transaction` is the verified decode of
 * `data.signedTransactionInfo` (absent for notifications that carry none); `renewal` is the verified
 * decode of `data.signedRenewalInfo` when present (only a retain reads it; a renewal that failed to
 * verify arrives as undefined and the transaction's own expiry stands). A grant, retain or revoke whose
 * transaction lacks the ids or the notification lacks `signedDate` degrades to a ledger-only event
 * with one log line: a malformed-but-signed payload is never a 500.
 */
export function buildApplyEvent(
  notification: ResponseBodyV2DecodedPayload,
  eventId: string,
  transaction: JWSTransactionDecodedPayload | undefined,
  renewal?: JWSRenewalInfoDecodedPayload,
): ApplyEvent {
  const decision = decide(notification.notificationType, notification.subtype);
  if (decision === 'ledger') return ledgerOnly(eventId, notification.signedDate);

  const oti = transaction?.originalTransactionId;
  const productId = transaction?.productId;
  const signedDate = notification.signedDate;
  if (!oti || !productId || typeof signedDate !== 'number' || !Number.isFinite(signedDate)) {
    console.error(
      `[api] appstore notification ${notification.notificationType ?? '?'} lacks originalTransactionId, productId or signedDate: recorded only`,
    );
    return ledgerOnly(eventId, signedDate);
  }

  let expiresMs = transaction?.expiresDate;
  if (decision === 'retain') {
    const grace = renewal?.gracePeriodExpiresDate;
    if (typeof grace === 'number' && Number.isFinite(grace) && (expiresMs === undefined || grace > expiresMs)) expiresMs = grace;
    // Keeping access with no end date would keep it forever.
    if (expiresMs === undefined || isoOrNull(expiresMs) === null) {
      console.error(`[api] appstore notification ${notification.notificationType ?? '?'} states no expiry: recorded only`);
      return ledgerOnly(eventId, signedDate);
    }
  }

  return {
    eventId,
    originalTransactionId: oti,
    productId,
    // A grant or retain for a transaction Apple has since revoked must not grant.
    active: decision !== 'revoke' && transaction?.revocationDate === undefined,
    // A revoke states no new period end: the stored one stays.
    expiresAt: decision === 'revoke' ? null : isoOrNull(expiresMs),
    userId: userIdFromToken(transaction?.appAccountToken),
    timestampMs: Math.trunc(signedDate),
  };
}
