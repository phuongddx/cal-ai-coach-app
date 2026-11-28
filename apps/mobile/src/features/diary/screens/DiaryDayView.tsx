/**
 * DiaryDayView.swift — the day sheet: date pager, Eaten/Goal/Left summary,
 * the four meal sections with dashed add buttons, the exercise section, the
 * saved toast with Undo, the delete confirmation and the sheet stack (add
 * food, exercise). The delete/edit undo toasts queue; the window of each
 * counts from its own appearance. The kcal clauses collapse through
 * EdSafeCollapse — the components own that policy (I7); the feature holds no
 * ED-safe branch.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActionSheetIOS, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  ConfidenceBadge,
  DashedAddButton,
  EdSafeCollapse,
  FoodRow,
  GlassIconButton,
  Icon,
  Toast,
  glassIconButtonColors,
  useTokens,
  withAlpha,
  type IconName,
} from '../../../design';

import type { DiaryDeps } from '../deps';
import { mealName } from '../diaryMath';
import type { DiaryDayExercise, DiaryDayItem } from '../diarySnapshot';
import type { DiaryDayModel } from '../diaryDayModel';
import type { ScanMode, SavedReceipt } from '../addFoodModel';
import { AddFoodSheetRoute } from './AddFoodSheet';
import { DiaryEditSheet } from './DiaryEditSheet';
import { ExerciseLogSheet } from './ExerciseLogSheet';

export type DiaryDayViewProps = {
  model: DiaryDayModel;
  deps: DiaryDeps;
  /** The scan hand-over (the route file's navigation callback). */
  onCapture: (mode: ScanMode) => void;
};

const DAY_MS = 86_400_000;

/** The undo window of the delete and edit toasts (the d-deleted / d-saved frames: five seconds). */
const UNDO_WINDOW_MS = 5000;

/** The canvas's meal icons; the frames map the four slots sunrise, sun, moon, carrot. */
const SLOT_ICONS: Record<string, IconName> = {
  breakfast: 'sunrise',
  lunch: 'sun',
  dinner: 'moon',
  snacks: 'carrot',
};

/**
 * The undo toasts of the frames: the delete's (diary.toast.undo) and the edit
 * save's (diary.toast.undoEdit). They queue (the review correction): the
 * oldest shows first, each stays five seconds counted from the moment it
 * reaches the front, and the undo inside the window is a model write — after
 * the window the toast just leaves.
 */
type UndoToast =
  | { kind: 'delete'; item: DiaryDayItem }
  | { kind: 'edit'; prev: DiaryDayItem; name: string; grams: number };

