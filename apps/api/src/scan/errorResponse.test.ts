import { ErrorEnvelopeSchema, UpstreamError } from '@coachcal/api-contract';

import type { Db } from '../db';
import { errorJson } from '../http';
import { releaseFailedScanCredit, scanErrorResponse } from './pipeline';

/** The 502 and 500 answers of the scan route. */
describe('scanErrorResponse', () => {
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  it('an UpstreamError answers the 502 envelope and names the failed upstream in one warn line', async () => {
    const response = scanErrorResponse(new UpstreamError('openrouter chat completion returned a non-OK status'));
    expect(response.status).toBe(502);
    const body = ErrorEnvelopeSchema.parse(await response.json());
    expect(body.error.code).toBe('UPSTREAM_ERROR');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toBe('[api] 502 UPSTREAM_ERROR: openrouter chat completion returned a non-OK status');
    expect(error).not.toHaveBeenCalled();
  });

  it('any other error answers the 500 envelope and logs its stack', () => {
    const response = scanErrorResponse(new TypeError('bug'));
    expect(response.status).toBe(500);
    expect(error).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

/** The credit release at the end of the scan route. */
describe('releaseFailedScanCredit', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it('a scan that answered 200 costs no release round trip: the database is not asked', async () => {
    const withUser = jest.fn();
    const db = { withUser } as unknown as Db;
    const response = new Response(null, { status: 200 });
    await expect(releaseFailedScanCredit({ db }, 'user-1', crypto.randomUUID(), response)).resolves.toBe(response);
    expect(withUser).not.toHaveBeenCalled();
  });

  it('a scan that answered 502 still answers 502 when its credit cannot be released, and warns once', async () => {
    const db = { withUser: () => Promise.reject(new Error('connection refused')) } as unknown as Db;
    const settled = await releaseFailedScanCredit(
      { db },
      'user-1',
      crypto.randomUUID(),
      errorJson(502, 'UPSTREAM_ERROR'),
    );
    expect(settled.status).toBe(502);
    expect(ErrorEnvelopeSchema.parse(await settled.json()).error.code).toBe('UPSTREAM_ERROR');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('connection refused');
  });
});
