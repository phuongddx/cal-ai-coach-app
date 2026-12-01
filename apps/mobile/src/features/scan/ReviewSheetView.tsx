/**
 * Review (Ember frames 03-05): the confidence-badged, grams-editable meal review. Every kcal figure is recomputed
 * through KcalArithmetic from the CURRENT grams (the model selectors); the design components own the ED-safe
 * policy (`EdSafeCollapse` hides the kcal framing, `EdSafeNote` stands in for the total).
 *
 * One item is open at a time (the first, then the last one the person touched): open = typed grams field, −/+,
 * ruler. The others show their kcal line and a grams pill. An unresolved item always shows its explainer, the
 * report link and "Remove item"; Save names how many items still block it.
 */
import { useContext, useState, type ReactNode } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import {
  ConfidenceBadge,
  darkColors,
  EdSafeCollapse,
  EdSafeNote,
  GramsField,
  GramsRuler,
  Icon,
  PrimaryButton,
  radius,
  Segment,
  SheetHeader,
  size,
  space,
  typography,
  useTokens,
  withAlpha,
} from '../../design';
import { CorrectionCaptureView } from './CorrectionCaptureView';
import { ScanThumb } from './ScanThumb';
import { mealName, MEAL_SEGMENT_OPTIONS, SEARCH_FOR_ITEM } from './scanCopy';
import type { ScanModel } from './scanModel';
import type { MealSlot, PickedFood, ResultItem } from './scanTypes';
import { useScanState } from './useScanModel';

/**
 * What the route renders for "Add a missing item": the diary's food search in picker mode. `onPick` takes the
 * chosen row (a `FoodSearchRow` fits `PickedFood`), `onDismiss` closes the picker without adding anything.
 * `query` is U-110's seeded search: the label of the item being replaced, so the picker opens on it.
 */
export type ReviewPickerRender = (picker: {
  onPick: (row: PickedFood) => void;
  onDismiss: () => void;
  query?: string;
}) => ReactNode;

export type ReviewSheetViewProps = {
  model: ScanModel;
  onClose: () => void;
  /** Absent: the review has no ghost row (nothing to open). The route supplies the food search. */
  renderPicker?: ReviewPickerRender;
};

const RULER_MAX = 1000;