export function DiaryDayView({ model, deps, onCapture }: DiaryDayViewProps) {
  const { colors, radius, space, typography } = useTokens();
  // The view draws the snapshot and nothing else: the model replaces it on every change (U-84).
  const snapshot = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);

  const [editItem, setEditItem] = useState<DiaryDayItem | null>(null);
  const [isExerciseSheetPresented, setIsExerciseSheetPresented] = useState(false);
  const [addFoodSlot, setAddFoodSlot] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<SavedReceipt | null>(null);
  const [undoQueue, setUndoQueue] = useState<UndoToast[]>([]);
  const currentUndo = undoQueue[0] ?? null;
  // The live queue through a ref (review note 5): a tap processed in the turn
  // where the front's timer fired reads the current front, not the render's.
  const undoQueueRef = useRef<UndoToast[]>([]);
  undoQueueRef.current = undoQueue;
  // The deferred action sheet's timer handle (review note 4): cleared when the
  // view unmounts, and the presentation checks the view is still there.
  const actionSheetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    // Set back to true on every mount: under StrictMode the first cleanup runs
    // before the real mount and would leave the flag false for good.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (actionSheetTimerRef.current !== null) {
        clearTimeout(actionSheetTimerRef.current);
        actionSheetTimerRef.current = null;
      }
    };
  }, []);

  // The five-second window of the toast at the front of the queue: it counts
  // from the moment THIS toast appeared (a later enqueue never resets it).
  // After it the toast leaves and the action is final.
  useEffect(() => {
    if (currentUndo === null) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setUndoQueue((queue) => queue.slice(1));
    }, UNDO_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [currentUndo]);

  const undo = (receipt: SavedReceipt) => {
    setSavedToast(null);
    for (const entryId of receipt.entryIds) {
      void model.deleteEntry(entryId);
    }
  };

  const enqueueUndo = (toast: UndoToast) => {
    setUndoQueue((queue) => [...queue, toast]);
  };

  /**
   * The front toast's undo: that one action, then the next toast's window.
   * The front comes from the live queue (the ref, review note 5), and the
   * slice applies only while that toast is still the head — a tap processed
   * in the turn where the front's timer fired cannot slice the queue twice.
   */
  const undoCurrent = () => {
    const front = undoQueueRef.current[0];
    if (front === undefined) {
      return;
    }
    setUndoQueue((queue) => (queue[0] === front ? queue.slice(1) : queue));
    if (front.kind === 'delete') {
      void model.undoDelete(front.item);
    } else {
      void model.writeEntry(front.prev.entry, front.prev.detail);
    }
  };

  /**
   * The d-delete confirmation: the system action sheet. The message keeps its
   * word — the undo of the frames follows the delete — and never carries a
   * kcal figure (ED-safe: the number hides in every mode, review correction).
   */
  const confirmDelete = (item: DiaryDayItem) => {
    const meal = mealName(item.mealSlot);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: `Delete ${item.title}?`,
        message: `This will remove it from ${meal}. You can undo for 5 seconds.`,
        options: ['Delete item', 'Cancel'],
        destructiveButtonIndex: 0,
        cancelButtonIndex: 1,
      },
      (buttonIndex) => {
        if (buttonIndex !== 0) {
          return;
        }
        void model.delete(item).then(() => {
          enqueueUndo({ kind: 'delete', item });
        });
      },
    );
  };

  const onManualSaved = (receipt: SavedReceipt) => {
    setAddFoodSlot(null);
    setSavedToast(receipt);
  };

  const onEditSaved = (prev: DiaryDayItem, grams: number, name: string) => {
    setEditItem(null);
    enqueueUndo({ kind: 'edit', prev, name, grams });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.grouped }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.datePager}>
          <GlassIconButton
            icon="back"
            accessibilityLabel="Previous day"
            testID="diary.previousDay"
            onPress={() => shiftDay(model, -1)}
          />
          <Text style={[typography.heading, { color: colors.textPrimary }]}>{snapshot.heading}</Text>
          {/* GlassIconButton cannot express `disabled`, which the next-day
              pager needs on today: the same DS glass tokens style a feature
              Pressable that carries the state (findings, U-74 §3). */}
          <NextDayGlassButton isToday={snapshot.isToday} onPress={() => shiftDay(model, 1)} />
        </View>

        <EdSafeCollapse>
          <View
            accessible
            accessibilityLabel={`Eaten ${snapshot.eatenKcal} of ${snapshot.goalKcal ?? 0}, ${snapshot.leftKcal ?? 0} remaining`}
            style={[
              styles.summaryCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radius.lg },
            ]}
          >
            <SummaryColumn title="Eaten" kcal={snapshot.eatenKcal} color={colors.textPrimary} />
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <SummaryColumn title="Goal" kcal={snapshot.goalKcal ?? 0} color={colors.textPrimary} />
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <SummaryColumn title="Left" kcal={snapshot.leftKcal ?? 0} color={colors.accentInk} />
          </View>
        </EdSafeCollapse>

        {snapshot.sections.map((section) => (
          <View key={section.slot}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitle}>
                <Icon name={SLOT_ICONS[section.slot] ?? 'fork'} size={16} color={colors.textPrimary} />
                <Text accessibilityRole="header" style={[typography.headline, { color: colors.textPrimary }]}>
                  {mealName(section.slot)}
                </Text>
              </View>
              <EdSafeCollapse>
                <Text style={[typography.subhead, { color: colors.textSecondary }]}>
                  {`${section.kcal} kcal`}
                </Text>
              </EdSafeCollapse>
            </View>
            {section.items.length > 0 && (
              <View style={[styles.sectionCard, { backgroundColor: colors.card, borderRadius: radius.lg }]}>
                {section.items.map((item) => (
                  <FoodItemRow
                    key={item.id}
                    item={item}
                    onEdit={() => setEditItem(item)}
                    onDelete={() => confirmDelete(item)}
                  />
                ))}
              </View>
            )}
            <View testID={`diary.addFood.${section.slot}`}>
              <DashedAddButton title={`Add ${section.slot}`} action={() => setAddFoodSlot(section.slot)} />
            </View>
          </View>
        ))}

        <View style={[styles.sectionHeader, styles.exerciseHeader]}>
          <Text accessibilityRole="header" style={[typography.headline, { color: colors.textPrimary }]}>
            Exercise
          </Text>
          <EdSafeCollapse>
            {snapshot.burnedKcal !== null && (
              <Text style={[typography.subhead, { color: colors.textSecondary }]}>
                {`\u2212${snapshot.burnedKcal} kcal`}
              </Text>
            )}
          </EdSafeCollapse>
        </View>
        {snapshot.exercises.map((exercise) => (
          <ExerciseRowView key={exercise.id} exercise={exercise} />
        ))}
        <View testID="diary.addExercise">
          <DashedAddButton title="Add exercise" action={() => setIsExerciseSheetPresented(true)} />
        </View>
      </ScrollView>

      {savedToast !== null && (
        <View style={styles.toastOverlay} pointerEvents="box-none" testID="diary.toast">
          <Toast
            title={`Saved to ${savedToast.mealName}`}
            kcalText={savedToast.kcalText ?? undefined}
            onUndo={() => undo(savedToast)}
            onDismiss={() => setSavedToast(null)}
          />
        </View>
      )}

      {currentUndo !== null && currentUndo.kind === 'delete' && (
        <View style={styles.toastOverlay} pointerEvents="box-none" testID="diary.toast.undo">
          <Toast
            title={`${currentUndo.item.title} deleted`}
            message={`Removed from ${mealName(currentUndo.item.mealSlot)}`}
            onUndo={undoCurrent}
          />
        </View>
      )}

      {currentUndo !== null && currentUndo.kind === 'edit' && (
        <View style={styles.toastOverlay} pointerEvents="box-none" testID="diary.toast.undoEdit">
          <Toast
            title="Changes saved"
            message={`${currentUndo.name} · ${currentUndo.grams} g`}
            onUndo={undoCurrent}
          />
        </View>
      )}

      <Modal
        visible={isExerciseSheetPresented}
        animationType="slide"
        transparent
        onRequestClose={() => setIsExerciseSheetPresented(false)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.background }]}>
          <ExerciseLogSheet model={model} onDismiss={() => setIsExerciseSheetPresented(false)} />
        </View>
      </Modal>

      <Modal
        visible={editItem !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setEditItem(null)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.background }]}>
          {editItem !== null && (
            <DiaryEditSheet
              item={editItem}
              model={model}
              onDismiss={() => setEditItem(null)}
              onSaved={onEditSaved}
              onDelete={(item) => {
                setEditItem(null);
                // The action sheet waits a tick: presenting it in the same
                // handler that closes the sheet swallows the presentation on
                // this iOS (the stage-B finding). The handle is kept and the
                // view's unmount clears it; a gone view never presents (note 4).
                actionSheetTimerRef.current = setTimeout(() => {
                  actionSheetTimerRef.current = null;
                  if (mountedRef.current) {
                    confirmDelete(item);
                  }
                }, 0);
              }}
            />
          )}
        </View>
      </Modal>

      <Modal
        visible={addFoodSlot !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setAddFoodSlot(null)}
      >
        {/* The edit sheet's presentation: a transparent Modal over a
            flex-end backdrop, so the large-detent Sheet gets the same top
            gap the edit sheet's capture shows (the U-74g finding: the
            non-transparent presentation drew the sheet edge-to-edge). */}
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.background }]}>
          {addFoodSlot !== null && (
            <AddFoodSheetRoute
              mealSlot={addFoodSlot}
              deps={deps}
              onSaved={onManualSaved}
              onDismiss={() => setAddFoodSlot(null)}
              onCapture={onCapture}
            />
          )}
        </View>
      </Modal>
    </View>
  );
}

