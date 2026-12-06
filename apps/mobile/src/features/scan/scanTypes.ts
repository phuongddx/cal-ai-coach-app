/**
 * The vocabulary of the scan flow (`ScanModel.swift`, `AppEnvironment.swift`): meal slots, scan modes,
 * the phase machine and the seams the model is built from. Pure types, no runtime imports.
 */
import type { EntitlementState, ScanRequest, ScanResponse } from '@coachcal/api-contract';

import type { DiaryEntry, EntryDetailUpsert } from '../../data/repos/diaryEntryRepository';
import type { PendingOp } from '../../data/repos/pendingOp';
import type { SavedMeal } from '../../data/repos/catalogRepository';

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snacks';
export const MEAL_SLOTS: readonly MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snacks'];

/** `ScanMode` of the Swift app: the viewfinder pills plus the describe (text) path. */
export type ScanMode = 'photo' | 'barcode' | 'label' | 'text';

/**
 * How a scan ended in `failed`. `barcodeNotFound` and `analysisFailure` are the scan's own answers;
 * the last three mean the request did not get as far as an answer, so their copy never blames the
 * photo: `serviceUnavailable` is the 502 `UPSTREAM_ERROR` (the vision model or the food data behind
 * the API did not answer), `requestTimedOut` the app's own deadline, `connectionLost` a request
 * that never reached the API.
 */
export type ScanFailure = 'barcodeNotFound' | 'analysisFailure' | 'serviceUnavailable' | 'requestTimedOut' | 'connectionLost';

export type ScanPhase =
  | { kind: 'capture' }
  | { kind: 'analyzing' }
  | { kind: 'review' }
  | { kind: 'saved' }
  /** `entitlement` is null when the 402 envelope carried none: the client never invents a limit. */
  | { kind: 'quotaReached'; entitlement: EntitlementState | null }
  | { kind: 'failed'; failure: ScanFailure };

/** The reasons of "Report a problem" (Ember frames s-fix-*): the Swift `missingItem` is Stage A2 and not offered. */
export type CorrectionKind = 'wrongFood' | 'portionOff' | 'notEaten' | 'nutritionOff' | 'other';
export const CORRECTION_KINDS: readonly CorrectionKind[] = ['wrongFood', 'portionOff', 'notEaten', 'nutritionOff', 'other'];
export const CORRECTION_KIND_TITLE: Record<CorrectionKind, string> = {
  wrongFood: 'Wrong food',
  portionOff: 'Wrong amount',
  notEaten: "Shouldn't be here",
  nutritionOff: 'Nutrition looks off',
  other: 'Something else',
};

/** A report stays on this device: no report endpoint exists and no photo is attached. */
export type Correction = { kind: CorrectionKind; note: string };

export type ScanItem = ScanResponse['items'][number];

export type ResultItem = {
  id: number;
  source: ScanItem;
  grams: number;
  isUnresolved: boolean;
  correction: Correction | null;
  /** True for an item the person added through "Add a missing item" (a catalog row, not a scan result). */
  isPicked: boolean;
  /**
   * The serving figures of a picked per-serving food (kcal for that many grams), or null for every other item
   * (a scanned item and a catalog food, which read their kcal from per-100g). A set value makes the item's kcal
   * come from `KcalArithmetic.mealKcalFromServing`.
   */
  serving: { kcal: number; grams: number } | null;
};

/**
 * What the picker hands over: the shape of the diary's `FoodSearchRow`, declared here so the scan model does
 * not import the diary feature. `basis` is 'per_100g' (catalog food) or 'per_serving' (custom food).
 */
export type PickedFood = {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
  basis: string;
  servingGrams: number | null;
};

/**
 * Every figure the review draws, recomputed from the CURRENT grams and published inside the immutable
 * snapshot (the U-84 pattern): the view reads these, it never calls a getter on the model in render, because
 * the React Compiler memoizes `model.method()` on the stable model identity and would keep the first answer.
 */
