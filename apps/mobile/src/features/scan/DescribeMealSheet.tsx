/**
 * DescribeMealSheet.swift, drawn from the Ember frames s-describe-light / s-describe-dark (typing, with the keyboard)
 * and s-describe-estimating: the text scan. Title with a close button (back to the camera), the field with the
 * helper line and the length over 500, the meal, the dock with "Estimate". While the text is analyzed the field is
 * read-only and the dock shows "Estimating…" and Cancel. Failures render the inline error card plus "Back to description".
 * The three suggestion chips add a prompt to the text. The dock line of frame 72 (U-108) draws above the
 * meal + Estimate row from a fresh successful `GET /v1/entitlement` read and stays hidden while the read
 * is unknown, failed, premium or signed out.
 */
import { useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ChipOption, darkColors, GlassIconButton, PrimaryButton, radius, Segment, Sheet, size, space, typography, useTokens } from '../../design';
import { useEntitlement } from '../billing/entitlementStore';
import { useAnalyzingTimeLine } from './AnalyzingView';
import { ScanErrorCard } from './CaptureViewfinderView';
import { drawableQuota, mealName, quotaLineText, MEAL_SEGMENT_OPTIONS } from './scanCopy';
import type { ScanModel } from './scanModel';
import type { MealSlot } from './scanTypes';
import { useScanState } from './useScanModel';

export const DESCRIBE_PLACEHOLDER = 'What did you eat? Describe the dish, portions, and anything hidden in it.';
export const DESCRIBE_HELPER = 'Amounts help: “1 cup”, “a palm-sized piece”.';
export const DESCRIBE_LIMIT = 500;

/** The suggestion chips of frames 72-73: each only adds a prompt for the user to finish; no data is invented. */
export const DESCRIBE_CHIPS = [
  { id: 'amount', title: '+ Amount', prompt: 'amount: ' },
  { id: 'cooked', title: '+ How it was cooked', prompt: 'how it was cooked: ' },
  { id: 'brand', title: '+ Brand', prompt: 'brand: ' },
] as const;

/** The description with a prompt added after a comma (none on an empty field), never past the limit. */
export function appendDescribePrompt(text: string, prompt: string): string {
  return insertDescribePrompt(text, prompt, text.length).text;
}

/**
 * The prompt inserted at the caret (frames 72-73: "insert a prompt at the caret"): after a comma when there is text
 * before the caret, with the text after the caret kept as it was. Returns the new text (never past the limit) and
 * the caret just after the prompt, where the user types the answer.
 */
export function insertDescribePrompt(text: string, prompt: string, caret: number): { text: string; caret: number } {
  const at = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, at).trimEnd();
  const after = text.slice(at);
  const head = `${before}${before.length === 0 ? '' : ', '}${prompt}`;
  const joined = `${head}${after}`.slice(0, DESCRIBE_LIMIT);
  return { text: joined, caret: Math.min(head.length, joined.length) };
}

export type DescribeMealSheetProps = {
  model: ScanModel;
  /** The error card's "Search manually": the route opens the food search. */
  onSearchManually?: () => void;
  /** The close button returns to the camera (the Describe chip of the viewfinder led here). */
  onBackToCamera?: () => void;
};

