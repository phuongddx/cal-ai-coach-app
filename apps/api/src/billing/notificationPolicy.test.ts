import type { JWSTransactionDecodedPayload, ResponseBodyV2DecodedPayload } from '@apple/app-store-server-library';

import { buildApplyEvent, decide, userIdFromToken, type Decision } from './notificationPolicy';

const SIGNED = 1_800_000_000_000;
const USER = '0b9d6f2e-1c3a-4d5e-8f70-123456789abc';
const tx = (extra: Partial<JWSTransactionDecodedPayload> = {}): JWSTransactionDecodedPayload => ({
  originalTransactionId: '2000000123',
  productId: 'coachcal_pro_monthly',
  expiresDate: SIGNED + 86_400_000,
  appAccountToken: USER,
  ...extra,
});
const note = (notificationType: string, subtype?: string): ResponseBodyV2DecodedPayload => ({
  notificationType,
  ...(subtype ? { subtype } : {}),
  notificationUUID: 'n-1',
  signedDate: SIGNED,
});

describe('App Store notification policy', () => {
  it.each<[string, Decision]>([
    ['SUBSCRIBED', 'grant'],
    ['DID_RENEW', 'grant'],
    ['OFFER_REDEEMED', 'grant'],
    ['RENEWAL_EXTENDED', 'grant'],
    ['REFUND_REVERSED', 'grant'],
    ['EXPIRED', 'revoke'],
    ['DID_FAIL_TO_RENEW', 'revoke'],
    ['GRACE_PERIOD_EXPIRED', 'revoke'],
    ['REVOKE', 'revoke'],
    ['REFUND', 'revoke'],
    ['DID_CHANGE_RENEWAL_PREF', 'ledger'],
    ['DID_CHANGE_RENEWAL_STATUS', 'ledger'],
    ['PRICE_INCREASE', 'ledger'],
    ['REFUND_DECLINED', 'ledger'],
    ['CONSUMPTION_REQUEST', 'ledger'],
    ['RENEWAL_EXTENSION', 'ledger'],
    ['TEST', 'ledger'],
    ['SOMETHING_APPLE_ADDS_NEXT_YEAR', 'ledger'],
  ])('%s is %s', (type, expected) => {
    expect(decide(type)).toBe(expected);
  });

  it('a notification without a type is ledger-only', () => {
    expect(decide(undefined)).toBe('ledger');
  });

  it('a grant carries the transaction ids, the expiry, the account token and signedDate', () => {
    expect(buildApplyEvent(note('SUBSCRIBED', 'INITIAL_BUY'), 'n-1', tx())).toEqual({
      eventId: 'n-1',
      originalTransactionId: '2000000123',
      productId: 'coachcal_pro_monthly',
      active: true,
      expiresAt: new Date(SIGNED + 86_400_000).toISOString(),
      userId: USER,
      timestampMs: SIGNED,
    });
  });

  it('a revoke keeps the stored expiry (expiresAt null) and is inactive', () => {
    const event = buildApplyEvent(note('EXPIRED', 'VOLUNTARY'), 'n-1', tx());
    expect(event).toMatchObject({ active: false, expiresAt: null, originalTransactionId: '2000000123' });
  });

  it('a grant for a transaction Apple has revoked does not grant', () => {
    expect(buildApplyEvent(note('REFUND_REVERSED'), 'n-1', tx({ revocationDate: SIGNED - 1 }))?.active).toBe(false);
  });

  it('DID_FAIL_TO_RENEW revokes with or without the grace-period subtype', () => {
    expect(buildApplyEvent(note('DID_FAIL_TO_RENEW'), 'n-1', tx())?.active).toBe(false);
    expect(buildApplyEvent(note('DID_FAIL_TO_RENEW', 'GRACE_PERIOD'), 'n-1', tx())?.active).toBe(false);
  });

  it('a ledger-only notification has active null and no ids', () => {
    expect(buildApplyEvent(note('DID_CHANGE_RENEWAL_STATUS', 'AUTO_RENEW_DISABLED'), 'n-1', tx())).toEqual({
      eventId: 'n-1',
      originalTransactionId: null,
      productId: null,
      active: null,
      expiresAt: null,
      userId: null,
      timestampMs: SIGNED,
    });
  });

  it('a grant whose transaction lacks ids degrades to ledger-only with one log line, never an error', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      for (const transaction of [undefined, tx({ originalTransactionId: undefined }), tx({ productId: undefined })]) {
        expect(buildApplyEvent(note('DID_RENEW'), 'n-1', transaction)).toMatchObject({ active: null, originalTransactionId: null });
      }
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      spy.mockRestore();
    }
  });

  it('a grant without signedDate degrades to ledger-only with a null timestamp', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { signedDate: _unused, ...withoutDate } = note('DID_RENEW');
      expect(buildApplyEvent(withoutDate, 'n-1', tx())).toMatchObject({ active: null, timestampMs: null });
    } finally {
      spy.mockRestore();
    }
  });

  it('only a UUID appAccountToken becomes a user id', () => {
    expect(userIdFromToken(USER.toUpperCase())).toBe(USER);
    expect(userIdFromToken('not-a-uuid')).toBeNull();
    expect(userIdFromToken(undefined)).toBeNull();
    expect(buildApplyEvent(note('DID_RENEW'), 'n-1', tx({ appAccountToken: 'abc' }))?.userId).toBeNull();
  });
});