export type ReviewFigures = {
  /** Kcal of each item, keyed by item id. */
  itemKcal: Readonly<Record<number, number>>;
  mealKcal: number;
  macros: { proteinG: number; carbsG: number; fatG: number };
  hasHiddenFat: boolean;
  hiddenFatAddedKcal: number;
  hasUnresolved: boolean;
  unresolvedCount: number;
  isSaveEnabled: boolean;
};

export type ScanResult = {
  scanId: string;
  items: ResultItem[];
  scanConfidence: number;
};

/** An image the screens can draw: the bundled fixture (`require`) or a file the camera/library wrote. */
export type ThumbSource = number | { uri: string };

/** One capture result for every seam: the still for the analyzing/review thumb plus the request it implies. */
export type ScanCapture = {
  thumb: ThumbSource | null;
  request: ScanRequest;
};

export type ScanState = {
  phase: ScanPhase;
  result: ScanResult | null;
  isAnalyzing: boolean;
  captureThumb: ThumbSource | null;
  /** The digits of a barcode scan in flight (null for a photo, label or text scan): the Analyzing screen draws them. */
  captureBarcode: string | null;
  mealTitle: string;
  mealSlot: MealSlot;
  describeText: string;
  savedEntryIds: string[];
  isSaving: boolean;
  savedKcal: number | null;
  todayKcal: number | null;
  goalKcal: number | null;
  streakCount: number | null;
  freezesLeft: number;
  /** Derived from the fields above on every change; never set by hand. */
  review: ReviewFigures;
};

/** `ScanState` before its derived figures: what the pure selectors read. */
export type ScanStateInput = Omit<ScanState, 'review'>;

/** What the saved card shows besides the toast. */
export type SavedContext = {
  todayKcal: number | null;
  goalKcal: number | null;
  streakCount: number | null;
  freezesLeft: number;
};

/**
 * The persistence seam (`ScanModel.Persistence`). `save` is the diary repository's `recordUpserts`: mirror
 * rows, details and one pending op per entry in ONE transaction. `tombstone` is its `recordTombstone`.
 */
export interface ScanPersistence {
  save(upserts: EntryDetailUpsert[], now: Date): Promise<PendingOp[]>;
  fetchEntry(id: string): Promise<DiaryEntry | null>;
  tombstone(entry: DiaryEntry, options: { now: Date }): Promise<unknown>;
  deleteDetail(entryId: string): Promise<void>;
  saveMeal(meal: SavedMeal): Promise<void>;
  loadSavedContext(day: string): Promise<SavedContext>;
}

/** The three looks of the scan Live Activity (U-78): the scan is read, the result is ready, the scan failed. */
export type ScanActivityStage = 'processing' | 'ready' | 'failed';
export type ScanActivityConfidence = 'high' | 'medium' | 'low';

/**
 * `CoachCalLiveActivityAttributes` content. `caloriesRemaining` and `isEdSafe` are the old contract and keep
 * their names; the rest is new. In ED-safe mode `kcal` is null and `caloriesRemaining` is 0 (the field stays, its value is
 * not the day's remaining kilocalories): no kilocalorie figure goes into the content state (the confidence tier does).
 */
export type ScanActivityContent = {
  caloriesRemaining: number;
  isEdSafe: boolean;
  stage: ScanActivityStage;
  /** The captured still; null for a described meal. The real port copies it into the App Group. */
  thumb: ThumbSource | null;
  title: string | null;
  kcal: number | null;
  confidence: ScanActivityConfidence | null;
  itemCount: number | null;
  failureReason: string | null;
};
export type ScanActivityAttributes = { mealSlot: MealSlot };

/**
 * The Live Activity port (PL-12). `start` runs when a scan starts and returns null when the system refuses.
 * No call may throw into the scan: the model swallows a rejection.
 */
export interface ScanActivityPort {
  start(attributes: ScanActivityAttributes, content: ScanActivityContent): Promise<string | null>;
  update(activityId: string, content: ScanActivityContent): Promise<void>;
  end(activityId: string): Promise<void>;
}
