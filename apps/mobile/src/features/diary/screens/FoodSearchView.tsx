/**
 * FoodSearchView.swift — the nav bar with the dismiss button and the target
 * meal title, the Search / Saved / Recent segment (DS `Segment`), the verbatim
 * empty state, the per-row add button, the dashed escape card (describe /
 * manual) and the persistent "Create custom food" row. The kcal footnote
 * collapses under ED-Safe into the serving size (EdSafeCollapse owns that
 * branch). With `onPickRow` the view is a picker: a row tap or its add button
 * hands the row to the caller instead of opening the manual-log sheet.
 */
import type { GroundedFood } from '@coachcal/api-contract';
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import type { CatalogRepository } from '../../../data/repos/catalogRepository';
import type { DiaryEntryDetail, DiaryEntryRepository } from '../../../data/repos/diaryEntryRepository';
import type { DiaryDetailRepository } from '../../../data/repos/diaryDetailRepository';
import type { Clock, IdGenerator } from '../../../data/repos/sqlDb';
import {
  EdSafeCollapse,
  GlassIconButton,
  Icon,
  SearchField,
  Segment,
  useEdSafeMode,
  useTokens,
} from '../../../design';

import { createManualLogSaver } from '../manualLogModel';
import type { SavedReceipt } from '../addFoodModel';
import { createFoodSearchModel, type FoodSearchModel, type FoodSearchRow } from '../foodSearchModel';
import { mealName } from '../diaryMath';
import { CustomFoodSheet } from './CustomFoodSheet';
import { ManualLogSheet } from './ManualLogSheet';

export type FoodSearchViewProps = {
  /** An already-created model; the route builds it over the real catalog. */
  model?: FoodSearchModel;
  mealSlot: string;
  catalog: CatalogRepository;
  userId: string;
  diaryEntries: DiaryEntryRepository;
  diaryDetails: DiaryDetailRepository;
  notify: () => void;
  now: Clock;
  newId: IdGenerator;
  /**
   * Picker mode (U-72's "Add a missing item"): present, a row tap or its add
   * button hands the row to the caller; absent, the row opens the manual-log
   * sheet as today.
   */
  onPickRow?: (row: FoodSearchRow) => void;
  /**
   * U-110 (the scan picker only — the diary route passes nothing): with it,
   * every query from two characters asks the server 300 ms after the last
   * keystroke and the grounded food shows as one row above the local rows.
   * `null` is a miss, a network error or an invalid response: no row, no
   * error text — the local rows keep working.
   */
  onSearch?: (query: string) => Promise<GroundedFood | null>;
  /** U-110: the query the picker opens on (the label of the item being replaced). */
  initialQuery?: string;
  /** The describe escape's hand-over into the scan flow's text mode. */
  onDescribe: () => void;
  onSaved: (receipt: SavedReceipt) => void;
  onDismiss: () => void;
};

type SearchSegment = 'search' | 'saved' | 'recent';

const SEGMENTS: ReadonlyArray<{ value: SearchSegment; label: string }> = [
  { value: 'search', label: 'Search' },
  { value: 'saved', label: 'Saved' },
  { value: 'recent', label: 'Recent' },
];

