import { HStack, Image, Link, ProgressView, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  activityBackgroundTint,
  background,
  clipShape,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  opacity,
  padding,
  progressViewStyle,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity } from 'expo-widgets';

/**
 * The content state of the scan Live Activity (U-78). `caloriesRemaining` and `isEdSafe` are the old contract and keep
 * their names; the rest is new. `thumbUri` is a `file://` URI inside the App Group container (`scanActivity.ts` writes
 * it): the activity runs in another process and cannot read the app's own cache.
 */
export type ScanLiveActivityProps = {
  caloriesRemaining: number;
  isEdSafe: boolean;
  /** 'processing' | 'ready' | 'failed' */
  stage: string;
  mealSlot: string;
  thumbUri: string | null;
  title: string | null;
  kcal: number | null;
  /** 'high' | 'medium' | 'low' */
  confidence: string | null;
  itemCount: number | null;
  failureReason: string | null;
};

// Serialized to a string and evaluated in the widget runtime: only the two arguments and the swift-ui globals,
// no imports and no module-scope values. The hex literals mirror the dark Ember tokens and
// `ScanLiveActivity.test.tsx` fails if one drifts. The activity is always drawn on the ember surface (frames 89-91,
// 105-107), whatever the system appearance.
//
// ED-Safe (rule 20): the function reads the `isEdSafe` flag, never a kilocalorie value, to decide what to hide. Under
// the flag no kilocalorie figure is drawn or spoken: the ready card says "3 items" and keeps the confidence badge.
//
// Owner decision: the processing card says "Reading your plate" with a bar that carries no number: no "step N of 3" and
// no "~3 s".
const ScanLiveActivity = (props: ScanLiveActivityProps) => {
  'widget';

  const surface = '#141210';
  const textPrimary = '#F7F5F2';
  const textSecondary = '#ABA6A0';
  const accent = '#FF6A00';
  const accentInk = '#141210';
  const track = '#3A342F';
  const success = '#4ADE80';
  const caution = '#FFD43B';
  const danger = '#FF7088';

  const stage = props.stage;
  const edSafe = props.isEdSafe === true;
  const itemsText =
    props.itemCount === null || props.itemCount === undefined
      ? ''
      : `${props.itemCount} ${props.itemCount === 1 ? 'item' : 'items'}`;
  const hasKcal = !edSafe && props.kcal !== null && props.kcal !== undefined;
  const kcalText = hasKcal ? `${Math.round(Number(props.kcal))} kcal` : '';
  const tier = props.confidence === 'high' || props.confidence === 'medium' || props.confidence === 'low' ? props.confidence : null;
  const tierColor = tier === 'high' ? success : tier === 'medium' ? caution : danger;
  const tierWord = tier === 'high' ? 'High' : tier === 'medium' ? 'Medium' : 'Low';
  const title = props.title === null || props.title === undefined || props.title === '' ? 'Your meal' : props.title;

  const tile = (
    <ZStack modifiers={[frame({ width: 28, height: 28 }), background(accent), clipShape('roundedRectangle', 8)]}>
      <Image systemName="viewfinder" size={16} color={accentInk} />
    </ZStack>
  );

  const thumb = (dimmed: boolean) =>
    props.thumbUri === null || props.thumbUri === undefined ? (
      <ZStack modifiers={[frame({ width: 56, height: 56 }), background(track), clipShape('roundedRectangle', 12), opacity(dimmed ? 0.5 : 1)]}>
        <Image systemName="fork.knife" size={20} color={textSecondary} />
      </ZStack>
    ) : (
      <Image
        uiImage={props.thumbUri}
        modifiers={[frame({ width: 56, height: 56 }), clipShape('roundedRectangle', 12), opacity(dimmed ? 0.5 : 1)]}
      />
    );

  const badge = (word: string) => (
    <HStack
      spacing={4}
      modifiers={[padding({ horizontal: 8, vertical: 2 }), background(track), clipShape('capsule'), accessibilityLabel(`${word} confidence`)]}>
      <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(tierColor)]}>{word}</Text>
    </HStack>
  );

  const button = (label: string, fill: string, ink: string) => (
    <Link destination="coachcal://scan">
      <HStack
        modifiers={[
          frame({ minHeight: 44 }),
          padding({ horizontal: 20 }),
          background(fill),
          clipShape('capsule'),
          accessibilityLabel(label),
        ]}>
        <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(ink)]}>{label}</Text>
      </HStack>
    </Link>
  );

  const bar = (
    <ProgressView modifiers={[progressViewStyle('linear'), tint(accent)]} />
  );

  const processing = (
    <VStack spacing={10} alignment="leading" modifiers={[padding({ all: 16 }), activityBackgroundTint(surface)]}>
      <HStack spacing={10}>
        {tile}
        <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(textPrimary)]}>Reading your plate</Text>
        <Spacer />
      </HStack>
      <HStack spacing={12}>
        {props.thumbUri === null || props.thumbUri === undefined ? null : thumb(false)}
        {bar}
      </HStack>
    </VStack>
  );

  const ready = (
    <HStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint(surface)]}>
      {thumb(false)}
      <VStack spacing={4} alignment="leading">
        <HStack spacing={8}>
          <Text modifiers={[font({ size: 17, weight: 'semibold' }), foregroundStyle(textPrimary), lineLimit(1)]}>Ready to review</Text>
          {tier === null ? null : badge(tierWord)}
        </HStack>
        {hasKcal ? (
          <Text modifiers={[font({ size: 15, weight: 'semibold', design: 'rounded' }), foregroundStyle(textPrimary)]}>{kcalText}</Text>
        ) : (
          <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(textSecondary)]}>{itemsText}</Text>
        )}
      </VStack>
      <Spacer />
      {button('Review', accent, accentInk)}
    </HStack>
  );

  const failureBody =
    props.failureReason === null || props.failureReason === undefined ? 'Retake it or describe it.' : props.failureReason;
  const failed = (
    <HStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint(surface)]}>
      {thumb(true)}
      <VStack spacing={4} alignment="leading">
        <Text modifiers={[font({ size: 17, weight: 'semibold' }), foregroundStyle(textPrimary), lineLimit(1)]}>
          Couldn't read this photo
        </Text>
        <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(textSecondary), lineLimit(2)]}>{failureBody}</Text>
      </VStack>
      <Spacer />
      {button('Open', track, textPrimary)}
    </HStack>
  );

  const glyph = <Image systemName="viewfinder" size={16} color={accent} />;
  const ring = <ProgressView modifiers={[progressViewStyle('circular'), tint(accent)]} />;
  const readyMark = <Image systemName="checkmark.circle.fill" size={16} color={tier === null ? success : tierColor} />;
  const failMark = <Image systemName="exclamationmark.triangle.fill" size={16} color={danger} />;

  const banner = stage === 'ready' ? ready : stage === 'failed' ? failed : processing;
  const mark = stage === 'ready' ? readyMark : stage === 'failed' ? failMark : ring;

  const expandedTitle =
    stage === 'ready' ? 'Ready' : stage === 'failed' ? "Couldn't read this photo" : 'Reading your plate';
  const expandedDetail =
    stage === 'ready'
      ? hasKcal
        ? `${kcalText} · ${itemsText}`
        : itemsText
      : stage === 'failed'
        ? failureBody
        : '';

  return {
    banner,
    compactLeading: glyph,
    compactTrailing: stage === 'ready' && hasKcal ? <Text modifiers={[font({ size: 12, weight: 'semibold', design: 'rounded' }), foregroundStyle(textPrimary)]}>{kcalText}</Text> : mark,
    minimal: mark,
    expandedLeading: thumb(stage === 'failed'),
    expandedCenter: (
      <VStack spacing={2} alignment="leading">
        <HStack spacing={8}>
          <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(textPrimary)]}>{expandedTitle}</Text>
          {stage === 'ready' && tier !== null ? badge(`${tierWord} confidence`) : null}
        </HStack>
        {stage === 'ready' ? (
          <Text modifiers={[font({ size: 17, weight: 'semibold' }), foregroundStyle(textPrimary), lineLimit(1)]}>{title}</Text>
        ) : null}
        {stage === 'ready' && hasKcal ? (
          <HStack spacing={6}>
            <Text modifiers={[font({ size: 30, weight: 'bold', design: 'rounded' }), foregroundStyle(textPrimary)]}>{kcalText}</Text>
            <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(textSecondary)]}>{`· ${itemsText}`}</Text>
          </HStack>
        ) : expandedDetail === '' ? null : (
          <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(textSecondary), lineLimit(2)]}>{expandedDetail}</Text>
        )}
      </VStack>
    ),
    // Frame 90 draws the Review button at the trailing edge of the expanded island and nothing under the text: the
    // ready state fills `expandedTrailing` and leaves the bottom region out. The processing bar (frame 106) and the
    // failure's Open button (no expanded frame; the card of frame 107) stay at the bottom.
    ...(stage === 'ready' ? { expandedTrailing: button('Review', accent, accentInk) } : {}),
    ...(stage === 'ready' ? {} : { expandedBottom: stage === 'failed' ? button('Open', track, textPrimary) : bar }),
  };
};

export default createLiveActivity<ScanLiveActivityProps>('ScanLiveActivity', ScanLiveActivity);
