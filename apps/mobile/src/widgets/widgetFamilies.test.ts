import type { ConfigContext } from 'expo/config';

import appConfig from '../../app.config';

type WidgetEntry = { name: string; ios: { supportedFamilies: string[]; initialLayout: string } };

const plugin = (appConfig({ config: {} } as ConfigContext).plugins ?? []).find(
  (entry): entry is [string, { widgets: WidgetEntry[]; groupIdentifier: string; bundleIdentifier: string }] =>
    Array.isArray(entry) && entry[0] === 'expo-widgets',
);

describe('app.config: the expo-widgets entry (U-78)', () => {
  it('declares the four families of frames 85, 87 and 88 on the one calories widget', () => {
    const [widget] = plugin?.[1].widgets ?? [];
    expect(widget.name).toBe('CaloriesWidget');
    expect(widget.ios.supportedFamilies).toEqual(['systemSmall', 'systemMedium', 'accessoryCircular', 'accessoryRectangular']);
    expect(widget.ios.initialLayout).toBe('src/widgets/CaloriesWidget.tsx');
  });

  it('keeps the App Group and the extension id of the SwiftUI widget', () => {
    expect(plugin?.[1].groupIdentifier).toBe('group.com.nextlabs.coachcal');
    expect(plugin?.[1].bundleIdentifier).toBe('com.nextlabs.coachcal.CoachCalWidget');
  });

  it('keeps Live Activities switched on in Info.plist (the activity needs no widget entry)', () => {
    expect(appConfig({ config: {} } as ConfigContext).ios?.infoPlist?.NSSupportsLiveActivities).toBe(true);
  });
});