export function FoodSearchView({
  model: modelProp,
  mealSlot,
  catalog,
  userId,
  diaryEntries,
  diaryDetails,
  notify,
  now,
  newId,
  onPickRow,
  onSearch,
  initialQuery,
  onDescribe,
  onSaved,
  onDismiss,
}: FoodSearchViewProps) {
  const { colors, radius, typography } = useTokens();
  // The search presents as a full-screen Modal (the diary's search stack and
  // the scan picker), whose surface draws no top inset of its own: the bar
  // landed in the status-bar row (frame 15 keeps one). The window's top inset
  // is read from the root SafeAreaProvider expo-router mounts; a render
  // without a provider above it — the bare test renders — reads null and
  // stays at 0, exactly what those presentations drew before.
  const windowInsets = useContext(SafeAreaInsetsContext);
  // The model the route omits is built here over the injected catalog — the
  // FoodSearchRoute half of the Swift file.
  const model = useMemo(
    () => modelProp ?? createFoodSearchModel({ catalog }),
    [modelProp, catalog],
  );
  const saveManual = useMemo(
    () => createManualLogSaver({ userId, diaryEntries, diaryDetails, notify, now, newId }),
    [userId, diaryDetails, diaryEntries, notify, now, newId],
  );

  const [segment, setSegment] = useState<SearchSegment>('recent');
  const [manualRow, setManualRow] = useState<FoodSearchRow | null>(null);
  const [isCustomSheetPresented, setIsCustomSheetPresented] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // The compiler cannot see the model's in-place mutation, so the state rides the
  // immutable snapshot (the DiaryDayModel pattern; found in U-74 stage B when the
  // search field never updated on the Simulator).
  const { query, results, recents, saved } = useSyncExternalStore(
    model.subscribe,
    model.getSnapshot,
    model.getSnapshot,
  );

  const trimmed = query.trim();

  // U-110: the grounded server row. A generation token drops the answer of an
  // earlier query; not_found, a network error and an invalid response show no
  // row and no error text (the local rows still work). `onSearch` rides a ref:
  // the route's closure identity changes per opening, and the effect must run
  // on the query alone.
  const searchRef = useRef(onSearch);
  searchRef.current = onSearch;
  const [serverRow, setServerRow] = useState<{ query: string; food: GroundedFood } | null>(null);
  const serverGeneration = useRef(0);
  const serverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (searchRef.current === undefined) return;
    if (serverTimer.current !== null) clearTimeout(serverTimer.current);
    const mine = ++serverGeneration.current;
    if (trimmed.length < 2) {
      setServerRow(null);
      return;
    }
    serverTimer.current = setTimeout(() => {
      serverTimer.current = null;
      void searchRef.current?.(trimmed).then((food) => {
        if (serverGeneration.current !== mine) return;
        setServerRow(food === null ? null : { query: trimmed, food });
      }).catch(() => {
        // A failed ask is quiet: no row, no error text, the local rows carry on.
        if (serverGeneration.current === mine) setServerRow(null);
      });
    }, 300);
    return () => {
      if (serverTimer.current !== null) {
        clearTimeout(serverTimer.current);
        serverTimer.current = null;
      }
    };
  }, [trimmed]);

  /** Typing is a search: the segment follows the query out of Recent. */
  const onQueryChange = (text: string) => {
    model.setQuery(text);
    if (text.trim() !== '') {
      setSegment('search');
    }
  };

  // U-110: the picker opens on the replaced item's label — one seeding call at
  // mount, which also moves the segment to Search so the rows land in the list
  // they belong to.
  const initialQueryRef = useRef(false);
  useEffect(() => {
    if (initialQueryRef.current || initialQuery === undefined || initialQuery === '') return;
    initialQueryRef.current = true;
    onQueryChange(initialQuery);
    // Mount only: the route seeds the field once at the opening.
  }, []);

  /** Picker mode hands the row over; otherwise the row opens the manual log. */
  const openRow = (row: FoodSearchRow) => {
    if (onPickRow !== undefined) {
      onPickRow(row);
      return;
    }
    setManualRow(row);
  };

  const onManualSave = (detail: DiaryEntryDetail) => {
    if (isSaving) {
      return;
    }
    setIsSaving(true);
    void saveManual(detail).then((receipt) => {
      setIsSaving(false);
      setManualRow(null);
      onSaved(receipt);
    });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.grouped, paddingTop: windowInsets?.top ?? 0 }]}>
      {/* The frame's bar: the dismiss glass button (an X glyph) on the left and
          the target meal as the title — composed on GlassIconButton so the
          `search.back` identifier keeps its string on the X. */}
      <View style={styles.bar} testID="search">
        <GlassIconButton icon="x" accessibilityLabel="Close" testID="search.back" onPress={onDismiss} />
        <Text
          accessibilityRole="header"
          testID="search.title"
          style={[styles.barTitle, typography.headline, { color: colors.textPrimary }]}
        >
          {`Add to ${mealName(mealSlot)}`}
        </Text>
        <View style={styles.barSpacer} />
      </View>

      <View testID="search.field" style={styles.fieldWrapper}>
        <SearchField
          text={query}
          onChangeText={onQueryChange}
          placeholder="Search foods"
        />
      </View>

      <Segment
        options={SEGMENTS}
        value={segment}
        onChange={setSegment}
        variant="text"
        accessibilityLabel="Food list"
        testID="search.segment"
      />

      <ScrollView contentContainerStyle={styles.content}>
        {segment === 'search' && serverRow !== null ? (
          <ServerFoodRowCard row={serverRow} onPick={() => openRow(serverRowOf(serverRow))} />
        ) : null}
        {segment === 'recent' ? (
          <ListCard title="Recent">
            {recents.map((row) => (
              <FoodSearchRowView key={row.id} row={row} onOpen={() => openRow(row)} />
            ))}
          </ListCard>
        ) : segment === 'saved' ? (
          saved.length > 0 ? (
            <ListCard title="Saved">
              {saved.map((row) => (
                <FoodSearchRowView key={row.id} row={row} onOpen={() => openRow(row)} />
              ))}
            </ListCard>
          ) : null
        ) : trimmed === '' ? null : results.length === 0 ? (
          <View
            testID="search.emptyState"
            style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radius.lg }]}
          >
            <Text style={[typography.heading, { color: colors.textPrimary, textAlign: 'center' }]}>
              {`No results for \u201C${trimmed}\u201D`}
            </Text>
            <Text style={[typography.subhead, { color: colors.textSecondary, textAlign: 'center' }]}>
              {'Try a different search or create a custom food.'}
            </Text>
          </View>
        ) : (
          <ListCard title={`Results for \u201C${trimmed}\u201D`}>
            {results.map((row) => (
              <FoodSearchRowView key={row.id} row={row} onOpen={() => openRow(row)} />
            ))}
          </ListCard>
        )}

        <View style={[styles.escapeCard, { borderColor: colors.border, borderRadius: radius.md }]}>
          <Pressable
            accessibilityRole="button"
            testID="search.escape.describe"
            onPress={onDescribe}
            style={styles.escapeRow}
          >
            <Icon name="pencil" size={16} color={colors.accentInk} />
            <Text style={[styles.escapeText, { color: colors.textPrimary }]}>
              {"Can't find it? Describe it or log manually"}
            </Text>
            <Icon name="chev" size={12} color={colors.textTertiary} />
          </Pressable>
          <View style={[styles.escapeDivider, { backgroundColor: colors.separator }]} />
          <Pressable
            accessibilityRole="button"
            testID="search.escape.manual"
            onPress={() => setIsCustomSheetPresented(true)}
            style={styles.escapeRow}
          >
            <Text style={[styles.escapeManualText, { color: colors.accentInk }]}>Log manually</Text>
            <Icon name="chev" size={12} color={colors.textTertiary} />
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          testID="search.createCustom"
          onPress={() => setIsCustomSheetPresented(true)}
          style={[
            styles.createCustomRow,
            { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radius.md },
          ]}
        >
          <Icon name="plus" size={16} color={colors.textSecondary} />
          <Text style={[styles.createCustomText, { color: colors.textSecondary }]}>
            Create custom food
          </Text>
        </Pressable>
      </ScrollView>

      <Modal visible={manualRow !== null} animationType="slide" transparent onRequestClose={() => setManualRow(null)}>
        <View style={[styles.modalBackdrop, { backgroundColor: colors.background }]}>
          {manualRow !== null && (
            <ManualLogSheet
              row={manualRow}
              mealSlot={mealSlot}
              onSave={onManualSave}
              onDismiss={() => setManualRow(null)}
              newId={newId}
            />
          )}
        </View>
      </Modal>

      <Modal
        visible={isCustomSheetPresented}
        animationType="slide"
        transparent
        onRequestClose={() => setIsCustomSheetPresented(false)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: colors.background }]}>
          <CustomFoodSheet
            catalog={catalog}
            userId={userId}
            onCreated={() => {
              // The pending query re-runs and the Saved segment gains the row.
              void model.applySearch(model.getQuery());
              void model.loadSaved();
            }}
            onDismiss={() => setIsCustomSheetPresented(false)}
            now={now}
            newId={newId}
          />
        </View>
      </Modal>
      {/* The model publishes on every recents/results change; the
          subscription above re-renders this tree. */}
    </View>
  );
}

