import { z } from 'zod';

/**
 * Billing wire contracts of the App Store era (StoreKit 2 in the app, App Store Server data on
 * the API): the entitlement read any screen may call, and the purchase verification the paywall
 * calls after a purchase or a restore. The quota figures use the names of the 402 envelope
 * (errors.ts) and come from the same count: the rolling 7-day window of claim_scan_credit.
 */

export const EntitlementTierSchema = z.enum(['free', 'premium']);
export type EntitlementTier = z.infer<typeof EntitlementTierSchema>;

/**
 * What the user holds right now. The tier follows the flag: premium is an active entitlement,
 * free is none (`expiresAt` null on the free tier and on a grant without end).
 */
export const EntitlementSchema = z.strictObject({
  tier: EntitlementTierSchema,
  active: z.boolean(),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
}).refine((entitlement) => (entitlement.tier === 'premium') === entitlement.active, {
  message: 'tier premium means an active entitlement, tier free an inactive one',
});
export type Entitlement = z.infer<typeof EntitlementSchema>;

/**
 * Free-tier scan quota. `windowResetAt` is null until the first scan of a window fixes the
 * window's end.
 */
export const ScanQuotaSchema = z.strictObject({
  scansUsed: z.number().int().nonnegative(),
  scanLimit: z.number().int().positive(),
  windowResetAt: z.iso.datetime({ offset: true }).nullable(),
});
export type ScanQuota = z.infer<typeof ScanQuotaSchema>;

/**
 * GET /v1/entitlement. Quota is a free-tier concept: null while an entitlement is active,
 * present on the free tier.
 */
export const EntitlementResponseSchema = z.strictObject({
  entitlement: EntitlementSchema,
  quota: ScanQuotaSchema.nullable(),
}).refine((response) => response.entitlement.active === (response.quota === null), {
  message: 'quota is present on the free tier and null on an active entitlement',
});
export type EntitlementResponse = z.infer<typeof EntitlementResponseSchema>;

/** POST /v1/billing/verify: the signed transaction (JWS) StoreKit 2 handed the app. */
export const BillingVerifyRequestSchema = z.strictObject({
  signedTransaction: z.string().min(1).max(16384),
});
export type BillingVerifyRequest = z.infer<typeof BillingVerifyRequestSchema>;

/**
 * POST /v1/billing/verify answers with the entitlement the verified transaction bought. The quota
 * figures come from GET /v1/entitlement, which the app calls right after a verification.
 */
export const BillingVerifyResponseSchema = z.strictObject({ entitlement: EntitlementSchema });
export type BillingVerifyResponse = z.infer<typeof BillingVerifyResponseSchema>;
