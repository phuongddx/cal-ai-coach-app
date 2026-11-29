// `createLiveActivity` needs the expo-widgets native module: the double hands the serialized layout back.
jest.mock('expo-widgets', () => ({
  createLiveActivity: (name: string, layout: unknown) => ({ name, layout }),
}));

import { darkColors, lightColors } from '../design/tokens';
import activity, { type ScanLiveActivityProps } from './ScanLiveActivity';
import { evalLayout, find, modifiersOf, spokenAndDrawn, textOf, walk, type WidgetNode } from './widgetHarness';

const layout = (activity as unknown as { layout: unknown }).layout;

const base: ScanLiveActivityProps = {
  caloriesRemaining: 900,
  isEdSafe: false,
  stage: 'processing',
  mealSlot: 'lunch',
  thumbUri: null,
  title: null,
  kcal: null,
  confidence: null,
  itemCount: null,
  failureReason: null,
};
const ready: Partial<ScanLiveActivityProps> = {
  stage: 'ready',
  title: 'Chicken rice bowl',
  kcal: 624,
  confidence: 'high',
  itemCount: 3,
  thumbUri: 'file:///group/ExpoWidgets/scan-thumb-1.jpg',
};
const draw = (props: Partial<ScanLiveActivityProps>) =>
  evalLayout<Record<string, WidgetNode | undefined>>(layout, { ...base, ...props }, { colorScheme: 'dark' });

const destinations = (tree: unknown) => find(tree, 'Link').map((n) => String(n.props.destination));
const STEP_OR_ETA = /step|\b\d\s*(of|\/)\s*\d\b|~\s*\d\s*s\b/i;

describe('ScanLiveActivity: registration', () => {
  it('is registered as the ScanLiveActivity factory', () => {
    expect((activity as unknown as { name: string }).name).toBe('ScanLiveActivity');
  });

  it('fills every region the frames draw, per stage: frame 90 puts Review at the trailing edge and nothing at the bottom', () => {
    const common = ['banner', 'compactLeading', 'compactTrailing', 'minimal', 'expandedLeading', 'expandedCenter'];
    const ofStage = (props: Partial<ScanLiveActivityProps>) => Object.keys(draw(props)).sort();
    expect(ofStage(ready)).toEqual([...common, 'expandedTrailing'].sort());
    expect(ofStage({ stage: 'processing' })).toEqual([...common, 'expandedBottom'].sort());
    expect(ofStage({ stage: 'failed' })).toEqual([...common, 'expandedBottom'].sort());
  });

  it('the expanded Review button of the ready state is the button of the card: label, 44 pt, orange, the scan link', () => {
    const regions = draw(ready);
    expect(textOf(regions.expandedTrailing)).toEqual(['Review']);
    expect(destinations(regions.expandedTrailing)).toEqual(['coachcal://scan']);
    const [stack] = find(find(regions.expandedTrailing, 'Link')[0], 'HStack');
    expect(modifiersOf(stack).find((m) => m.modifier === 'frame')?.args[0]).toEqual({ minHeight: 44 });
    expect(modifiersOf(stack).find((m) => m.modifier === 'background')?.args[0]).toBe('#FF6A00');
    expect(regions.expandedBottom).toBeUndefined();
  });
});

describe('processing (frames 89, 105, 106)', () => {
  const regions = draw({ stage: 'processing', thumbUri: 'file:///group/ExpoWidgets/scan-thumb-1.jpg' });

  it('says "Reading your plate" and nothing else on the card', () => {
    expect(textOf(regions.banner)).toEqual(['Reading your plate']);
  });

  it('draws a bar that carries no number: an indeterminate linear progress view', () => {
    const bars = find(regions.banner, 'ProgressView');
    expect(bars).toHaveLength(1);
    expect(bars[0].props.value).toBeUndefined();
    expect(modifiersOf(bars[0]).find((m) => m.modifier === 'progressViewStyle')?.args[0]).toBe('linear');
  });

  it('shows no step count and no time estimate anywhere (owner decision)', () => {
    expect(spokenAndDrawn(regions).filter((line) => STEP_OR_ETA.test(line))).toEqual([]);
  });

  it('draws the scan glyph and a ring in the Dynamic Island, and the ring alone when minimal', () => {
    expect(find(regions.compactLeading, 'Image')[0].props.systemName).toBe('viewfinder');
    expect(find(regions.compactTrailing, 'ProgressView')).toHaveLength(1);
    expect(find(regions.minimal, 'ProgressView')).toHaveLength(1);
    expect(textOf(regions.minimal)).toEqual([]);
  });

  it('expands to the header and the bar', () => {
    expect(textOf(regions.expandedCenter)).toEqual(['Reading your plate']);
    expect(find(regions.expandedBottom, 'ProgressView')).toHaveLength(1);
  });

  it('draws the captured still from the App Group file when there is one', () => {
    expect(find(regions.banner, 'Image').some((n) => n.props.uiImage === 'file:///group/ExpoWidgets/scan-thumb-1.jpg')).toBe(true);
  });
});

