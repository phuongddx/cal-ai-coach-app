/**
 * The narrowed OB-03 ask (U-42 + the U-91c read-only decision): `requestHealthAccess`
 * goes through the health service's `requestAuthorizationIfNeeded` — the step count
 * only, decided by `getRequestStatusForAuthorization` (never `authorizationStatus(for:)`,
 * which cannot report a read-only grant). The library is replaced by the manual mock in
 * `src/__mocks__/@kingstinct/`; the real port module is never loaded by tests, so its
 * import resolves to the mock.
 */

import { afterEach, describe, expect, it } from '@jest/globals';

jest.mock('@kingstinct/react-native-healthkit');

import { AuthorizationRequestStatus } from '@kingstinct/react-native-healthkit';
import { requestHealthAccess } from './healthAccess';
import { healthKitMockControl as control } from '../../__mocks__/@kingstinct/healthKitMockControl';

afterEach(() => {
  control.reset();
});

describe('requestHealthAccess — the OB-03 narrowing, decided by the request status', () => {
  it('asks to read the step count only and shares nothing, and grants when the ask completes', async () => {
    control.state.authorizationRequestStatus = AuthorizationRequestStatus.shouldRequest;

    const result = await requestHealthAccess();

    expect(result).toBe('granted');
    expect(control.state.requestStatusChecks[0]?.toRead).toEqual(['HKQuantityTypeIdentifierStepCount']);
    expect(control.state.requestStatusChecks[0]?.toShare).toEqual([]);
    expect(control.state.authRequests).toHaveLength(1);
    expect(control.state.authRequests[0]?.toRead).toEqual(['HKQuantityTypeIdentifierStepCount']);
    expect(control.state.authRequests[0]?.toShare).toEqual([]);
  });

  it('never asks again when the request status is unnecessary — the user already decided', async () => {
    control.state.authorizationRequestStatus = AuthorizationRequestStatus.unnecessary;

    const result = await requestHealthAccess();

    expect(result).toBe('granted');
    expect(control.state.authRequests).toHaveLength(0);
  });

  it('maps an unreadable request status to denied without asking', async () => {
    control.state.authorizationRequestStatus = AuthorizationRequestStatus.unknown;

    const result = await requestHealthAccess();

    expect(result).toBe('denied');
    expect(control.state.authRequests).toHaveLength(0);
  });

  it('maps a failed ask to denied without throwing', async () => {
    control.state.authorizationRequestStatus = AuthorizationRequestStatus.shouldRequest;
    control.state.failNextAuthWith = new Error('the sheet failed');

    const result = await requestHealthAccess();

    expect(result).toBe('denied');
    expect(control.state.authRequests).toHaveLength(1);
  });
});
