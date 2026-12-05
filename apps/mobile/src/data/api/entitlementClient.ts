/**
 * The entitlement read (U-108): `GET /v1/entitlement` over the caller's own bearer session, parsed
 * with EntitlementResponseSchema. The response is the only source of the free-scan figures the
 * viewfinder pill and the Describe line draw; a body that fails the contract is a server fault,
 * never a figure (spec I10). Built like accountClient.ts: the ApiFailure kinds re-name to the
 * boundary's own EntitlementError.
 */
import { EntitlementResponseSchema, type EntitlementResponse } from '@coachcal/api-contract';

import { apiRequest, isApiFailure, type ApiFailure, type BearerAuth } from './http';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** `ApiFailure` renamed to the entitlement boundary: envelope, network, invalidResponse or http. */
export type EntitlementError = DistributiveOmit<ApiFailure, 'name'> & { name: 'EntitlementError' };

export function isEntitlementError(value: unknown): value is EntitlementError {
  return typeof value === 'object' && value !== null && (value as { name?: unknown }).name === 'EntitlementError';
}

/** What the store (and through it the views) reads; the fixture answers the same way. */
export interface EntitlementApi {
  read(): Promise<EntitlementResponse>;
}

export type EntitlementClientOptions = {
  auth: BearerAuth;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
};

export function createEntitlementApi(options: EntitlementClientOptions): EntitlementApi {
  return {
    read: async (): Promise<EntitlementResponse> => {
      try {
        return await apiRequest({
          method: 'GET',
          path: '/v1/entitlement',
          response: EntitlementResponseSchema,
          auth: options.auth,
          baseUrl: options.baseUrl,
          fetchImpl: options.fetchImpl,
        });
      } catch (error) {
        if (isApiFailure(error)) {
          const { name: _name, ...failure } = error;
          throw { ...failure, name: 'EntitlementError' } satisfies EntitlementError;
        }
        throw error;
      }
    },
  };
}
