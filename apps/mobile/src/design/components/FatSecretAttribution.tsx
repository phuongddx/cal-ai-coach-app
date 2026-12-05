/**
 * The fatsecret Platform API attribution (U-110 amendment 2). The official Web
 * Badge, byte-identical as downloaded from the policy page (see
 * apps/mobile/assets/brand/fatsecret/README.md) — placement and spacing are
 * the only things CoachCal chooses; the badge itself never changes. The white
 * badge shows on dark surfaces, the brand badge on light ones; if the image
 * fails to load, the policy's Attribution Snippet text takes its place, as a
 * link to the same page.
 */
import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text } from 'react-native';

import { space, typography, useTokens } from '../tokens';

const POLICY_URL = 'https://platform.fatsecret.com';
/** The exact alt text of the policy's badge snippet. */
const LABEL = 'Nutrition information provided by fatsecret Platform API';
/** The exact text of the policy's Attribution Snippet. */
const SNIPPET_TEXT = 'Powered by fatsecret Platform API';

// The badge at its official 212 x 40 px: 106 x 20 pt, never stretched. Metro
// resolves the @2x / @3x siblings of this require by screen scale.
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const BRAND_BADGE = require('../../../assets/brand/fatsecret/powered_by_fatsecret_horizontal_brand.png');
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const WHITE_BADGE = require('../../../assets/brand/fatsecret/powered_by_fatsecret_horizontal_white.png');

/** Which official badge a surface shows: white on dark, brand on light. */
export function badgeSource(isDark: boolean): number {
  return isDark ? WHITE_BADGE : BRAND_BADGE;
}

export function FatSecretAttribution() {
  const { isDark, colors } = useTokens();
  const [failed, setFailed] = useState(false);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={LABEL}
      testID="fatsecretAttribution"
      onPress={() => {
        // Best effort: the attribution never takes the screen down with it.
        try {
          void Linking.openURL(POLICY_URL).catch(() => undefined);
        } catch {
          // A closed Linking (a bare test render): the press stays quiet.
        }
      }}
      style={styles.row}
    >
      {failed ? (
        <Text style={[typography.caption, { color: colors.textSecondary }]}>{SNIPPET_TEXT}</Text>
      ) : (
        <Image
          source={badgeSource(isDark)}
          style={styles.badge}
          onError={() => setFailed(true)}
          testID="fatsecretAttribution.image"
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { alignSelf: 'flex-start', paddingVertical: space.xs },
  badge: { width: 106, height: 20 },
});