/** Calendar-style day shift on the local calendar (local-midnight anchored). */
function shiftDay(model: DiaryDayModel, days: number): void {
  const day = model.getDay();
  model.selectDay(new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, day.getHours(), day.getMinutes()));
}

/** The next-day pager: the DS glass look with the `disabled` state GlassIconButton cannot carry. */
function NextDayGlassButton({ isToday, onPress }: { isToday: boolean; onPress: () => void }) {
  const { colors, isDark } = useTokens();
  const glass = glassIconButtonColors(colors, isDark, 'onSurface');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Next day"
      accessibilityState={{ disabled: isToday }}
      disabled={isToday}
      onPress={onPress}
      testID="diary.nextDay"
      style={[
        styles.pagerGlass,
        { backgroundColor: glass.background, borderColor: glass.border },
      ]}
    >
      <Icon name="chev" size={22} color={glass.glyph} />
    </Pressable>
  );
}

function SummaryColumn({ title, kcal, color }: { title: string; kcal: number; color: string }) {
  const { colors, typography } = useTokens();
  return (
    <View style={styles.summaryColumn}>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>{title}</Text>
      <Text style={[styles.summaryValue, typography.body, { color }]}>{kcal.toLocaleString('en-US')}</Text>
    </View>
  );
}

function FoodItemRow({
  item,
  onEdit,
  onDelete,
}: {
  item: DiaryDayItem;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { colors, typography } = useTokens();
  // The frame's row caption: the grams, then the source when the detail has
  // one and no confidence badge takes the slot. Show what the row has.
  const metaParts: string[] = [];
  if (item.grams !== null) {
    metaParts.push(`${item.grams} g`);
  }
  if (item.confidence === null && item.source === 'manual') {
    // Every manual log is logged from the search flow (FoodSearchView is the
    // only ManualLogSheet entry), so its frame caption is "from search".
    metaParts.push('from search');
  }
  const time = item.loggedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  // The "Edited" label of the d-saved frames: the entry's local update after
  // its creation (the only local update path is the edit sheet). Persisted by
  // the mirror row itself, so it survives a relaunch.
  const edited = item.entry.updatedAt.getTime() > item.entry.createdAt.getTime();
  return (
    <View testID={`diary.editFood.${item.id}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit, ${item.title}`}
        testID="diary.foodRow"
        onPress={onEdit}
        onLongPress={onDelete}
      >
        <FoodRow
          title={item.title}
          meta={metaParts.length > 0 ? metaParts.join(' · ') : time}
          kcal={item.kcal ?? undefined}
          compactBadge={
            item.confidence !== null ? <ConfidenceBadge confidence={item.confidence} compact /> : undefined
          }
          syncPending={!item.isSynced}
          chip={edited ? 'Edited' : undefined}
          chipTestID={edited ? `diary.editedChip.${item.id}` : undefined}
        />
      </Pressable>
    </View>
  );
}

function ExerciseRowView({ exercise }: { exercise: DiaryDayExercise }) {
  const { colors, typography } = useTokens();
  return (
    <View accessible testID="diary.exerciseRow" style={styles.exerciseRow}>
      <View style={[styles.exerciseTile, { backgroundColor: colors.fill, borderRadius: 10 }]}>
        <Icon name="run" size={16} color={colors.textTertiary} />
      </View>
      <View style={styles.exerciseText}>
        <Text style={[typography.headline, { color: colors.textPrimary }]} numberOfLines={1}>
          {titleCase(exercise.type)}
        </Text>
        <Text style={[typography.footnote, { color: colors.textSecondary }]}>
          {`${exercise.durationMin} min`}
        </Text>
      </View>
      <EdSafeCollapse>
        {exercise.kcalBurned !== null && (
          <Text
            style={[styles.exerciseKcal, typography.body, { color: colors.textSecondary }]}
            accessibilityLabel={`${exercise.kcalBurned} kcal`}
          >
            {`${exercise.kcalBurned}`}
          </Text>
        )}
      </EdSafeCollapse>
    </View>
  );
}

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // paddingTop 32 clears the native formSheet's grabber (frame 10 keeps the
  // date pager and the summary card below it; 8 put the pager under the
  // grabber and, scrolled, the grabber over the Goal label).
  content: { paddingHorizontal: 16, paddingTop: 32, paddingBottom: 32, gap: 16 },
  datePager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pagerGlass: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, padding: 16 },
  summaryColumn: { flex: 1, alignItems: 'center', gap: 2 },
  summaryValue: { fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  divider: { width: StyleSheet.hairlineWidth, height: 36 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionCard: { overflow: 'hidden', paddingHorizontal: 12 },
  exerciseHeader: { marginTop: 8 },
  exerciseRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  exerciseTile: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  exerciseText: { flex: 1, gap: 2 },
  exerciseKcal: { fontWeight: '500', fontVariant: ['tabular-nums'] },
  toastOverlay: { position: 'absolute', top: 8, left: 16, right: 16 },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end' },
});