export function ReviewSheetView({ model, onClose, renderPicker }: ReviewSheetViewProps) {
  const { colors } = useTokens();
  // The route presents the review as a fullScreenModal, whose surface draws no top inset of its own: the
  // header landed in the status-bar row (U-72e pictures). The window's top inset is read from the root
  // SafeAreaProvider expo-router mounts; a bare test render has no provider, reads null and stays at 0
  // (the same read FoodSearchView makes since PR 90).
  const windowInsets = useContext(SafeAreaInsetsContext);
  const state = useScanState(model);
  const [correctionItemId, setCorrectionItemId] = useState<number | null>(null);
  const [touchedId, setTouchedId] = useState<number | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  // Set by "Fix it now: search for the right food": the picked row then replaces this item instead of joining the list.
  const [replacingId, setReplacingId] = useState<number | null>(null);
  const items = state.result?.items ?? [];
  const correctionItem = items.find((item) => item.id === correctionItemId) ?? null;
  // U-110: the picker's first query — the label of the item the picker is replacing (absent for "Add a
  // missing item"). Derived, not stored: the id is the one state, the label reads back off the item.
  const replacingItem = items.find((item) => item.id === replacingId) ?? null;
  const expandedId = items.some((item) => item.id === touchedId) ? touchedId : (items[0]?.id ?? null);
  // Every figure comes from the snapshot: a `model.method()` read here would be memoized by the React
  // Compiler on the model's identity and never refresh (U-72c, cause of the two compiled failures).
  const { review } = state;
  const blocked = review.unresolvedCount;
  const macros = review.macros;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <View testID="scan.headerPad" style={[styles.headerPad, { paddingTop: windowInsets?.top ?? 0 }]}>
        <SheetHeader
          title="Review"
          onBack={() => model.retake()}
          backAccessibilityLabel="Back to camera"
          onClose={onClose}
          closeAccessibilityLabel="Close"
          testID="scan.header"
          backTestID="scan.retake"
          titleTestID="scan.review"
          closeTestID="scan.close"
        />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.header}>
          <ScanThumb thumb={state.captureThumb} size={72} cornerRadius={18} tone="review" />
          <View style={styles.titleColumn}>
            <View style={styles.titleRow}>
              <TextInput
                testID="scan.titleField"
                accessibilityLabel="Meal name"
                placeholder="Meal name"
                placeholderTextColor={colors.text3}
                value={state.mealTitle}
                onChangeText={(title) => model.setMealTitle(title)}
                numberOfLines={1}
                style={[styles.title, { color: colors.text }]}
              />
              <Icon name="pencil" size={16} color={colors.text3} />
            </View>
            {state.result ? (
              <View testID="scan.badge" style={styles.badgeRow}>
                <ConfidenceBadge confidence={state.result.scanConfidence} copy="confidence" />
              </View>
            ) : null}
          </View>
        </View>

        <EdSafeCollapse>
          <View style={[styles.total, { backgroundColor: colors.grouped }]}>
            <View style={styles.flex}>
              <Text style={[typography.footnote, { color: colors.text2 }]}>Total · AI estimate</Text>
              <View style={styles.totalRow}>
                <Text testID="scan.totalKcal" style={[styles.totalNumber, { color: colors.text }]}>
                  {review.mealKcal}
                </Text>
                <Text style={[typography.headline, { color: colors.text2 }]}>kcal</Text>
              </View>
            </View>
            <View testID="scan.macros" style={styles.macros}>
              <MacroDot color={colors.protein} text={`P ${macros.proteinG} g`} />
              <MacroDot color={colors.carbs} text={`C ${macros.carbsG} g`} />
              <MacroDot color={colors.fat} text={`F ${macros.fatG} g`} />
            </View>
          </View>
        </EdSafeCollapse>
        <EdSafeNote
          icon="leaf"
          title="A balanced plate: protein, carbs and veg."
          body="Numbers are hidden in ED-Safe mode."
          testID="scan.edSafeNote"
        />

        {items.length > 0 ? (
          <Text style={[typography.footnote, styles.sectionHead, { color: colors.text2 }]}>
            {`${items.length} ${items.length === 1 ? 'item' : 'items'} · tap grams to type`}
          </Text>
        ) : null}
        {items.map((item) => (
          <ItemCard
            key={item.id}
            model={model}
            item={item}
            kcal={review.itemKcal[item.id] ?? 0}
            expanded={item.id === expandedId}
            onExpand={() => setTouchedId(item.id)}
            onReport={() => setCorrectionItemId(item.id)}
            onSearchForItem={
              renderPicker
                ? () => {
                    setReplacingId(item.id);
                    setIsPickerOpen(true);
                  }
                : undefined
            }
          />
        ))}
        {renderPicker ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a missing item"
            testID="scan.addItem"
            onPress={() => {
              setReplacingId(null);
              setIsPickerOpen(true);
            }}
            style={[styles.ghost, { borderColor: colors.border }]}
          >
            <Icon name="plus" size={16} color={colors.text2} />
            <Text style={[typography.subhead, styles.ghostText, { color: colors.text2 }]}>Add a missing item</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={[styles.dock, { backgroundColor: colors.bg, borderTopColor: colors.border }]}>
        <Segment<MealSlot>
          variant="text"
          options={MEAL_SEGMENT_OPTIONS}
          value={state.mealSlot}
          onChange={(slot) => model.setMealSlot(slot)}
          accessibilityLabel="Meal"
          testID="scan.mealPicker"
        />
        <PrimaryButton
          title={blocked > 0 ? `Resolve ${blocked} ${blocked === 1 ? 'item' : 'items'} to save` : `Save to ${mealName(state.mealSlot)}`}
          testID="scan.save"
          disabled={!review.isSaveEnabled}
          action={() => {
            void model.save();
          }}
        />
      </View>

      <Modal visible={isPickerOpen} animationType="slide" onRequestClose={() => setIsPickerOpen(false)}>
        {isPickerOpen && renderPicker
          ? renderPicker({
              onPick: (row) => {
                const id = replacingId === null ? model.addItem(row) : model.replaceItem(replacingId, row);
                if (id !== null) setTouchedId(id);
                setReplacingId(null);
                setIsPickerOpen(false);
              },
              onDismiss: () => {
                setReplacingId(null);
                setIsPickerOpen(false);
              },
              query: replacingItem?.source.label,
            })
          : null}
      </Modal>

      <Modal visible={correctionItem !== null} transparent animationType="slide" onRequestClose={() => setCorrectionItemId(null)}>
        <View style={[styles.backdrop, { backgroundColor: withAlpha(darkColors.bg, 0.4) }]}>
          {correctionItem ? <CorrectionCaptureView
              model={model}
              itemId={correctionItem.id}
              onDismiss={() => setCorrectionItemId(null)}
              onEditGrams={setTouchedId}
              onSearchForFood={
                renderPicker
                  ? (itemId) => {
                      setReplacingId(itemId);
                      setIsPickerOpen(true);
                    }
                  : undefined
              }
            /> : null}
        </View>
      </Modal>
    </View>
  );
}

