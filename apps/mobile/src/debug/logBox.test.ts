import { LogBox } from 'react-native';

import { applyLogBoxPolicy, isLogBoxOverlayOff } from './logBox';

describe('the LogBox overlay policy (EXPO_PUBLIC_CC_LOG_BOX)', () => {
  const saved = process.env.EXPO_PUBLIC_CC_LOG_BOX;

  afterEach(() => {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_CC_LOG_BOX;
    else process.env.EXPO_PUBLIC_CC_LOG_BOX = saved;
    jest.restoreAllMocks();
  });

  it('leaves the overlay on and touches nothing when the variable is not set', () => {
    delete process.env.EXPO_PUBLIC_CC_LOG_BOX;
    const ignore = jest.spyOn(LogBox, 'ignoreAllLogs');

    expect(isLogBoxOverlayOff()).toBe(false);
    expect(applyLogBoxPolicy()).toBe(false);
    expect(ignore).not.toHaveBeenCalled();
  });

  it("hides the overlay with 'off': every log is ignored once", () => {
    process.env.EXPO_PUBLIC_CC_LOG_BOX = 'off';
    const ignore = jest.spyOn(LogBox, 'ignoreAllLogs');

    expect(isLogBoxOverlayOff()).toBe(true);
    expect(applyLogBoxPolicy()).toBe(true);
    expect(ignore).toHaveBeenCalledTimes(1);
  });

  it('leaves the overlay on for any other value', () => {
    process.env.EXPO_PUBLIC_CC_LOG_BOX = '0';
    expect(isLogBoxOverlayOff()).toBe(false);

    process.env.EXPO_PUBLIC_CC_LOG_BOX = 'OFF';
    expect(isLogBoxOverlayOff()).toBe(false);
  });
});
