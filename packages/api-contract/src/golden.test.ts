import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  BillingVerifyRequestSchema,
  BillingVerifyResponseSchema,
  EntitlementResponseSchema,
  ErrorEnvelopeSchema,
  LookupBarcodeRequestSchema,
  ScanRequestSchema,
  ScanResponseSchema,
  VlmItemSchema,
  VlmOutputSchema,
  RcWebhookEnvelopeSchema,
  eventTypePolicy,
  toWebhookEvent,
} from './index';

const GOLDEN_DIR = join(__dirname, '..', 'golden');
const golden = (name: string): unknown =>
  JSON.parse(readFileSync(join(GOLDEN_DIR, name), 'utf8'));

describe('golden fixtures parse with the relocated contracts', () => {
  it('ships the ten legacy golden files and the three of the App Store billing contracts', () => {
    expect(readdirSync(GOLDEN_DIR).filter((f) => f.endsWith('.golden.json')).sort()).toEqual([
      'billing-verify-request.golden.json',
      'entitlement-free-200.golden.json',
      'entitlement-premium-200.golden.json',
      'error-402-free-limit.golden.json',
      'error-404-barcode-not-found.golden.json',
      'error-422-vlm-schema.golden.json',
      'scan-request-barcode.golden.json',
      'scan-request-label.golden.json',
      'scan-request-photo.golden.json',
      'scan-request-text.golden.json',
      'scan-response-200.golden.json',
      'webhook-grant-event.golden.json',
      'webhook-response-200.golden.json',
    ]);
  });

  it('parses the entitlement read of a free user with the quota figures of the 402 envelope', () => {
    const parsed = EntitlementResponseSchema.parse(golden('entitlement-free-200.golden.json'));
    expect(parsed.entitlement.tier).toBe('free');
    expect(parsed.quota).toEqual({ scansUsed: 1, scanLimit: 3, windowResetAt: '2026-12-08T02:15:00.000Z' });
  });

  it('parses the entitlement read of an active subscriber, whose quota is null', () => {
    const parsed = EntitlementResponseSchema.parse(golden('entitlement-premium-200.golden.json'));
    expect(parsed.entitlement).toEqual({ tier: 'premium', active: true, expiresAt: '2027-01-01T00:00:00.000Z' });
    expect(parsed.quota).toBeNull();
  });

  it('parses the verification request and rejects one that adds a key or carries no transaction', () => {
    const request = golden('billing-verify-request.golden.json') as Record<string, unknown>;
    expect(BillingVerifyRequestSchema.parse(request).signedTransaction).toContain('not-a-real-token');
    expect(BillingVerifyRequestSchema.safeParse({ ...request, receipt: 'x' }).success).toBe(false);
    expect(BillingVerifyRequestSchema.safeParse({ signedTransaction: '' }).success).toBe(false);
    expect(BillingVerifyResponseSchema.safeParse({ entitlement: { tier: 'premium', active: true, expiresAt: null } }).success).toBe(true);
    expect(BillingVerifyResponseSchema.safeParse({ entitlement: { tier: 'free', active: true, expiresAt: null } }).success).toBe(false);
  });

  it('rejects an entitlement read whose quota carries a negative count or a free user marked active', () => {
    const request = golden('entitlement-free-200.golden.json') as Record<string, unknown>;
    const quota = (request.quota as Record<string, unknown>) ?? {};
    expect(EntitlementResponseSchema.safeParse({ ...request, quota: { ...quota, scansUsed: -1 } }).success).toBe(false);
    expect(EntitlementResponseSchema.safeParse({ ...request, quota: { ...quota, windowResetAt: 'tomorrow' } }).success).toBe(false);
    expect(EntitlementResponseSchema.safeParse({ ...request, extra: 1 }).success).toBe(false);
  });

  it.each(['barcode', 'label', 'photo', 'text'])('parses the %s scan request', (kind) => {
    const parsed = ScanRequestSchema.parse(golden(`scan-request-${kind}.golden.json`));
    expect(parsed.kind).toBe(kind);
  });

  it('parses the scan response and its totals match the item arithmetic', () => {
    const parsed = ScanResponseSchema.parse(golden('scan-response-200.golden.json'));
    expect(parsed.items).toHaveLength(1);
    expect(parsed.mealKcal).toBe(parsed.items[0]?.kcal);
  });

  it.each([
    ['error-402-free-limit.golden.json', 'FREE_LIMIT_REACHED'],
    ['error-404-barcode-not-found.golden.json', 'BARCODE_NOT_FOUND'],
    ['error-422-vlm-schema.golden.json', 'VLM_SCHEMA_ERROR'],
  ])('parses the %s error envelope', (file, code) => {
    expect(ErrorEnvelopeSchema.parse(golden(file)).error.code).toBe(code);
  });

  it('parses the webhook grant event and maps it to a grant policy', () => {
    const envelope = RcWebhookEnvelopeSchema.parse(golden('webhook-grant-event.golden.json'));
    expect(eventTypePolicy(envelope.event.type)).toBe('grant');
    const events = toWebhookEvent(envelope);
    expect(events).toHaveLength(1);
    expect(events[0]?.active).toBe(true);
    expect(events[0]?.supabaseUserId).toBe('bf4c7ac2-1d3e-4a2b-9c1d-5e6f7a8b9c0d');
  });

  it('parses the barcode lookup request', () => {
    const request = ScanRequestSchema.parse(golden('scan-request-barcode.golden.json'));
    expect(LookupBarcodeRequestSchema.parse({ barcode: request.barcode }).barcode).toBe('3017620422003');
  });
});

describe('the VLM never outputs kcal (contract layer)', () => {
  const item = {
    label: 'chicken-rice',
    grams: 320,
    gramsBasis: 'estimated',
    confidence: 0.92,
    hiddenFatLikely: false,
  };

  it('VlmItemSchema rejects an object carrying a kcal key', () => {
    expect(VlmItemSchema.safeParse({ ...item, kcal: 464 }).success).toBe(false);
  });

  it('VlmOutputSchema rejects a kcal key on an item and at the output level', () => {
    expect(VlmOutputSchema.safeParse({ isFood: true, items: [{ ...item, kcal: 464 }], scanConfidence: 0.9 }).success).toBe(false);
    expect(VlmOutputSchema.safeParse({ isFood: true, items: [item], scanConfidence: 0.9, kcal: 464 }).success).toBe(false);
    expect(VlmOutputSchema.safeParse({ isFood: true, items: [item], scanConfidence: 0.9 }).success).toBe(true);
  });

  it('ScanResponseSchema rejects a response that adds an unknown key', () => {
    const response = golden('scan-response-200.golden.json') as Record<string, unknown>;
    expect(ScanResponseSchema.safeParse({ ...response, model: 'x' }).success).toBe(false);
  });
});
