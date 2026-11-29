// `createWidget` needs the expo-widgets native module: the double hands the serialized layout back.
jest.mock('expo-widgets', () => ({
  createWidget: (name: string, layout: unknown, initialProps: unknown) => ({ name, layout, initialProps }),
}));

import { darkColors, lightColors } from '../design/tokens';
import widget, { type CaloriesWidgetProps } from './CaloriesWidget';
import { evalLayout, find, hasModifier, modifiersOf, spokenAndDrawn, textOf, walk, type WidgetNode } from './widgetHarness';

const layout = (widget as unknown as { layout: unknown }).layout;

const base: CaloriesWidgetProps = {
  date: '2026-11-27',
  consumedKcal: 1284,
  goalKcal: 2100,
  proteinG: 82,
  carbsG: 140,
  fatG: 38,
  proteinGoalG: 130,
  carbsGoalG: 210,
  fatGoalG: 70,
  edSafeMode: false,
  streakDays: 12,
  dayShare: 0.75,
  nextSlot: 'dinner',
  meals: [
    { title: 'Overnight oats', slot: 'breakfast', eatenAt: '2026-11-27T08:05:00.000Z', kcal: 310, synced: true },
    { title: 'Chicken rice bowl', slot: 'lunch', eatenAt: '2026-11-27T12:40:00.000Z', kcal: 624, synced: true },
  ],
};
const draw = (family: string, props: Partial<CaloriesWidgetProps> = {}, env: object = {}): WidgetNode =>
  evalLayout<WidgetNode>(layout, { ...base, ...props }, { colorScheme: 'dark', widgetFamily: family, ...env });

const KCAL = /kcal|kilocalor|\b816\b|1,284|2,100|1284|2100/i;
const urls = (tree: unknown) =>
  walk(tree).flatMap((n) => modifiersOf(n).filter((m) => m.modifier === 'widgetURL').map((m) => String(m.args[0])));

describe('CaloriesWidget: the layout is the serialized function', () => {
  it('is registered under the name of the app.config widget entry', () => {
    expect((widget as unknown as { name: string }).name).toBe('CaloriesWidget');
  });
});

describe('small widget (frame 85)', () => {
  const tree = draw('systemSmall');

  it('draws the CoachCal label, the kilocalories left on the ring and "kcal left"', () => {
    const text = textOf(tree);
    expect(text).toEqual(expect.arrayContaining(['CoachCal', '816', 'kcal left']));
  });

  it('draws the ring as the system circularCapacity gauge at the share eaten', () => {
    const [gauge] = find(tree, 'Gauge');
    expect(gauge.props.value).toBeCloseTo(1284 / 2100, 5);
    expect(modifiersOf(gauge).find((m) => m.modifier === 'gaugeStyle')?.args[0]).toBe('circularCapacity');
  });

  it('opens Today when it is tapped', () => {
    expect(urls(tree)).toEqual(['coachcal://']);
  });

  it('speaks the kilocalories left', () => {
    expect(spokenAndDrawn(tree)).toContain('816 kilocalories left');
  });

  it('draws the ember surface through containerBackground', () => {
    expect(hasModifier(tree, 'containerBackground')).toBe(true);
  });
});

describe('small widget, ED-Safe (frame 86)', () => {
  const tree = draw('systemSmall', { edSafeMode: true });

  it('draws "On track" and no kilocalorie figure, drawn or spoken', () => {
    expect(textOf(tree)).toContain('On track');
    expect(spokenAndDrawn(tree).join(' | ')).not.toMatch(KCAL);
  });

  it('arcs the ring at the share of the day, not at calories', () => {
    expect(find(tree, 'Gauge')[0].props.value).toBe(0.75);
  });

  it('speaks "On track today"', () => {
    expect(spokenAndDrawn(tree)).toContain('On track today');
  });
});