describe('ready (frames 89, 90)', () => {
  const regions = draw(ready);

  it('draws the thumb, "Ready to review", the badge and the kilocalories', () => {
    expect(textOf(regions.banner)).toEqual(['Ready to review', 'High', '624 kcal', 'Review']);
    expect(find(regions.banner, 'Image')[0].props.uiImage).toBe(ready.thumbUri);
  });

  it('opens the scan flow from the Review button', () => {
    expect(destinations(regions.banner)).toEqual(['coachcal://scan']);
    expect(destinations(regions.expandedTrailing)).toEqual(['coachcal://scan']);
  });

  it('expands to "Ready", the confidence, the meal, the kilocalories and the item count', () => {
    expect(textOf(regions.expandedCenter)).toEqual(['Ready', 'High confidence', 'Chicken rice bowl', '624 kcal', '· 3 items']);
  });

  it('shows the kilocalories in the compact island and a check when minimal', () => {
    expect(textOf(regions.compactTrailing)).toEqual(['624 kcal']);
    expect(find(regions.minimal, 'Image')[0].props.systemName).toBe('checkmark.circle.fill');
  });

  it('speaks the tier of the badge', () => {
    expect(spokenAndDrawn(regions.banner)).toContain('High confidence');
  });

  it('draws a medium tier in the caution colour and a low tier in the error colour', () => {
    const colorOf = (confidence: string) => {
      const tree = draw({ ...ready, confidence });
      const word = find(tree.banner, 'Text').find((n) => n.props.children === (confidence === 'medium' ? 'Medium' : 'Low'));
      return modifiersOf(word as WidgetNode).find((m) => m.modifier === 'foregroundStyle')?.args[0];
    };
    expect(colorOf('medium')).toBe(darkColors.caution);
    expect(colorOf('low')).toBe(darkColors.error);
  });

  it('uses the singular for one item', () => {
    expect(textOf(draw({ ...ready, itemCount: 1, isEdSafe: true }).banner)).toContain('1 item');
  });
});

describe('ready under ED-Safe (frame 91)', () => {
  const regions = draw({ ...ready, isEdSafe: true });

  it('draws the item count in place of the kilocalories and keeps the badge and the Review button', () => {
    expect(textOf(regions.banner)).toEqual(['Ready to review', 'High', '3 items', 'Review']);
  });

  it('draws and speaks no kilocalorie figure in any region, even if the payload carries one', () => {
    const everything = spokenAndDrawn(regions).join(' ');
    expect(everything).not.toMatch(/kcal|kilocalor|624|\b900\b/i);
  });

  it('reads the flag of the payload, never a kilocalorie value', () => {
    expect(String(layout)).not.toMatch(/edSafeMode\s*\(/);
    expect(String(layout)).toMatch(/isEdSafe/);
  });
});

describe('failed (frame 107)', () => {
  const regions = draw({ stage: 'failed', failureReason: 'Retake it or describe it.', thumbUri: 'file:///group/ExpoWidgets/scan-thumb-1.jpg' });

  it('draws the dimmed thumb, the heading, the reason and the Open button', () => {
    expect(textOf(regions.banner)).toEqual(["Couldn't read this photo", 'Retake it or describe it.', 'Open']);
    const thumb = find(regions.banner, 'Image')[0];
    expect(modifiersOf(thumb).find((m) => m.modifier === 'opacity')?.args[0]).toBeLessThan(1);
  });

  it('opens the app at the scan flow', () => {
    expect(destinations(regions.banner)).toEqual(['coachcal://scan']);
  });

  it('falls back to a generic reason when the payload has none', () => {
    expect(textOf(draw({ stage: 'failed' }).banner)).toContain('Retake it or describe it.');
  });

  it('draws a warning mark in the island', () => {
    expect(find(regions.minimal, 'Image')[0].props.systemName).toBe('exclamationmark.triangle.fill');
  });
});

describe('the colours of the serialized function', () => {
  const hexes = new Set((String(layout).match(/#[0-9A-Fa-f]{6}\b/g) ?? []).map((c) => c.toUpperCase()));
  const upper = (c: string) => c.toUpperCase();
  const tokenValues = new Set(
    [...Object.values(lightColors), ...Object.values(darkColors)].filter((v): v is string => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)).map(upper),
  );

  it('every hex literal of the function is a value of tokens.ts', () => {
    expect([...hexes].filter((hex) => !tokenValues.has(hex))).toEqual([]);
  });

  it('names the dark Ember tokens for text, accent, track and the three status colours', () => {
    for (const hex of [
      darkColors.emberText,
      darkColors.emberText2,
      darkColors.accent,
      darkColors.emberTrack,
      darkColors.success,
      darkColors.caution,
      darkColors.error,
    ]) {
      expect(hexes).toContain(upper(hex));
    }
  });

  it('draws the surface and the ink on the accent from lightColors.ember (#141210): darkColors.ember is #1C1A18, not drawn', () => {
    expect(hexes).toContain(upper(lightColors.ember));
    expect(hexes).not.toContain(upper(darkColors.ember));
    expect(walk(draw(ready)).length).toBeGreaterThan(10);
  });
});
