/**
 * Analyzing (Ember frame 02; a barcode scan draws frame 120 instead, see below): a 200 pt thumb with a 3 pt accent ring and a soft glow, "Reading your plate",
 * a time line and a pinned Cancel, over the blurred capture (`BACKDROP_BLUR` with the `mediaScrimStrong`
 * token over it; no capture, no backdrop: the flat dark surface stays). The model reports no stages (the scan API answers in one
 * request), so there is no checklist: only observed facts are shown, and the one that changes is the
 * wait itself (`analyzingTimeLine`): a long wait never repeats a claim it has broken.
 *
 * A barcode scan (frame 120 `a-barcode-nostages`) takes no photo: no backdrop and no thumb, the flat dark surface, the
 * `BarcodeTile` in the same ring, and the title "Looking up the product". Cancel is the same; a lookup
 * starts no timer and keeps `ANALYZING_BARCODE_TIME_LINE`.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { darkColors, radius, size, space, useTokens, withAlpha } from '../../design';
import { BarcodeTile } from './BarcodeTile';
import { ScanThumb } from './ScanThumb';
import {
  ANALYZING_BARCODE_TIME_LINE,
  ANALYZING_BARCODE_TITLE,
  ANALYZING_TITLE,
  ANALYZING_SLOW_AFTER_MS,
  ANALYZING_VERY_SLOW_AFTER_MS,
  analyzingTimeLine,
} from './scanCopy';
import type { ScanModel } from './scanModel';
import { useScanState } from './useScanModel';

const THUMB = 200;
const RING = 3;
const THUMB_RADIUS = 32;
/** `Image.blurRadius` of the backdrop (U-95: 24, tried against frame 02 on the Simulator). */
export const BACKDROP_BLUR = 24;

export type AnalyzingViewProps = {
  model: ScanModel;
  /** `--ccDisableAnimations`: pins the glow and stops the pulse. */
  animationsDisabled?: boolean;
};

/** The time line of a running photo scan, counted from the mount: it changes at the two moments of `analyzingTimeLine`. */
export function useAnalyzingTimeLine(): string {
  const [waitMarkedMs, setWaitMarkedMs] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const timers = [ANALYZING_SLOW_AFTER_MS, ANALYZING_VERY_SLOW_AFTER_MS].map((ms) =>
      setTimeout(() => setWaitMarkedMs(Date.now() - startedAt), ms),
    );
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);
  return analyzingTimeLine(waitMarkedMs);
}

export function AnalyzingView({ model, animationsDisabled = false }: AnalyzingViewProps) {
  const { colors } = useTokens();
  const state = useScanState(model);
  const pulse = useRef(new Animated.Value(0.6)).current;
  const barcode = state.captureBarcode;
  const timeLine = useAnalyzingTimeLine();

  useEffect(() => {
    if (animationsDisabled) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.6, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [animationsDisabled, pulse]);


  return (
    <View style={[styles.root, { backgroundColor: darkColors.bg }]}>
      {barcode === null && state.captureThumb !== null ? (
        <View testID="scan.analyzing.backdrop" pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
          <Image testID="scan.analyzing.backdropImage" source={state.captureThumb} blurRadius={BACKDROP_BLUR} resizeMode="cover" style={styles.backdropImage} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: darkColors.mediaScrimStrong }]} />
        </View>
      ) : null}
      <View style={styles.column}>
        <View style={styles.spacer} />
        <View testID={barcode !== null ? 'scan.analyzing.ring' : 'scan.analyzing.thumb'} style={styles.thumbWrap}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.glow,
              { backgroundColor: withAlpha(colors.accent, 0.25), shadowColor: colors.accent, opacity: animationsDisabled ? 0.8 : pulse },
            ]}
          />
          <View style={[styles.ring, { borderColor: colors.accent }]}>
            {barcode !== null ? (
              <BarcodeTile digits={barcode} />
            ) : (
              <ScanThumb thumb={state.captureThumb} size={THUMB} cornerRadius={THUMB_RADIUS} tone="analyzing" />
            )}
          </View>
        </View>
        <View style={styles.headings}>
          <Text testID="scan.analyzing" accessibilityRole="header" style={[styles.heading, { color: colors.emberText }]}>
            {barcode !== null ? ANALYZING_BARCODE_TITLE : ANALYZING_TITLE}
          </Text>
          <Text style={[styles.subhead, { color: colors.emberText2 }]}>
            {barcode !== null ? ANALYZING_BARCODE_TIME_LINE : timeLine}
          </Text>
        </View>
        <View style={styles.spacer} />
        <Pressable
          accessibilityRole="button"
          testID="scan.cancel"
          onPress={() => model.cancelAnalyzing()}
          style={[styles.cancel, { backgroundColor: withAlpha(darkColors.elevated, 0.9) }]}
        >
          <Text style={[styles.cancelText, { color: colors.emberText }]}>Cancel</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  column: { flex: 1, alignItems: 'center', gap: space.xl2, paddingHorizontal: space.xl2, paddingBottom: space.xl3 },
  spacer: { flex: 1 },
  // Explicit size: the Simulator drew a blurred Image at its own height (600 pt) when only absoluteFill was set.
  backdropImage: { width: '100%', height: '100%' },
  thumbWrap: { width: THUMB + RING * 2, height: THUMB + RING * 2, alignItems: 'center', justifyContent: 'center' },
  glow: {
    position: 'absolute',
    width: THUMB + RING * 2,
    height: THUMB + RING * 2,
    borderRadius: THUMB_RADIUS + RING,
    shadowOpacity: 0.6,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 0 },
  },
  ring: { borderWidth: RING, borderRadius: THUMB_RADIUS + RING, overflow: 'hidden' },
  headings: { alignItems: 'center', gap: space.sm },
  heading: { fontSize: 28, fontWeight: '700' },
  subhead: { fontSize: 15, fontWeight: '400' },
  cancel: { minHeight: size.btn, alignSelf: 'stretch', borderRadius: radius.button, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 17, fontWeight: '600' },
});
