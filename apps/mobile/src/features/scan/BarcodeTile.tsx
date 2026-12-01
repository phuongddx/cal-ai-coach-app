/**
 * The barcode tile of the Analyzing screen (Ember frame 120 `a-barcode-nostages`): a 200 pt rounded square in
 * the light ember text colour holding the scanned code drawn as bars, with its digits under it. The bar
 * pattern is the design's (`screens-more.js`): widths in units of 2 px, a bar at every even index and a gap at
 * every odd one. The tile is the content of the 3 pt accent ring the view draws around it.
 */
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { useTokens } from '../../design';

export const BARCODE_TILE = 200;
const BARCODE_RADIUS = 32;
const BAR_UNIT = 2;
const BAR_HEIGHT = 78;
/** The design's pattern: bar, gap, bar, gap ... in units of `BAR_UNIT`. */
export const BAR_WIDTHS: readonly number[] = [3, 1, 2, 1, 1, 3, 2, 1, 1, 2, 3, 1, 1, 1, 2, 2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 1, 1, 3, 1, 2];

const BARS = (() => {
  let x = 0;
  const bars: { x: number; width: number }[] = [];
  BAR_WIDTHS.forEach((units, index) => {
    if (index % 2 === 0) bars.push({ x, width: units * BAR_UNIT });
    x += units * BAR_UNIT;
  });
  return { bars, width: x };
})();

/** GTIN-13 groups as printed on a pack (1-6-6: "4 006381 333931"); any other length stays as scanned. */
export function formatBarcodeDigits(digits: string): string {
  if (digits.length !== 13) return digits;
  return `${digits.slice(0, 1)} ${digits.slice(1, 7)} ${digits.slice(7)}`;
}

export function BarcodeTile({ digits }: { digits: string }) {
  const { colors } = useTokens();
  return (
    <View testID="scan.analyzing.barcodeTile" style={[styles.tile, { backgroundColor: colors.emberText }]}>
      <Svg width={BARS.width} height={BAR_HEIGHT} viewBox={`0 0 ${BARS.width} ${BAR_HEIGHT}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {BARS.bars.map((bar) => (
          <Rect key={bar.x} x={bar.x} y={0} width={bar.width} height={BAR_HEIGHT} fill={colors.ember} />
        ))}
      </Svg>
      <Text testID="scan.analyzing.barcodeDigits" style={[styles.digits, { color: colors.ember }]}>
        {formatBarcodeDigits(digits)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { width: BARCODE_TILE, height: BARCODE_TILE, borderRadius: BARCODE_RADIUS, alignItems: 'center', justifyContent: 'center', gap: 8, overflow: 'hidden' },
  digits: { fontSize: 13, fontWeight: '500', letterSpacing: 1.56, fontVariant: ['tabular-nums'] },
});
