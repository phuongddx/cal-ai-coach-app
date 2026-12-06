import { ErrorEnvelopeSchema, UpstreamError } from '@coachcal/api-contract';

import { scanErrorResponse } from './pipeline';

/**
 * The 502 and 500 answers of the scan route. Both leave one line in the API log that names the
 * failure class: without it a 502 cannot be told apart from a VLM outage, a spent fallback quota
 * or a grounding provider failure.
 */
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