export function DescribeMealSheet({ model, onSearchManually, onBackToCamera }: DescribeMealSheetProps) {
  const { colors } = useTokens();
  const state = useScanState(model);
  const entitlement = useEntitlement();
  const quota = drawableQuota(entitlement);
  const [focused, setFocused] = useState(false);
  // The caret a chip inserts at. It is known only for the text the user typed in the field (or a chip wrote): with the
  // field untouched, or the text set from outside (model, test), no caret is known and a chip inserts at the end.
  const caretRef = useRef<number | null>(null);
  const caretTextRef = useRef<string | null>(null);
  // Set only to move the caret after a chip's prompt; cleared as soon as the field reports its selection.
  const [forcedSelection, setForcedSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const fieldRef = useRef<ComponentRef<typeof TextInput>>(null);
  const trimmed = state.describeText.trim();
  const estimating = state.phase.kind === 'analyzing';
  const failure = state.phase.kind === 'failed' ? state.phase.failure : null;

  return (
    <View style={[styles.root, { backgroundColor: darkColors.bg }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <Sheet style={styles.sheet} testID="scan.describe.sheet">
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" testID="scan.describeTitle" style={[styles.title, styles.flex, { color: colors.text }]}>
              Describe your meal
            </Text>
            <GlassIconButton icon="x" accessibilityLabel="Close" testID="scan.describe.close" onPress={() => onBackToCamera?.()} />
          </View>

          <ScrollView keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {estimating ? (
              <Text style={[typography.body, { color: colors.text2 }]}>
                We estimate each item and show how sure we are. You can fix anything before saving.
              </Text>
            ) : null}

            <TextInput
              ref={fieldRef}
              testID="scan.describeField"
              accessibilityLabel={DESCRIBE_PLACEHOLDER}
              placeholder={DESCRIBE_PLACEHOLDER}
              placeholderTextColor={colors.text3}
              value={state.describeText}
              editable={!estimating}
              onChangeText={(text) => {
                const next = text.slice(0, DESCRIBE_LIMIT);
                caretTextRef.current = next;
                model.setDescribeText(next);
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              selection={forcedSelection}
              onSelectionChange={(event) => {
                caretRef.current = event.nativeEvent.selection.start;
                setForcedSelection(undefined);
              }}
              multiline
              maxLength={DESCRIBE_LIMIT}
              selectionColor={colors.accent}
              style={[
                typography.body,
                styles.field,
                { color: colors.text, backgroundColor: colors.fill, borderColor: focused && !estimating ? colors.accent : 'transparent' },
              ]}
            />
            <View style={styles.helperRow}>
              <Text style={[typography.footnote, styles.flex, { color: colors.text2 }]}>{DESCRIBE_HELPER}</Text>
              <Text testID="scan.describe.counter" style={[typography.footnote, styles.tabular, { color: colors.text2 }]}>
                {`${state.describeText.length}/${DESCRIBE_LIMIT}`}
              </Text>
            </View>

            <View style={styles.chips}>
              {DESCRIBE_CHIPS.map((chip) => (
                <ChipOption
                  key={chip.id}
                  title={chip.title}
                  isSelected={false}
                  disabled={estimating}
                  testID={`scan.describe.chip.${chip.id}`}
                  onSelect={() => {
                    const known = caretTextRef.current === state.describeText ? caretRef.current : null;
                    const next = insertDescribePrompt(state.describeText, chip.prompt, known ?? state.describeText.length);
                    caretTextRef.current = next.text;
                    caretRef.current = next.caret;
                    model.setDescribeText(next.text);
                    setForcedSelection({ start: next.caret, end: next.caret });
                    fieldRef.current?.focus();
                  }}
                />
              ))}
            </View>

            <Text style={[typography.subhead, styles.section, { color: colors.text2 }]}>Meal</Text>
            <Segment<MealSlot>
              variant="text"
              options={MEAL_SEGMENT_OPTIONS}
              value={state.mealSlot}
              onChange={(slot) => {
                if (!estimating) model.setMealSlot(slot);
              }}
              accessibilityLabel="Meal"
              testID="scan.describe.mealPicker"
            />

            {estimating ? (
              <View testID="scan.describe.estimating" style={[styles.estimating, { backgroundColor: colors.fill }]}>
                <ActivityIndicator color={colors.accentInk} />
                <View style={styles.flex}>
                  <Text accessibilityRole="header" style={[typography.headline, { color: colors.text }]}>
                    Reading your description
                  </Text>
                  <EstimatingTimeLine />
                </View>
              </View>
            ) : null}
          </ScrollView>

          {estimating ? (
            <View style={styles.dockColumn}>
              <PrimaryButton title="Estimating..." testID="scan.describeSubmit" disabled action={() => undefined} />
              <Pressable accessibilityRole="button" testID="scan.cancel" onPress={() => model.cancelAnalyzing()} style={styles.cancel}>
                <Text style={[typography.headline, { color: colors.accentInk }]}>Cancel</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.dockColumn}>
              {quota !== null && (
                <Text testID="scan.quotaLine" style={[typography.footnote, { color: colors.text2 }]}>
                  {quotaLineText(mealName(state.mealSlot), quota)}
                </Text>
              )}
              <View style={styles.dockRow}>
                <Text testID="scan.describe.meal" style={[typography.subhead, styles.flex, { color: colors.text2 }]}>
                  {mealName(state.mealSlot)}
                </Text>
                <View style={styles.estimate}>
                  <PrimaryButton
                    title="Estimate"
                    testID="scan.describeSubmit"
                    disabled={trimmed.length === 0}
                    action={() => {
                      if (trimmed.length === 0) return;
                      model.analyzeDescription(trimmed);
                    }}
                  />
                </View>
              </View>
            </View>
          )}
        </Sheet>
      </KeyboardAvoidingView>

      {failure ? (
        <View style={styles.overlay} pointerEvents="box-none">
          <View style={styles.overlayColumn}>
            <ScanErrorCard failure={failure} onRetry={() => model.retry()} onSearchManually={() => onSearchManually?.()} />
            <Pressable accessibilityRole="button" testID="scan.describe.back" onPress={() => model.retry()} style={styles.back}>
              <Text style={[typography.subhead, { color: colors.text2 }]}>Back to description</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Mounted only while the wait runs, so the line counts from the start of the wait. */
function EstimatingTimeLine() {
  const { colors } = useTokens();
  const line = useAnalyzingTimeLine();
  return <Text style={[typography.subhead, { color: colors.text2 }]}>{line}</Text>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  sheet: { flex: 1, marginTop: space.xl },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md },
  title: { fontSize: 28, fontWeight: '700' },
  body: { gap: space.md, paddingBottom: space.lg },
  field: { padding: space.lg, borderRadius: radius.lg, borderWidth: 2, minHeight: 120, textAlignVertical: 'top' },
  helperRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tabular: { fontVariant: ['tabular-nums'] },
  section: { fontWeight: '600', paddingHorizontal: space.xs },
  estimating: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.lg, padding: space.lg },
  dockRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  estimate: { minWidth: 160 },
  dockColumn: { gap: space.xs },
  cancel: { minHeight: size.tap, alignItems: 'center', justifyContent: 'center' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', padding: space.lg },
  overlayColumn: { gap: space.md, alignItems: 'center' },
  back: { minHeight: size.tap, justifyContent: 'center' },
});
