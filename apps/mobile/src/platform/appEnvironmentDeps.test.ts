/**
 * The scan client choice of `createScanApi()`: the fixture client only under `--ccScanScenario`,
 * the live one otherwise — `--ccFixtureCapture` swaps the camera alone. Jest twin of the Swift
 * rule that the fixture capture service replaces the camera while the API client is chosen apart
 * from it (U-92 defect 2).
 */
import { resetDebugFlagsForTests, setDebugFlags } from '../debug/launchArgs';
import { FixtureScanApi } from '../testing';
import { LiveScanApi } from '../data/api';
import { createScanApi } from './appEnvironmentDeps';

// CaloriesWidget is a native-backed `createWidget` call at its module top level; the account-reset
// wiring is not under test here, so the widget is faked (the rule of rootRuntime.test.ts, one step
// lower at the seam the whole import chain meets).
jest.mock('../widgets/CaloriesWidget', () => ({
  __esModule: true,
  default: jest.fn(),
  placeholderProps: {},
}));

describe('createScanApi picks the scan client from the flags', () => {
  beforeEach(() => {
    resetDebugFlagsForTests();
  });

  it('returns the fixture client when --ccScanScenario names a scenario', () => {
    setDebugFlags({ scanScenario: '200' });
    expect(createScanApi()).toBeInstanceOf(FixtureScanApi);
  });

  it('returns the live client when only --ccFixtureCapture is set (the camera swaps alone)', () => {
    setDebugFlags({ fixtureCapture: true });
    expect(createScanApi()).toBeInstanceOf(LiveScanApi);
  });

  it('returns the live client when no scan flag is set', () => {
    expect(createScanApi()).toBeInstanceOf(LiveScanApi);
  });
});
