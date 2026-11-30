/**
 * The scan delay of the debug flag `--ccScanDelayMs` (U-93): applied once around the API seam the composition
 * root chooses, never in a feature (standing order 19).
 */
// The composition root pulls in the widget and account-reset wiring (native modules); only the API seam is under test.
jest.mock('./accountResetDeps', () => ({ createAccountResetDeps: jest.fn() }));
jest.mock('./rootRuntime', () => ({ getRootController: jest.fn() }));

import type { CoachCalApi } from '../data/api';
import { buildScanRequest } from '../data/api/scanClient';
import { createScanApi, withScanDelay } from './appEnvironmentDeps';
import { resetDebugFlagsForTests, setDebugFlags } from '../debug/launchArgs';

const request = () => buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' });

afterEach(() => {
  jest.useRealTimers();
  resetDebugFlagsForTests();
});

describe('withScanDelay', () => {
  it('waits the delay before it answers, and answers with what the seam answered', async () => {
    jest.useFakeTimers();
    const answer = { scanId: 'x' } as unknown as Awaited<ReturnType<CoachCalApi['analyzeFood']>>;
    const inner: CoachCalApi = { analyzeFood: jest.fn(async () => answer) };
    const api = withScanDelay(inner, 4000);

    let settled = false;
    const pending = api.analyzeFood(request()).then((response) => {
      settled = true;
      return response;
    });
    await jest.advanceTimersByTimeAsync(3999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBe(answer);
  });

  it('passes the request through unchanged', async () => {
    jest.useFakeTimers();
    const analyzeFood = jest.fn(async () => ({}) as never);
    const req = request();
    const pending = withScanDelay({ analyzeFood }, 10).analyzeFood(req);
    await jest.advanceTimersByTimeAsync(10);
    await pending;
    expect(analyzeFood).toHaveBeenCalledWith(req);
  });

  it('delays a failure the same way: the error reaches the caller after the wait', async () => {
    jest.useFakeTimers();
    const failure = { name: 'ScanApiError' };
    const api = withScanDelay({ analyzeFood: async () => Promise.reject(failure) }, 500);
    let reason: unknown = null;
    const pending = api.analyzeFood(request()).catch((error) => {
      reason = error;
    });
    await jest.advanceTimersByTimeAsync(499);
    expect(reason).toBeNull();
    await jest.advanceTimersByTimeAsync(1);
    await pending;
    expect(reason).toBe(failure);
  });
});

describe('createScanApi with --ccScanDelayMs', () => {
  it('answers at once without a delay flag', async () => {
    setDebugFlags({ fixtureCapture: true, scanScenario: '200' });
    const response = await createScanApi().analyzeFood(request());
    expect(response.kind).toBe('photo');
  });

  it('holds the fixture answer back by the flag', async () => {
    jest.useFakeTimers();
    setDebugFlags({ fixtureCapture: true, scanScenario: '200', scanDelayMs: 4000 });
    let settled = false;
    const pending = createScanApi()
      .analyzeFood(request())
      .then((response) => {
        settled = true;
        return response;
      });
    await jest.advanceTimersByTimeAsync(3999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect((await pending).kind).toBe('photo');
  });
});
