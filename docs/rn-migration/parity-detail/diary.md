# Parity detail — diary (U-32)

Per parity row: each behavior, its Swift source, its TypeScript file, and the Jest case that proves
it. Swift sources under `native/App/Features/Diary/` plus `native/App/Features/Today/TodayModel.swift`
(the water half); TypeScript under `apps/mobile/src/features/diary/` (feature) and
`apps/mobile/src/app/diary.tsx` (route). Jest files under `apps/mobile/src/features/diary/__tests__/`.
The model twin runs on a fresh seeded sql.js database per test with the REAL snapshot loader (the
live-diary join and its localtime day grouping are part of the behavior under test).

## DY-01 — diary day screen and model

| Behavior | Swift source | TypeScript | Jest case |
|---|---|---|---|
| Day sections in slot order, live-diary join, soft-deleted rows never render | `DiaryDayModel.swift` (ValueObservation SQL) | `diarySnapshot.ts` (`createDiaryDayLoader`) + `diaryDayModel.ts` | `__tests__/DiaryWaterExercise.test.ts` › "tombstone removes join row and enqueues exactly one pending op" |
| Day boundary groups by the LOCAL calendar day at every edge (CR-02) | `DiaryDayModel.swift` (`date(e.created_at, 'localtime')`) | `diarySnapshot.ts` | `__tests__/DiaryWaterExercise.test.ts` › "diary day boundary groups by local calendar day" |
| Section kcal sums the detail values produced by KcalArithmetic | `DiaryDayModel.swift` (`sectionKcal`, `eatenKcal`) | `diaryDayModel.ts` | `__tests__/DiaryWaterExercise.test.ts` › "section kcal sums detail values produced by KcalArithmetic" |
| Delete tombstones the mirror row and removes the detail row | `DiaryDayModel.swift` (`delete`, `deleteEntry`) | `diaryDayModel.ts` (`delete`, `deleteEntry`) | `__tests__/DiaryWaterExercise.test.ts` › "tombstone removes join row and enqueues exactly one pending op" |
| Date pager, Eaten/Goal/Left summary, section headers with emoji and kcal, dashed add buttons, exercise section | `DiaryDayView.swift` | `screens/DiaryDayView.tsx` | `__tests__/DiaryDayView.test.tsx` › "the day sheet renders the date pager, the summary and the sections"; "the next day pager button is disabled on today" |
| Food row caption: grams with the confidence badge or the "from search" source (frame; Ember) | — (frame addition) | `screens/DiaryDayView.tsx` (`FoodItemRow`) | `__tests__/DiaryDayView.test.tsx` › "the scanned food row shows its grams with the confidence badge"; "the search-logged food row shows the source caption when it has no confidence" |
| Exercise header with the burned figure (−N kcal, collapses under ED-safe) | — (frame addition) | `screens/DiaryDayView.tsx` + `diaryDayModel.ts` (`burnedKcal`) | `__tests__/DiaryDayView.test.tsx` › "the day sheet renders…"; "the summary card and the kcal clauses hide in the ED-safe mode" |
| Delete confirmation dialog (verbatim copy), destructive Delete / Cancel | `DiaryDayView.swift` (confirmationDialog) | `screens/DiaryDayView.tsx` | `__tests__/DiaryDayView.test.tsx` › "a long press on the food row opens the delete confirmation and Delete tombstones"; "Cancel leaves the entry in place" |
| Saved toast over the day sheet with Undo (tombstones every receipt entry) | `DiaryDayView.swift` (`undo`) | `screens/DiaryDayView.tsx` | `__tests__/DiaryDayView.test.tsx` › "a saved-meal re-log writes the batch, notifies, dismisses and toasts with Undo" |
| ED-safe hides the summary card, the section kcal and the exercise kcal; the policy stays in `EdSafeCollapse` (I7) | `DiaryDayView.swift` (`.edSafeHidden()`) | `screens/DiaryDayView.tsx` (`EdSafeCollapse`) | `__tests__/DiaryDayView.test.tsx` › "the summary card and the kcal clauses hide in the ED-safe mode" |
| The route opens as the diary sheet; `coachcal://diary?date=` picks the local day (WR-08) | `AppEnvironment.swift` (`linkDate`) | `src/app/diary.tsx` + `diaryMath.ts` (`linkDate`) | `__tests__/DiaryWaterExercise.test.ts` › "diary deep link date parses to local calendar day" |
| Model re-reads after every local write and sync run; notify fans out after writes | `DiaryDayModel.swift` (observation) + rule 19 | `diaryDayModel.ts` (`subscribe`, `refresh`, `deps.notify`) | exercised by every model twin; the route wires `getSyncRuntime().subscribe` |
| The day sheet reads the snapshot the model replaces on every change — heading, today flag, totals, section kcal — never the model in render (React Compiler, U-84) | — (React Compiler rule) | `diaryDayModel.ts` (`publishDiaryDay`) + `screens/DiaryDayView.tsx` | `__tests__/DiaryDayViewSnapshot.test.tsx` › "a save through the model moves the row, the section kilocalories and the totals"; "a delete through the model removes the row and moves the section kilocalories and the totals" (red under `npm run test:compiler` before the fix). The heading and the today flag are fixed when the model publishes: a sheet left open over local midnight keeps the next-day button disabled until the next publish (findings U-84 §12) |