function MacroDot({ color, text }: { color: string; text: string }) {
  const { colors } = useTokens();
  return (
    <View style={styles.macroRow}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[typography.footnote, styles.macroText, { color: colors.text }]}>{text}</Text>
    </View>
  );
}

type ItemCardProps = {
  model: ScanModel;
  item: ResultItem;
  /** The item's kcal from the snapshot (recomputed from the current grams by the model). */
  kcal: number;
  expanded: boolean;
  onExpand: () => void;
  onReport: () => void;
  /** U-110: "Search for this item" under "Review needed" — opens the picker in replace mode. Absent (no picker wired): the row is not drawn. */
  onSearchForItem?: () => void;
};

function ItemCard({ model, item, kcal, expanded, onExpand, onReport, onSearchForItem }: ItemCardProps) {
  const { colors } = useTokens();
  // The short Low pill: a low confidence number, or an item the server could not ground (frame 04).
  const showLowPill = item.isUnresolved || item.source.confidence < 0.5;
  const id = String(item.id);
  return (
    <View
      testID={`scan.item.${item.id}`}
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: item.isUnresolved ? colors.error : colors.border, borderWidth: item.isUnresolved ? 1.5 : 1 },
      ]}
    >
      <View testID={`scan.itemHead.${item.id}`} style={styles.itemHead}>
        <View testID={`scan.itemLabel.${item.id}`} style={styles.flex}>
          <View style={styles.itemTitleRow}>
            <Text numberOfLines={1} style={[typography.headline, styles.shrink, { color: item.isUnresolved ? colors.errorInk : colors.text }]}>
              {item.source.label}
            </Text>
            {showLowPill ? <ConfidenceBadge confidence={item.source.confidence} compact copy="tier" tier="low" /> : null}
          </View>
          {item.isUnresolved ? (
            <Text testID={`scan.reviewNeeded.${item.id}`} style={[typography.caption, { color: colors.errorInk }]}>
              Review needed
            </Text>
          ) : item.correction ? (
            <Text style={[typography.caption, { color: colors.infoInk }]}>Report noted</Text>
          ) : null}
          {item.isUnresolved && onSearchForItem !== undefined ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={SEARCH_FOR_ITEM}
              testID={`scan.review.searchForItem.${item.id}`}
              onPress={onSearchForItem}
              style={styles.searchForRow}
            >
              <Icon name="search" size={14} color={colors.accentInk} />
              <Text style={[typography.footnote, { color: colors.accentInk }]}>{SEARCH_FOR_ITEM}</Text>
            </Pressable>
          ) : null}
          <EdSafeCollapse>
            {expanded ? null : (
              <Text testID={`scan.itemKcal.${item.id}`} style={[typography.subhead, styles.tabular, { color: colors.text2 }]}>
                {`${kcal} kcal`}
              </Text>
            )}
            {item.source.hiddenFatLikely ? (
              <Text testID={`scan.hiddenFat.${item.id}`} style={[typography.footnote, { color: colors.cautionInk }]}>
                includes hidden fat
              </Text>
            ) : null}
          </EdSafeCollapse>
        </View>
        {expanded ? (
          // Frame 03: the open item right-aligns its kcal in the head row.
          <EdSafeCollapse>
            <Text testID={`scan.itemKcal.${item.id}`} style={[typography.headline, styles.tabular, styles.kcalRight, { color: colors.text }]}>
              {`${kcal} kcal`}
            </Text>
          </EdSafeCollapse>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.source.label}, ${item.grams} grams`}
            accessibilityHint="Edit grams"
            testID={`scan.grams.${item.id}`}
            onPress={onExpand}
            style={[styles.gramsPill, { backgroundColor: colors.fill }]}
          >
            <Text style={[typography.subhead, styles.gramsPillText, { color: colors.text }]}>{`${item.grams} g`}</Text>
          </Pressable>
        )}
      </View>

      {item.isUnresolved ? (
        <Text style={[typography.footnote, { color: colors.text2 }]}>
          We couldn't tell what this is. Photo estimates often miss oils and sauces, so report a problem with it, or remove it to continue.
        </Text>
      ) : null}

      {expanded ? (
        <View style={styles.editor}>
          <GramsField id={id} value={item.grams} onValueChange={(grams) => model.setGrams(grams, item.id)} />
          <GramsRuler
            value={item.grams}
            onChange={(grams) => model.setGrams(grams, item.id)}
            min={0}
            max={Math.max(RULER_MAX, item.grams)}
            accessibilityLabel={`Grams of ${item.source.label}`}
            testID={`scan.grams.${item.id}.ruler`}
          />
        </View>
      ) : null}

      {expanded || item.isUnresolved ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Report a problem"
          testID={`scan.fixIssue.${item.id}`}
          onPress={onReport}
          style={styles.report}
        >
          <Text style={[typography.footnote, styles.underline, { color: colors.text2 }]}>Report a problem</Text>
        </Pressable>
      ) : null}

      {item.isUnresolved ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.source.label}`}
          testID={`scan.removeItem.${item.id}`}
          onPress={() => model.removeItem(item.id)}
          style={styles.remove}
        >
          <Text style={[typography.subhead, styles.removeText, { color: colors.errorInk }]}>Remove item</Text>
        </Pressable>
      ) : null}

      {item.source.source === 'fatsecret' ? (
        // FatSecret Basic edition attribution (U-110 amendment): a quiet text
        // line wherever FatSecret content shows, linked to the platform page.
        // Text only: the badge is a Designer point.
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Powered by fatsecret"
          testID="scan.attributionFatSecret"
          onPress={() => void Linking.openURL('https://platform.fatsecret.com').catch(() => undefined)}
          style={styles.attribution}
        >
          <Text style={[typography.caption, { color: colors.text3 }]}>Powered by fatsecret</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  kcalRight: { textAlign: 'right' },
  headerPad: { paddingHorizontal: space.lg },
  body: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  titleColumn: { flex: 1, gap: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flex: 1, fontSize: 22, fontWeight: '700', padding: 0 },
  badgeRow: { flexDirection: 'row' },
  total: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.lg, padding: space.lg, gap: space.md },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.xs },
  totalNumber: { fontSize: 44, fontWeight: '700', fontVariant: ['tabular-nums'] },
  macros: { gap: space.sm },
  macroRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  macroText: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  sectionHead: { fontWeight: '600', paddingTop: space.xs },
  ghost: {
    minHeight: size.tap,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    padding: space.lg,
  },
  ghostText: { fontWeight: '600' },
  card: { borderRadius: radius.lg, padding: space.lg, gap: space.md },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  itemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  searchForRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: size.tap, justifyContent: 'center' },
  gramsPill: { minHeight: size.tap, minWidth: size.tap, borderRadius: radius.md, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  gramsPillText: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  editor: { gap: space.lg },
  report: { alignSelf: 'flex-start', minHeight: size.tap, justifyContent: 'center' },
  underline: { textDecorationLine: 'underline' },
  remove: { alignSelf: 'flex-start', minHeight: size.tap, justifyContent: 'center' },
  removeText: { fontWeight: '600' },
  attribution: { alignSelf: 'flex-start' },
  dock: { padding: space.lg, gap: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
});
