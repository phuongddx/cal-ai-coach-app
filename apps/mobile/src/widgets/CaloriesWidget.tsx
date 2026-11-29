import {
  AccessoryWidgetBackground,
  Gauge,
  HStack,
  Image,
  Link,
  ProgressView,
  Spacer,
  Text,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  background,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  lineLimit,
  minimumScaleFactor,
  opacity,
  padding,
  progressViewStyle,
  scaleEffect,
  tint,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

/** One meal of the day as the widget payload carries it (the medium ED-Safe widget draws its slot rows from these). */
export type WidgetMeal = {
  title: string;
  /** 'breakfast' | 'lunch' | 'dinner' | 'snacks' (the diary's slot ids). */
  slot: string;
  /** ISO instant the meal was logged. */
  eatenAt: string;
  kcal: number;
  /** True once the server accepted the entry. */
  synced: boolean;
};

/**
 * Props pushed by the app through `WidgetSnapshotPublisher`. `date` is the local day key
 * (`YYYY-MM-DD`); an empty string means "no snapshot yet" and renders the placeholder.
 */
export type CaloriesWidgetProps = {
  date: string;
  consumedKcal: number;
  goalKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  proteinGoalG: number;
  carbsGoalG: number;
  fatGoalG: number;
  // The contract of the App Group payload (U-78). Every field below is optional here because a payload
  // written by an older build, and the placeholder, do not carry it: the widget treats "absent" as the default.
  /** The ED-Safe flag of the design system, read by the binding. The widget draws no kcal figure when true. */
  edSafeMode?: boolean;
  caloriesRemaining?: number;
  updatedAt?: string;
  /** Consecutive logged days (Today's "12-day streak"). */
  streakDays?: number;
  /** Share of the local day that has passed, 0..1: what the ED-Safe ring arcs at. */
  dayShare?: number;
  /** 'breakfast' | 'lunch' | 'dinner': the next meal by the clock (Today's "Dinner is next"). */
  nextSlot?: string;
  /** The last meals of the local day, oldest first, at most six. */
  meals?: WidgetMeal[];
};

/** Props the gallery and the first render use until the app publishes a snapshot. */
export const placeholderProps: CaloriesWidgetProps = {
  date: '',
  consumedKcal: 0,
  goalKcal: 2000,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
  proteinGoalG: 130,
  carbsGoalG: 210,
  fatGoalG: 70,
};

// The function below is serialized to a string and evaluated in the widget's own JS runtime.
// It may only use its two arguments and the `@expo/ui/swift-ui` components and modifiers that are
// rewritten to globals. No hooks, no async, no imports, no module-scope values: every token is
// declared inside the function body. Those literals mirror `src/design/tokens.ts` (the Ember chain) and
// `CaloriesWidget.test.tsx` fails if one drifts from it: the function cannot import the tokens.
//
// One widget, four families (U-78). The Lock Screen families draw in the system's vibrant mode over
// `AccessoryWidgetBackground`, so they carry no colour of their own.
//
// ED-Safe (rule 20): the function reads the `edSafeMode` flag of the payload and never a kilocalorie value to
// decide what to hide. Under the flag no kilocalorie figure is drawn and none is spoken.
const CaloriesWidget = (props: CaloriesWidgetProps, environment: WidgetEnvironment) => {
  'widget';

  // One ember surface in every appearance (frames 85, 87 and 104 draw one): the system appearance changes nothing
  // here, so the text and the macro bars are the dark-mode Ember tokens that sit on that surface.
  const surface = '#141210';
  const glow = 'rgba(255, 106, 0, 0.30)';
  const textPrimary = '#F7F5F2';
  const textSecondary = '#ABA6A0';
  const accent = '#FF6A00';
  const accentInk = '#141210';
  const protein = '#6EA8FF';
  const carbs = '#3CCFBE';
  const fat = '#B794FF';

  const family = environment.widgetFamily;
  const isAccessory = family === 'accessoryCircular' || family === 'accessoryRectangular';
  const edSafe = props.edSafeMode === true;

  const background_ = containerBackground(
    {
      type: 'radialGradient',
      colors: [glow, surface],
      center: { x: 0.9, y: 0.05 },
      startRadius: 0,
      endRadius: 160,
    },
    'widget'
  );

  if (props.date === '') {
    if (isAccessory) {
      return (
        <ZStack>
          <AccessoryWidgetBackground />
          <Text modifiers={[font({ size: 11, weight: 'semibold' })]}>CoachCal</Text>
        </ZStack>
      );
    }
    return (
      <VStack spacing={4} modifiers={[background_, widgetURL('coachcal://')]}>
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(accent)]}>
          CoachCal
        </Text>
        <Text
          modifiers={[
            font({ size: 15, weight: 'semibold', design: 'rounded' }),
            foregroundStyle(textPrimary),
          ]}>
          Open CoachCal
        </Text>
      </VStack>
    );
  }

  const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
  const rounded = (value: number) => Math.max(0, Math.round(value));
  const thousands = (value: number) => String(rounded(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const consumed = Math.max(0, props.consumedKcal);
  const remaining = Math.max(0, Math.round(props.goalKcal - consumed));
  const consumedFraction = props.goalKcal > 0 ? clamp01(consumed / props.goalKcal) : 0;
  // The ED-Safe ring of Today arcs at the share of the day, never at calories.
  const dayShare = clamp01(props.dayShare ?? 0);
  const ringFraction = edSafe ? dayShare : consumedFraction;
  const streakDays = Math.max(0, Math.floor(props.streakDays ?? 0));
  const streakTitle = streakDays > 0 ? `${streakDays}-day streak` : 'No streak yet';

  // The Gauge's `currentValueLabel` slot did not draw on the first Simulator run (the ring showed
  // no number), so the number sits in a ZStack over a label-free Gauge. The circularCapacity style
  // draws about 58 points wide whatever `frame` says, so it is scaled up to the design size.
  // Deviation (owner): the stroke is the system's, not the 11 pt of frame 85.
  const ring = (size: number, numberSize: number) => (
    <ZStack
      modifiers={[
        frame({ width: size, height: size }),
        accessibilityLabel(edSafe ? 'On track today' : `${remaining} kilocalories left`),
      ]}>
      <Gauge
        value={ringFraction}
        modifiers={[
          gaugeStyle('circularCapacity'),
          tint(accent),
          frame({ width: 58, height: 58 }),
          scaleEffect(size / 58),
        ]}>
        <Text>{edSafe ? 'day' : 'kcal'}</Text>
      </Gauge>
      <VStack spacing={0}>
        <Text
          modifiers={[
            font({ size: edSafe ? numberSize * 0.7 : numberSize, weight: 'bold', design: 'rounded' }),
            foregroundStyle(textPrimary),
            lineLimit(1),
            minimumScaleFactor(0.6),
          ]}>
          {edSafe ? 'On track' : String(remaining)}
        </Text>
        {edSafe ? null : (
          <Text modifiers={[font({ size: 11, weight: 'regular' }), foregroundStyle(textSecondary)]}>
            kcal left
          </Text>
        )}
      </VStack>
    </ZStack>
  );

  const macroRow = (label: string, grams: number, goal: number, color: string) => (
    <VStack spacing={3}>
      <HStack>
        <Text modifiers={[font({ size: 12, weight: 'regular' }), foregroundStyle(textSecondary)]}>
          {label}
        </Text>
        <Spacer />
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(textPrimary)]}>
          {`${rounded(grams)}/${rounded(goal)} g`}
        </Text>
      </HStack>
      <ProgressView
        value={goal > 0 ? clamp01(grams / goal) : 0}
        modifiers={[progressViewStyle('linear'), tint(color)]}
      />
    </VStack>
  );

  // ED-Safe medium (frame 104): the plan's three slots, each logged (check + title), next, or open.
  // The app holds no count of meals the plan expects, so none is drawn ("2 of 3 meals" is dropped).
  const slotRow = (slot: string, label: string) => {
    const meal = (props.meals ?? []).find((m) => m.slot === slot);
    const isNext = meal === undefined && props.nextSlot === slot;
    return (
      <HStack spacing={6}>
        <Image
          systemName={meal === undefined ? 'circle' : 'checkmark.circle.fill'}
          size={13}
          color={meal === undefined ? textSecondary : accent}
        />
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(textPrimary)]}>
          {label}
        </Text>
        <Spacer />
        <Text
          modifiers={[
            font({ size: 12, weight: 'regular' }),
            foregroundStyle(textSecondary),
            lineLimit(1),
          ]}>
          {meal !== undefined ? meal.title : isNext ? 'Next' : ''}
        </Text>
      </HStack>
    );
  };

  // Deviation D14: a Link to the scan route (an App Intent needs a Swift target); the glyph is the SF
  // Symbol `viewfinder`, not the custom scan glyph of the design.
  const scanLink = (
    <Link destination="coachcal://scan">
      <HStack
        spacing={6}
        modifiers={[
          padding({ horizontal: 12, vertical: 7 }),
          background(accent),
          clipShape('capsule'),
          accessibilityLabel('Scan a meal'),
        ]}>
        <Image systemName="viewfinder" size={14} color={accentInk} />
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(accentInk)]}>
          Scan a meal
        </Text>
      </HStack>
    </Link>
  );

  if (family === 'accessoryCircular') {
    // Frame 88, vibrant: the ring with the number and LEFT; ED-Safe: the share of the day with no number.
    return (
      <ZStack modifiers={[accessibilityLabel(edSafe ? 'On track today' : `${remaining} kilocalories left`)]}>
        <AccessoryWidgetBackground />
        <Gauge
          value={ringFraction}
          modifiers={[gaugeStyle('circularCapacity'), frame({ width: 58, height: 58 })]}>
          <Text>{edSafe ? 'day' : 'kcal'}</Text>
        </Gauge>
        <VStack spacing={0}>
          <Text
            modifiers={[
              font({ size: edSafe ? 11 : 17, weight: 'bold', design: 'rounded' }),
              lineLimit(1),
              minimumScaleFactor(0.6),
            ]}>
            {edSafe ? 'On track' : String(remaining)}
          </Text>
          {edSafe ? null : <Text modifiers={[font({ size: 9, weight: 'semibold' })]}>LEFT</Text>}
        </VStack>
      </ZStack>
    );
  }

  if (family === 'accessoryRectangular') {
    // Frame 88: the streak with flame.fill, then "1,284 of 2,100 kcal" and the bar. ED-Safe: the streak only.
    return (
      <ZStack>
        <AccessoryWidgetBackground />
        <VStack spacing={3} modifiers={[padding({ horizontal: 8, vertical: 4 })]}>
          <HStack spacing={4}>
            <Image systemName="flame.fill" size={13} />
            <Text modifiers={[font({ size: 14, weight: 'semibold' }), lineLimit(1)]}>
              {streakTitle}
            </Text>
            <Spacer />
          </HStack>
          {edSafe ? null : (
            <Text modifiers={[font({ size: 12, weight: 'regular' }), opacity(0.8), lineLimit(1)]}>
              {`${thousands(consumed)} of ${thousands(props.goalKcal)} kcal`}
            </Text>
          )}
          {edSafe ? null : <ProgressView value={consumedFraction} modifiers={[progressViewStyle('linear')]} />}
        </VStack>
      </ZStack>
    );
  }

  if (family === 'systemMedium') {
    return (
      <HStack spacing={16} modifiers={[background_, widgetURL('coachcal://')]}>
        {ring(120, 26)}
        <VStack spacing={8}>
          {edSafe ? (
            <VStack spacing={6}>
              {slotRow('breakfast', 'Breakfast')}
              {slotRow('lunch', 'Lunch')}
              {slotRow('dinner', 'Dinner')}
            </VStack>
          ) : (
            <VStack spacing={8}>
              {macroRow('Protein', props.proteinG, props.proteinGoalG, protein)}
              {macroRow('Carbs', props.carbsG, props.carbsGoalG, carbs)}
              {macroRow('Fat', props.fatG, props.fatGoalG, fat)}
            </VStack>
          )}
          {scanLink}
        </VStack>
      </HStack>
    );
  }

  /* systemSmall, and the fallback for any other family. */
  return (
    <ZStack modifiers={[background_, widgetURL('coachcal://')]}>
      <VStack spacing={6}>
        <HStack>
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(accent)]}>
            CoachCal
          </Text>
          <Spacer />
        </HStack>
        {ring(96, 22)}
      </VStack>
    </ZStack>
  );
};

// The name must equal `name` of the widget entry in app.config.ts (expo-widgets plugin).
export default createWidget('CaloriesWidget', CaloriesWidget, placeholderProps);