describe('medium widget (frame 87)', () => {
  const tree = draw('systemMedium');

  it('draws the ring, the three macro bars with their values and the Scan a meal link', () => {
    const text = textOf(tree);
    expect(text).toEqual(expect.arrayContaining(['816', 'Protein', '82/130 g', 'Carbs', '140/210 g', 'Fat', '38/70 g', 'Scan a meal']));
    expect(find(tree, 'ProgressView')).toHaveLength(3);
  });

  it('draws the ring at the 120 pt of frame 87 with a 26 pt number; the small ring stays at 96 pt until stage B', () => {
    const ringSize = (t: WidgetNode) => {
      const [gauge] = find(t, 'Gauge');
      const scale = modifiersOf(gauge).find((m) => m.modifier === 'scaleEffect')?.args[0] as number;
      return Math.round(58 * scale);
    };
    const numberSize = (t: WidgetNode, text: string) => {
      const node = find(t, 'Text').find((n) => textOf(n).includes(text));
      return (modifiersOf(node as WidgetNode).find((m) => m.modifier === 'font')?.args[0] as { size: number }).size;
    };
    expect(ringSize(tree)).toBe(120);
    expect(numberSize(tree, '816')).toBe(26);
    expect(ringSize(draw('systemSmall'))).toBe(96);
  });

  it('links Scan a meal to coachcal://scan with the viewfinder symbol (deviation D14)', () => {
    const [link] = find(tree, 'Link');
    expect(link.props.destination).toBe('coachcal://scan');
    expect(find(link, 'Image').map((i) => i.props.systemName)).toEqual(['viewfinder']);
  });
});

describe('medium widget, ED-Safe (frame 104)', () => {
  const tree = draw('systemMedium', { edSafeMode: true });

  it('draws the slot rows: logged with a check and the title, the next one as Next', () => {
    const text = textOf(tree);
    expect(text).toEqual(expect.arrayContaining(['Breakfast', 'Overnight oats', 'Lunch', 'Chicken rice bowl', 'Dinner', 'Next', 'Scan a meal']));
    expect(find(tree, 'Image').map((i) => i.props.systemName)).toEqual(['checkmark.circle.fill', 'checkmark.circle.fill', 'circle', 'viewfinder']);
  });

  it('draws no kilocalorie figure and no meal count, drawn or spoken', () => {
    const all = spokenAndDrawn(tree).join(' | ');
    expect(all).not.toMatch(KCAL);
    expect(all).not.toMatch(/\d of \d/);
    expect(find(tree, 'ProgressView')).toHaveLength(0);
  });
});

describe('Lock Screen widgets (frame 88)', () => {
  const env = { widgetRenderingMode: 'vibrant' };

  it('circular: the ring with the kilocalories left and LEFT over AccessoryWidgetBackground', () => {
    const tree = draw('accessoryCircular', {}, env);
    expect(textOf(tree)).toEqual(expect.arrayContaining(['816', 'LEFT']));
    expect(find(tree, 'AccessoryWidgetBackground')).toHaveLength(1);
  });

  it('circular, ED-Safe: On track on the share of the day, no figure', () => {
    const tree = draw('accessoryCircular', { edSafeMode: true }, env);
    expect(textOf(tree)).toContain('On track');
    expect(spokenAndDrawn(tree).join(' | ')).not.toMatch(KCAL);
    expect(find(tree, 'Gauge')[0].props.value).toBe(0.75);
  });

  it('rectangular: the streak with flame.fill, "1,284 of 2,100 kcal" and the bar', () => {
    const tree = draw('accessoryRectangular', {}, env);
    expect(textOf(tree)).toEqual(expect.arrayContaining(['12-day streak', '1,284 of 2,100 kcal']));
    expect(find(tree, 'Image').map((i) => i.props.systemName)).toEqual(['flame.fill']);
    expect(find(tree, 'ProgressView')).toHaveLength(1);
    expect(find(tree, 'AccessoryWidgetBackground')).toHaveLength(1);
  });

  it('rectangular, ED-Safe: the streak only', () => {
    const tree = draw('accessoryRectangular', { edSafeMode: true }, env);
    expect(textOf(tree)).toEqual(['12-day streak']);
    expect(find(tree, 'ProgressView')).toHaveLength(0);
  });

  it('rectangular says "No streak yet" before the first day', () => {
    expect(textOf(draw('accessoryRectangular', { streakDays: 0, edSafeMode: true }, env))).toEqual(['No streak yet']);
  });

  it('draws no colour of its own: the system renders it vibrant', () => {
    for (const family of ['accessoryCircular', 'accessoryRectangular']) {
      expect(hasModifier(draw(family, {}, env), 'foregroundStyle')).toBe(false);
    }
  });
});