function ListCard({ title, children }: { title: string; children: React.ReactNode }) {
  const { colors, radius, typography } = useTokens();
  return (
    <View style={[styles.listCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radius.lg }]}>
      <Text style={[typography.headline, { color: colors.textPrimary }]}>{title}</Text>
      <View>{children}</View>
    </View>
  );
}

/** The source note of the grounded row: where the per-100g figures come from. */
const SOURCE_NOTE: Record<GroundedFood['source'], string> = {
  fdc: 'FoodData Central',
  off: 'Open Food Facts',
  fatsecret: 'FatSecret',
  cache: 'cached',
};

/** The server's grounded food as a picker row: the typed query is the label, the per-100g values the figures. */
function serverRowOf(server: { query: string; food: GroundedFood }): FoodSearchRow {
  return {
    id: `server:${server.food.cacheKey}`,
    name: server.query,
    kcal: server.food.per100g.kcal,
    proteinG: server.food.per100g.proteinG,
    carbsG: server.food.per100g.carbsG,
    fatG: server.food.per100g.fatG,
    fiberG: server.food.per100g.fiberG,
    basis: 'per_100g',
    servingGrams: null,
    isCustom: false,
  };
}

/** U-110: the one grounded row the server answered, above the local rows — the same row layout plus the source note. */
function ServerFoodRowCard({ row, onPick }: { row: { query: string; food: GroundedFood }; onPick: () => void }) {
  const { colors, radius, typography } = useTokens();
  const edSafe = useEdSafeMode();
  const note = SOURCE_NOTE[row.food.source];
  const footnote = `${row.food.per100g.kcal} kcal · ${Math.round(row.food.per100g.proteinG)}g protein · 100g · ${note}`;
  return (
    <View style={[styles.listCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radius.lg }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add food, ${row.query} from ${note}`}
        testID="search.serverRow"
        onPress={onPick}
        style={styles.foodRow}
      >
        <View style={styles.rowText}>
          <Text style={[typography.subhead, { color: colors.textPrimary }]} numberOfLines={1}>
            {row.query}
          </Text>
          <EdSafeCollapse>
            <Text style={[typography.footnote, { color: colors.textSecondary }]} numberOfLines={2}>
              {footnote}
            </Text>
          </EdSafeCollapse>
          {edSafe && (
            <Text style={[typography.footnote, { color: colors.textSecondary }]} numberOfLines={2}>
              {`100g · ${note}`}
            </Text>
          )}
        </View>
        <View style={[styles.addRow, { backgroundColor: colors.accentTint }]}>
          <Icon name="plus" size={15} color={colors.accentInk} />
        </View>
      </Pressable>
      {row.food.source === 'fatsecret' ? (
        // FatSecret Basic edition attribution (U-110 amendment): a quiet text
        // line wherever FatSecret content shows, linked to the platform page.
        // Text only: the badge is a Designer point.
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Powered by fatsecret"
          testID="foodSearch.attributionFatSecret"
          onPress={() => void Linking.openURL('https://platform.fatsecret.com').catch(() => undefined)}
          style={styles.attribution}
        >
          <Text style={[typography.caption, { color: colors.textSecondary }]}>Powered by fatsecret</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function FoodSearchRowView({
  row,
  onOpen,
}: {
  row: FoodSearchRow;
  onOpen: () => void;
}) {
  const { colors, typography } = useTokens();
  const edSafe = useEdSafeMode();
  const basis = row.basis === 'per_serving' ? 'serving' : '100g';
  const footnote = `${row.kcal} kcal · ${Math.round(row.proteinG)}g protein · ${basis}`;
  // The ED-safe slot: the serving size, or the basis string when the row has
  // no serving. The kcal figure returns in the same slot when the mode is off.
  // Temporary read until EdSafeAlternate (Worker-S1) reaches the branch.
  const servingFootnote = row.servingGrams !== null ? `${row.servingGrams} g` : basis;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Add food, ${row.name}`}
      testID="search.foodRow"
      onPress={onOpen}
      style={styles.foodRow}
    >
      <View style={styles.rowText}>
        <Text style={[typography.subhead, { color: colors.textPrimary }]} numberOfLines={1}>
          {row.name}
        </Text>
        <EdSafeCollapse>
          <Text style={[typography.footnote, { color: colors.textSecondary }]} numberOfLines={2}>
            {footnote}
          </Text>
        </EdSafeCollapse>
        {edSafe && (
          <Text style={[typography.footnote, { color: colors.textSecondary }]} numberOfLines={2}>
            {servingFootnote}
          </Text>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add ${row.name}`}
        testID={`search.addRow.${row.id}`}
        onPress={onOpen}
        style={[styles.addRow, { backgroundColor: colors.accentTint }]}
      >
        <Icon name="plus" size={15} color={colors.accentInk} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  barTitle: { flex: 1, textAlign: 'center' },
  barSpacer: { width: 44 },
  fieldWrapper: { marginHorizontal: 16, marginTop: 8 },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24, gap: 12 },
  emptyState: { borderWidth: 1, padding: 20, gap: 8, alignItems: 'center' },
  listCard: { borderWidth: 1, padding: 12, gap: 4 },
  foodRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  rowText: { flex: 1, gap: 2 },
  addRow: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  escapeCard: { borderWidth: 1, borderStyle: 'dashed' },
  escapeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  escapeText: { flex: 1, fontSize: 14, fontWeight: '500' },
  escapeDivider: { height: StyleSheet.hairlineWidth, marginHorizontal: 12 },
  escapeManualText: { flex: 1, fontSize: 14, fontWeight: '500' },
  createCustomRow: { borderWidth: 1, borderStyle: 'dashed', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  createCustomText: { fontSize: 14, fontWeight: '500' },
  attribution: { alignSelf: 'flex-start', paddingLeft: 12, paddingBottom: 4 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end' },
});