## DY-02 — add food sheet with receipt and Undo

| Behavior | Swift source | TypeScript | Jest case |
|---|---|---|---|
| Exactly five quick-action tiles (photo highlighted), saved-meals rail, backstop empty card | `AddFoodSheet.swift` | `screens/AddFoodSheet.tsx` | `__tests__/AddFoodSheet.test.tsx` › "the sheet opens on Lunch with the five quick-action tiles"; "an empty rail renders the backstop card"; "the rail renders one card per saved meal with the log label" |
| Capture tiles hand the scan mode over; Search opens the search stack | `AddFoodSheet.swift` + `AddFoodSheetRoute` | `screens/AddFoodSheet.tsx` (`AddFoodSheetRoute`, `onCapture`) | `__tests__/AddFoodSheet.test.tsx` › "the capture tiles hand the scan mode over and Search opens the search" |
| One-tap re-log decodes the payload, writes per-item kcal rows + one op per entry in ONE batch (WR-09) | `AddFoodSheetRoute.performRelog` | `addFoodModel.ts` (`performRelog`) | `__tests__/DiaryWaterExercise.test.ts` › "relog batch writes per item kcal and one op per entry" |
| Overlapping re-log batches complete whole, never half-written (WR-09) | GRDB pool serialization | `addFoodModel.ts` + `writeQueue.ts` | `__tests__/DiaryWaterExercise.test.ts` › "concurrent relog batches leave no partial state" (see findings: the batches run through the model's write queue) |
| Legacy `[{name, grams}]` payloads log unresolved (CR-01) | `SavedMealItem` (lenient Decodable) | `addFoodModel.ts` (`decodeSavedMealItems`) | `__tests__/DiaryWaterExercise.test.ts` › "relog payload decodes per item kcal leniently" |
| Re-logging a seeded rail meal lands the KcalArithmetic kcal (WR-10) | `AddFoodSheetRoute.performRelog` | `addFoodModel.ts` | `__tests__/DiaryWaterExercise.test.ts` › "seeded rail relog writes KcalArithmetic rows" |
| Receipt → toast, sheet dismissed; ED-safe drops the rail card's kcal line | `AddFoodSheetRoute.relog` + `AddFoodSheet` (`.edSafeHidden()`) | `screens/AddFoodSheet.tsx` | `__tests__/DiaryDayView.test.tsx` › "a saved-meal re-log writes the batch, notifies, dismisses and toasts with Undo" |

## DY-03 — food search

| Behavior | Swift source | TypeScript | Jest case |
|---|---|---|---|
| Recents (limit 5) before a query; local LIKE search; zero network (LOG-04) | `FoodSearchModel.swift` | `foodSearchModel.ts` | `__tests__/DiaryWaterExercise.test.ts` › "custom food save then search finds it"; `__tests__/FoodSearchView.test.tsx` › "the search screen shows the Recent card before a query"; "a query surfaces the results card" |
| Debounced search at the model boundary (200 ms) | `FoodSearchModel.scheduleSearch` | `foodSearchModel.ts` (`setQuery`) | exercised by `__tests__/FoodSearchView.test.tsx` › "a query surfaces the results card" (the debounced applySearch resolves inside `findByText`) |
| Verbatim empty state + persistent Create custom food row | `FoodSearchView.swift` | `screens/FoodSearchView.tsx` | `__tests__/FoodSearchView.test.tsx` › "a query with no matches shows the verbatim empty state and the create entry" |
| Row footnote "kcal · protein g protein · basis" | `FoodSearchView.footnote` | `screens/FoodSearchView.tsx` | `__tests__/FoodSearchView.test.tsx` › "the search screen shows the Recent card before a query" |
| Custom foods join later searches (case-insensitive) | `FoodSearchModel.applySearch` | `foodSearchModel.ts` | `__tests__/DiaryWaterExercise.test.ts` › "custom food save then search finds it" |
| Search / Saved / Recent segment (Saved = the custom foods, Recent = today's recents; frame) | — (frame addition) | `screens/FoodSearchView.tsx` + `foodSearchModel.ts` (`getSaved`, `loadSaved`) | `__tests__/FoodSearchView.test.tsx` › "the segment switches between the search results, the saved customs and the recents" |
| Add button on every row, same action as the row tap (frame) | — (frame addition) | `screens/FoodSearchView.tsx` (`search.addRow.<id>`) | `__tests__/FoodSearchView.test.tsx` › "the add button logs the row like the row tap itself" |
| Dashed escape card: Describe (scan text mode) and Manual (frame) | — (frame addition) | `screens/FoodSearchView.tsx` (`search.escape.describe`, `search.escape.manual`) | `__tests__/FoodSearchView.test.tsx` › "the escape card hands over to the describe flow and to the manual entry" |
| ED-safe closes the row leak: the kcal footnote slot shows the serving size (or the basis string) and the figure returns when off (PL-08) | — (frame addition) | `screens/FoodSearchView.tsx` (`EdSafeCollapse`) | `__tests__/FoodSearchView.test.tsx` › "the search row shows the serving size in the ED-safe mode and the kcal figure when off" |

## DY-04 — custom food

| Behavior | Swift source | TypeScript | Jest case |
|---|---|---|---|
| Per-100g / per-serving basis chips, serving-grams field on per-serving only | `CustomFoodSheet.swift` (Basis) | `screens/CustomFoodSheet.tsx` + `customFoodModel.ts` | `__tests__/CustomFoodSheet.test.tsx` › "the sheet shows the fields and the basis chips, per-100g selected first"; "the per-serving basis reveals the serving grams field" |
| Clamps: kcal 0–2000, gram fields 0–500, serving grams 0–5000; Save disabled without name/kcal | `CustomFoodSheet.save` / `clampedInt` / `canSave` | `customFoodModel.ts` | `__tests__/CustomFoodSheet.test.tsx` › "Save stays disabled without a name or a parsable kcal"; "saving clamps the kcal figure and reports the created row" |
| Saved through the catalog; later searches surface it (LOG-08) | `CatalogRepository.saveCustomFood` | `customFoodModel.ts` | `__tests__/DiaryWaterExercise.test.ts` › "custom food save then search finds it"; failed local write keeps the sheet: `__tests__/CustomFoodSheet.test.tsx` › "a failed local write keeps the sheet open for a retry" |
| ED-safe closes the nutrition-fields leak: the fields fold into the collapsed "Advanced" group (no blur — no package) and return flat when off (PL-08) | — (frame addition) | `screens/CustomFoodSheet.tsx` | `__tests__/CustomFoodSheet.test.tsx` › "the nutrition fields fold into the Advanced group in the ED-safe mode and unfold with it" |

## DY-05 — manual log, kcal always derived

| Behavior | Swift source | TypeScript | Jest case |
|---|---|---|---|
| Manual kcal = round(per100g × grams / 100) at every stepper value (T-P04-01) | `ManualLogSheet.DiaryMath.manualKcal` | `diaryMath.ts` (`manualKcal` → core `roundKcal`) | `__tests__/DiaryWaterExercise.test.ts` › "manual log kcal matches KcalArithmetic at every stepper value" |
| Per-serving kcal scales by servings | `DiaryMath.servingKcal` | `diaryMath.ts` | `__tests__/DiaryWaterExercise.test.ts` › "serving kcal scales by servings" |
| The sheet live-recomputes; the save stores the derived kcal (integration) | `ManualLogSheet` | `screens/ManualLogSheet.tsx` | `__tests__/ManualLogSheet.test.tsx` › "the kcal live-recomputes through DiaryMath at every stepper value"; "saving passes the detail with the derived kcal, the grams and the slot"; per-serving grams × servings: "the per-serving save stores servingGrams × servings as grams" |
| The manual write goes through the diary repository (mirror + op, then detail) and notifies | `FoodSearchView.saveManual` | `manualLogModel.ts` (`createManualLogSaver`) | `__tests__/DiaryWaterExercise.test.ts` › "manual log kcal matches KcalArithmetic at every stepper value" (stored kcal 248, one op); `__tests__/FoodSearchView.test.tsx` › "saving a manual log writes the derived kcal, notifies and reports the receipt" |
| ED-safe closes the kcal leak: `manual.kcal` collapses behind the "No numbers needed." note card; grams and Save stay (PL-08) | — (frame addition) | `screens/ManualLogSheet.tsx` (`EdSafeCollapse`) | `__tests__/ManualLogSheet.test.tsx` › "the kcal figure swaps for the note card in the ED-safe mode and back when it is off" |

## DY-06 — exercise log

| Behavior | Swift source | TypeScript | Jest case |
|---|---|---|---|
| Type field, 5-minute duration stepper, optional burned kcal | `ExerciseLogSheet.swift` | `screens/ExerciseLogSheet.tsx` | `__tests__/ExerciseLogSheet.test.tsx` › "the sheet shows the type field, the duration stepper and the optional kcal"; "the duration stepper moves in 5-minute steps" |
| Sheet clamps duration 0–600 and kcal 0–5000 (the repository clamps again) | `ExerciseLogSheet` ranges + repo (DB-06) | `screens/ExerciseLogSheet.tsx` (ranges) + `trackingRepository.addExercise` | `__tests__/ExerciseLogSheet.test.tsx` › "the burned kcal clamps into 0…5000 at the model boundary" |
| Save disabled without a type; save writes local-only (I4) and dismisses | `ExerciseLogSheet.save` + `DiaryDayModel.addExercise` | `diaryDayModel.ts` (`addExercise`) | `__tests__/ExerciseLogSheet.test.tsx` › "Save stays disabled while the type is empty"; "saving writes the exercise and dismisses the sheet"; the day query returns it: `__tests__/DiaryWaterExercise.test.ts` › "exercise add persists and day query returns it" |
| ED-safe closes the burned-kcal leak: `exercise.kcalField` hides behind "Activity and minutes only. Burned kcal is hidden." and returns when off (PL-08) | — (frame addition) | `screens/ExerciseLogSheet.tsx` (`EdSafeCollapse`) | `__tests__/ExerciseLogSheet.test.tsx` › "the burned kcal field hides behind the note in the ED-safe mode and returns when it is off" |

## DY-07 — water card and log sheet

| Behavior | Swift source | TypeScript | Jest case |
|---|---|---|---|
| Quick-add delta clamped so the day total never goes below 0 ml; additive ledger rows | `TodayModel.logWaterDelta` | `waterModel.ts` (`createWaterModel`) | `__tests__/DiaryWaterExercise.test.ts` › "water quick add day total and clamp at zero" (see findings: the rule runs through the water model, Today is U-33) |
| The card shows litres ("1.25 of 2 L") with "+ 250 ml" in the normal mode, glasses ("5 of 8 glasses") with "+ 1 glass" under ED-Safe (Ember frames 07/09; litres helper `litresText`) | — (frame addition) | `screens/WaterCard.tsx` | `__tests__/WaterCard.test.tsx` › "the card shows litres with the +250 ml chip in the normal mode"; "the card shows glasses with the +1 glass chip in the ED-safe mode and returns when it is off" |
| Droplet tile (the frame's info-tint tile), ±250 ml chips, goal from targets (default 8) | `WaterCard.swift` / `WaterLogSheet.swift` | `screens/WaterCard.tsx` + `waterModel.ts` (`GLASS_ML`, `DEFAULT_GLASSES`) | `__tests__/WaterCard.test.tsx` › "the card shows the droplet tile, the glasses copy and the goal caption"; `__tests__/WaterLogSheet.test.tsx` › "the sheet shows the tile, the glasses and the day total"; chips: "the minus tile hands −250 to the quick-add" / "the plus tile hands +250 to the quick-add" |
| Water has no kcal framing and stays visible under ED-safe; the droplet tile is accessibility-hidden | `WaterCard.swift` | `screens/WaterCard.tsx` | policy by construction (no calorie ring reuse); tile a11y-hidden |
| Card tap opens the log sheet; Close dismisses | `TodayView.swift` (mount, U-33) / `WaterLogSheet` | `screens/WaterCard.tsx` | `__tests__/WaterCard.test.tsx` › "a tap hands over to the log sheet"; `__tests__/WaterLogSheet.test.tsx` › "Close dismisses the sheet" |

## DY-08 — the edit sheet of a food (new in Ember; built on Designer's d-edit frames, stage A2)

| Behavior | Swift source | TypeScript | Jest case |
|---|---|---|---|
| The row tap opens the edit sheet; the long-press delete stays reachable | — (frame `d-edit-light`) | `screens/DiaryDayView.tsx` (`diary.editFood.<id>` wrapper) | `__tests__/DiaryDayView.test.tsx` › "a tap on the food row opens the edit sheet of the entry"; the delete twins: "a long press on the food row opens the delete confirmation and Delete tombstones" |
| The kcal recomputes from the new grams over the entry's stored per-100g basis (KcalArithmetic); the stored macros scale by the same ratio | — (frame `d-edit-light`) | `screens/DiaryEditSheet.tsx` + `diaryDayModel.ts` (`updateEntry`) | `__tests__/DiaryDayView.test.tsx` › "a tap on the food row…" (320 → 333 at +10 g); the model twin below |
| The editable name (the frame's pencil) renames the entry through the save | — (frame `d-edit-light`) | `screens/DiaryEditSheet.tsx` + `diaryDayModel.ts` (`updateEntry(item, grams, title)`) | `__tests__/DiaryDayView.test.tsx` › "the edit sheet renames the entry through the save" |
| The save writes mirror + detail + one pending op in ONE batch, then notifies, and the model re-reads | — | `diaryDayModel.ts` (`recordUpserts`) | `__tests__/DiaryWaterExercise.test.ts` › "editing a food recomputes the kcal and writes one batch with one pending op" (543 → 465 at 350 g → 300 g) |
| Cancel and the frame's "Delete item" | — (frames `d-edit-light`, `d-delete-light`) | `screens/DiaryEditSheet.tsx` (`onDelete`) + the day sheet's system action sheet | `__tests__/DiaryDayView.test.tsx` › "the edit sheet Close changes nothing"; "the edit sheet Delete item opens the delete confirmation" |
| The delete confirmation is the system action sheet ("Delete item" destructive, "Cancel"; the message names the undo that follows) | — (frames `d-delete-*`) | `screens/DiaryDayView.tsx` (`ActionSheetIOS`) | `__tests__/DiaryDayView.test.tsx` › "a long press on the food row opens the system delete confirmation and Delete item tombstones"; "Cancel leaves the entry in place" |
| The undo of a delete inside the five-second window restores the entry and its detail (op cancelled while pending; re-recorded as a new change after the sync) | — (frames `d-deleted-*`) | `screens/DiaryDayView.tsx` (`diary.toast.undo`) + `diaryDayModel.ts` (`undoDelete`) + `diarySnapshot.ts` (the op seam) | `__tests__/DiaryDayView.test.tsx` › "the delete undo inside the window restores through the model and dismisses the toast"; "after the five-second window the undo toast leaves and the delete is final"; the twins: "the undo of a delete inside the window restores the entry and its detail"; "an undo after the sync has pushed records the entry again" |
| The edit's save shows a five-second undo toast; the undo restores the previous detail | — (frames `d-saved-*`) | `screens/DiaryDayView.tsx` (`diary.toast.undoEdit`) + `diaryDayModel.ts` (`writeEntry`) | `__tests__/DiaryDayView.test.tsx` › "the edit save shows the changes-saved toast with undo" |
| The edited entry carries the "Edited" label and it persists | — (frames `d-saved-*`) | `screens/DiaryDayView.tsx` (`diary.editedChip.<id>`, derived from the mirror row) | `__tests__/DiaryDayView.test.tsx` › "the edited entry carries the Edited chip" |
| The total card collapses under ED-Safe and the leaf note takes its place; grams and Save stay | — (frame `d-edit-ed`) | `screens/DiaryEditSheet.tsx` (`EdSafeCollapse` + `EdSafeNote`) | `__tests__/DiaryDayView.test.tsx` › "the edit sheet kcal hides in the ED-safe mode and returns when it is off" |
| The delete confirmation is the frame's stacked action sheet; "Delete item" destructive, "Cancel" | — (frame `d-delete-light`) | `screens/DiaryDayView.tsx` (the dialog) | `__tests__/DiaryDayView.test.tsx` › "a long press on the food row opens the delete confirmation and Delete tombstones"; "Cancel leaves the entry in place" |

## U-74g — the sheets at the height of their frames (look-only, 2026-11-29)

The look corrections of `docs/rn-migration/findings/U-74.md` §19. No behavior, no test sentence and
no identifier changed (rule 22); the Jest files of the feature are untouched and stay green:

- The five sheets (`ManualLogSheet`, `AddFoodSheet`, `ExerciseLogSheet`, `CustomFoodSheet`,
  `WaterLogSheet`) render `<Sheet detent="large" style={{ flex: 1 }}>` like `DiaryEditSheet` — the
  frames draw full-height screens (DY-01 to DY-07 rows, the look only).
- `FoodSearchView`'s root pads by the window's top inset (read from the safe-area context; null-safe
  for the bare test renders) so the search bar clears the status bar in its full-screen Modal
  presentations (DY-03 rows).
- The day sheet's content starts 32 pt below the sheet top, clear of the native formSheet grabber
  (DY-01 rows), and the add-food Modal presents with the edit sheet's transparent-Modal-and-backdrop
  structure (DY-02 row).
- The saved-meals rail keeps its content height inside the tall sheet (`flexGrow: 0`; RN's ScrollView
  base style grows otherwise).

Known stay: row titles still truncate to one line — `FoodRow.tsx:64` (`numberOfLines={1}`) sits in
`design/**`, outside the diary feature's writable scope (findings §19, cause 4).

## Accessibility identifier inventory

Every `accessibilityIdentifier` of the Swift diary views is the `testID` of the same element (same
string). Swift sources: the `accessibilityIdentifier("…")` literals plus the `identifier:` argument
call sites (pager buttons, water tiles, custom-food fields).

| Swift identifier | Element | RN home |
|---|---|---|
| `diary.previousDay` / `diary.nextDay` | date pager buttons | `screens/DiaryDayView.tsx` `PagerButton` |
| `diary.foodRow` | food row (combined children) | `screens/DiaryDayView.tsx` `FoodItemRow` Pressable |
| `diary.addFood.breakfast` / `.lunch` / `.dinner` / `.snacks` | dashed add buttons | `screens/DiaryDayView.tsx` wrapper Views around `DashedAddButton` |
| `diary.exerciseRow` | exercise row | `screens/DiaryDayView.tsx` `ExerciseRowView` |
| `diary.addExercise` | add exercise button | `screens/DiaryDayView.tsx` |
| `diary.editFood.<id>` | the row's edit action wrapper (added A2, DY-08) | `screens/DiaryDayView.tsx` |
| `diary.edit` / `diary.edit.close` / `diary.edit.title` | the edit sheet's bar ("Edit item") and its close glass button (added A2, DY-08; the bar is composed on `GlassIconButton` per `d-edit-light`) | `screens/DiaryEditSheet.tsx` |
| `diary.edit.grams.<id>` (+ `.ruler`) | the grams control and its `GramsRuler` (added A2, DY-08) | `screens/DiaryEditSheet.tsx` |
| `diary.edit.save` | the edit sheet's save wrapper (added A2, DY-08) | `screens/DiaryEditSheet.tsx` |
| `diary.toast` | saved toast | `screens/DiaryDayView.tsx` wrapper View around `Toast` |
| `diary.toast.undo` / `diary.toast.undoEdit` | the delete's and the edit's five-second undo toasts (added in the frames addendum, DY-08) | `screens/DiaryDayView.tsx` |
| `diary.editedChip.<id>` | the "Edited" chip on an edited row — carried by the DS `FoodRow`'s `chipTestID` since U-71d (added in the frames addendum, DY-08) | `screens/DiaryDayView.tsx` |
| `addfood.close` | sheet close | `screens/AddFoodSheet.tsx` |
| `addfood.title` | the sheet bar's title (DS `SheetHeader` pattern, A2) | `screens/AddFoodSheet.tsx` |
| `addfood.tile.photo` / `.barcode` / `.label` / `.describe` / `.search` | quick-action tiles | `screens/AddFoodSheet.tsx` wrapper Views around `QuickActionTile` |
| `addfood.savedMealsEmpty` | empty rail card | `screens/AddFoodSheet.tsx` |
| `addfood.savedMeal` | rail card (label "Log saved meal, …") | `screens/AddFoodSheet.tsx` Pressable |
| `search.back` | dismiss button (the frame's X glass button; the bar is composed on `GlassIconButton` since the frames addendum) | `screens/FoodSearchView.tsx` |
| `search.field` | search field | `screens/FoodSearchView.tsx` wrapper View around `SearchField` |
| `search.title` | the bar's title, "Add to <meal>" (composed bar, frames addendum) | `screens/FoodSearchView.tsx` |
| `search.emptyState` | verbatim empty state | `screens/FoodSearchView.tsx` |
| `search.foodRow` | result row (label "Add food, …") | `screens/FoodSearchView.tsx` `FoodSearchRowView` |
| `search.segment.<value>` | segment option (added U-74, Ember frame) | `screens/FoodSearchView.tsx` |
| `search.addRow.<id>` | per-row add button (added U-74, Ember frame) | `screens/FoodSearchView.tsx` `FoodSearchRowView` |
| `search.escape.describe` / `search.escape.manual` | escape card actions (added U-74, Ember frame) | `screens/FoodSearchView.tsx` |
| `search.createCustom` | create-custom-food row | `screens/FoodSearchView.tsx` |
| `custom.close` | custom sheet close | `screens/CustomFoodSheet.tsx` |
| `custom.title` | the sheet bar's title (DS `SheetHeader` pattern, A2) | `screens/CustomFoodSheet.tsx` |
| `custom.nameField` / `custom.kcalField` / `custom.proteinField` / `custom.carbsField` / `custom.fatField` / `custom.fiberField` / `custom.servingGramsField` | text fields | `screens/CustomFoodSheet.tsx` `Field` |
| `custom.basis.per100g` / `custom.basis.per_serving` | basis chips | `screens/CustomFoodSheet.tsx` wrapper Views around `ChipOption` |
| `custom.save` | save button | `screens/CustomFoodSheet.tsx` wrapper View around `PrimaryButton` |
| `manual.close` | manual sheet close | `screens/ManualLogSheet.tsx` |
| `manual.title` | the sheet bar's title (DS `SheetHeader` pattern, A2) | `screens/ManualLogSheet.tsx` |
| `manual.stepper` | grams stepper | `screens/ManualLogSheet.tsx` wrapper View around `Stepper` |
| `manual.kcal` | the derived kcal figure | `screens/ManualLogSheet.tsx` |
| `manual.save` | save button | `screens/ManualLogSheet.tsx` wrapper View around `PrimaryButton` |
| `exercise.close` | exercise sheet close | `screens/ExerciseLogSheet.tsx` |
| `exercise.title` | the sheet bar's title (DS `SheetHeader` pattern, A2) | `screens/ExerciseLogSheet.tsx` |
| `exercise.typeField` / `exercise.kcalField` | text fields | `screens/ExerciseLogSheet.tsx` |
| `exercise.save` | save button | `screens/ExerciseLogSheet.tsx` wrapper View around `PrimaryButton` |
| `water.close` | water sheet close | `screens/WaterCard.tsx` `WaterLogSheet` |
| `water.title` | the sheet bar's title (DS `SheetHeader` pattern, A2) | `screens/WaterCard.tsx` `WaterLogSheet` |
| `water.subtract` / `water.add` | ±250 ml chips | `screens/WaterCard.tsx` `WaterLogSheet` |
| `today.waterCard` | water card (label "Water, N of M glasses") | `screens/WaterCard.tsx` |
| `ccstepper.decrement` / `ccstepper.increment` | DS stepper buttons (design system, unchanged) | DS `Stepper`; the serving and duration steppers reuse the same strings |

Removed in U-74: `water-droplet-ring` (an RN-only test helper on the accessibility-hidden ring) —
the ring became the frame's info-tint droplet tile, which carries no identifier
(`docs/rn-migration/findings/U-74.md`, section 4).

Adaptation: the DS components accept no `testID` (frozen by the brief), so where Swift put the
identifier ON a design-system component, the feature wraps it in a View carrying the same string
(`diary.addFood.*`, `addfood.tile.*`, `custom.basis.*`, `custom.save`, `manual.stepper`,
`manual.save`, `exercise.save`, `search.field`). One identifier is new and Swift-only-absent:
`water-droplet-ring`, a test helper on the accessibility-hidden ring (not a user-facing identifier).