describe('payloads of an older build and the placeholder', () => {
  it('draws the placeholder for a payload without a day', () => {
    expect(textOf(draw('systemSmall', { date: '' }))).toEqual(['CoachCal', 'Open CoachCal']);
  });

  it('draws a payload without the U-78 fields as a normal, non-ED-Safe widget', () => {
    const old: Partial<CaloriesWidgetProps> = { streakDays: undefined, dayShare: undefined, nextSlot: undefined, meals: undefined, edSafeMode: undefined };
    expect(textOf(draw('systemMedium', old))).toEqual(expect.arrayContaining(['816', 'Protein']));
    expect(textOf(draw('accessoryRectangular', old))).toContain('No streak yet');
  });
});

describe('the colours of the serialized function', () => {
  // The widget function cannot import tokens.ts (it runs in the widget's own JS runtime), so its literals mirror
  // the Ember chain. The drift guard runs both ways: every literal is a value of tokens.ts, and the named values
  // are present (a ninth literal that is no token, or a swap of two colours, fails).
  const hexes = String(layout).match(/#[0-9A-Fa-f]{6}\b/g) ?? [];
  const upper = (c: string) => c.toUpperCase();
  const literals = new Set(hexes.map(upper));
  const tokenValues = new Set(
    [...Object.values(lightColors), ...Object.values(darkColors)].filter((v): v is string => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)).map(upper),
  );

  it('every hex literal of the function is a value of tokens.ts', () => {
    expect([...literals].filter((literal) => !tokenValues.has(literal))).toEqual([]);
  });

  it('names the ember surface, the ember text, the accent and the ink, each from its own token', () => {
    expect(upper(darkColors.emberText)).toBe('#F7F5F2');
    expect(literals).toContain(upper(lightColors.ember)); // the ember surface of the frames, and the ink on the accent
    expect(literals).toContain(upper(darkColors.emberText));
    expect(literals).toContain(upper(darkColors.emberText2));
    expect(literals).toContain(upper(darkColors.accent));
  });

  it('draws no light-mode value: no light surface, no light secondary text, no light macro colour', () => {
    for (const lightOnly of [lightColors.protein, lightColors.carbs, lightColors.fat, lightColors.text2, lightColors.bg]) {
      expect(literals).not.toContain(upper(lightOnly));
    }
  });

  it('uses the dark-mode macro colours of tokens.ts for the macro bars, one per bar', () => {
    const bars = (tree: WidgetNode) => find(tree, 'ProgressView').map((bar) => modifiersOf(bar).find((m) => m.modifier === 'tint')?.args[0]);
    expect(bars(draw('systemMedium'))).toEqual([darkColors.protein, darkColors.carbs, darkColors.fat].map(upper));
  });

  it('the surface is the same in a light and a dark appearance: the two draws are identical', () => {
    for (const family of ['systemSmall', 'systemMedium', 'accessoryCircular', 'accessoryRectangular']) {
      for (const edSafeMode of [false, true]) {
        expect(JSON.stringify(draw(family, { edSafeMode }, { colorScheme: 'light' }))).toBe(JSON.stringify(draw(family, { edSafeMode }, { colorScheme: 'dark' })));
      }
    }
  });
});
