# Health parity detail (U-42)

Per-row record of the HealthKit, local-notification and CSV-export wiring. Sources read in
full: `native/App/Features/Health/HealthKitService.swift` (137) and `ConfirmedEnergyEntry.swift`
(15), `native/App/Modules/CoachCalCore/Sources/CoachCalCore/NotificationScheduler.swift`,
`native/App/CoachCalTests/HealthKitServiceTests.swift` (139), the call sites
(`TodayModel.swift` 163, `AppEnvironment.swift` ~245/~330, `SettingsDetailView.swift` 175,
`ProfileFlow.swift` 123), and the spike (`apps/mobile/src/data/health/`, spike report item 3 +
`evidence/spike/item3/health-actions-log.txt`). Test evidence: the suites named per row below,
run by `npm test` in `apps/mobile`.

## Files

| Swift source (lines) | RN file | Notes |
|---|---|---|
| HealthKitService.swift (137) | `data/health/healthKitService.ts` | The service over an injected `HealthKitNativePort` (the `HealthStoring` seam); type-only module — Jest never loads the Nitro library |
| HealthKitService.swift `extension HKHealthStore: HealthStoring` | `data/health/healthKitNative.ts` | The real port over `@kingstinct/react-native-healthkit` 16.2.0; the casts to the library's branded identifier unions live here, so the service stays library-free |
| ConfirmedEnergyEntry.swift (15) | `data/health/confirmedEnergyEntry.ts` | Branded type (unexported unique symbol) + the `confirmEnergyEntry` memberwise-init seam |
| HealthKitService.swift `aggregateStepCount` | `data/health/healthKitService.ts` `aggregateStepCount` | Pure, directly unit-tested |
| NotificationScheduler.swift `refresh()` (the non-core half, listed by findings U-10 §4) | `platform/notifications/notificationScheduler.ts` | `refreshNotifications()` over an injected `NotificationCenterPort`; the default port maps the repeating calendar triggers to `expo-notifications` |
| CSVExportService.swift file half (`CSVDocument` + `ShareLink`, SettingsDetailView.swift 175) | `platform/csv/csvExportFile.ts` | Generator stays `data/repos/csvExport.ts` (U-12, untouched); file write via the expo-file-system `File`/`Paths.cache` API (the spike's pattern), share via `expo-sharing` |
| ProfileFlow.swift 123 (`csvExportAction` closure) | `app/settings.tsx` (binding only) | Binds `prepareCsvExport` — see the binding note in the PL-14 row and findings §2 |
| PrivacyHealthView.swift (59) ask | `features/onboarding/healthAccess.ts` | The ask is the service's `requestAuthorizationIfNeeded()` — steps only — instead of the five types U-31 shipped (the OB-03 narrowing) |

## Per parity row

| Row | Behavior | Swift source | RN file | Jest evidence |
|---|---|---|---|---|
| PL-13 | JIT ask: requests only while `.notDetermined`, reads steps only (`toShare: []`), never throws, false on denial, no re-ask once determined | HealthKitService.swift `requestAuthorizationIfNeeded` | healthKitService.ts | `healthKitService.test.ts` — "requests exactly once when the status is not determined", "never requests again when already authorized", "returns false without throwing when the status is a terminal denial", "the authorization ask reads the step count only and shares nothing", "returns false without throwing when the ask itself fails"; `healthAccess.test.ts` — the same narrowing over the real library mock |
| PL-13 | Hourly background delivery for steps, no-op unless authorized, `try?` | HealthKitService.swift `enableBackgroundDeliveryIfAuthorized` | healthKitService.ts | `healthKitService.test.ts` — "enables background delivery only when authorized" |
| PL-13 | Today step count: midnight-to-now anchored query, anchor kept across calls, 0 while unauthorized | HealthKitService.swift `todayStepCount` + `aggregateStepCount` | healthKitService.ts | `healthKitService.test.ts` — "queries today steps through the anchored query and stores the new anchor", "returns zero step counts without querying while unauthorized", "aggregates step samples by summing their quantities" (the Swift stub-sample case), "aggregates an empty sample list to zero" |
| PL-13 | Burned-energy write only from a user-confirmed value | ConfirmedEnergyEntry.swift + `writeBurnedEnergy` | confirmedEnergyEntry.ts + healthKitService.ts | `healthKitService.test.ts` — "writes burned energy from a confirmed energy entry" (kcal, unit, start=end=confirmedAt reach the port) |
| PL-13 / I12 | Deleting a meal deletes the correlation AND each child sample, per quantity type, by the derived metadata id | spike `healthKitMeals.ts` (the Swift delete lives in the diary flow; the routine is the spike's, proven on the Simulator by `health-actions-log.txt`) | healthKitService.ts `deleteMealSamples` | `healthKitService.test.ts` — "deleting a meal removes the correlation and each child sample" |
| PL-13 | Burn add-back read: the Settings toggle's stored key, defaults false | HealthKitService.swift `burnAddBackEnabled` + `HealthKitSettingsKey` | healthKitService.ts `burnAddBackEnabled` (key: `platform/storedFlags.ts` `BURN_ADD_BACK_SETTING_KEY`) | `healthKitService.test.ts` — "defaults burn add-back to false", "reads the stored burn-add-back flag the Settings toggle writes" |
| PL-10 | The three reminders (`meal.lunch` 12:30, `meal.dinner` 18:30, `eod.recap` 21:00, repeating), suppressed per logged slot, ED-Safe recap without digits | NotificationScheduler.swift `refresh()` | notificationScheduler.ts (decision: `@coachcal/core` `NotificationScheduler.pendingRequests`, ported in U-10) | `notificationScheduler.test.ts` — "asks for permission, cancels every identifier, then schedules the three reminders", "schedules the three reminders with their copy and repeating calendar times", "suppresses the lunch reminder on a day with lunch logged and dinner not" |
| PL-10 | Idempotent replace: lazy permission ask, all three identifiers removed before re-adding, at most 3 pending, never additive, never throws | NotificationScheduler.swift `refresh()` (T-P44-02) | notificationScheduler.ts `refreshNotifications` | `notificationScheduler.test.ts` — "a second refresh does not duplicate a pending request", "never throws when the center refuses the permission or a schedule" |
| PL-10 | The calendar-trigger mapping to expo-notifications | NotificationScheduler.swift `UNCalendarNotificationTrigger(dateMatching:repeats: true)` | notificationScheduler.ts `expoNotificationCenter` | `notificationScheduler.test.ts` — "the expo port schedules a repeating calendar trigger at the requested hour and minute" (over the library's manual mock) |
| PL-10 | Callers: the launch step and the local-mutation seam; the logged slots of today; the permission asked once, a denial respected | AppEnvironment.swift `notifyLocalMutation()` (361-363), `mealsLoggedToday` closure (241-259), NotificationScheduler.swift `refresh()` (108-120) | launchSequence.ts `refreshNotifications` step; notificationBinding.ts; notificationRefresher.ts; loggedMealSlots.ts; rootRuntime.ts | `launchSequence.test.ts`, `notificationBinding.test.ts`, `notificationRefresher.test.ts`, `loggedMealSlots.test.ts`, `rootRuntime.test.ts` ("the notification refresh over the app modules"); flow `ember-u-90.sh` |
| PL-14 | The generator's output becomes the cache file `CoachCal Data.csv` | SettingsDetailView.swift `CSVDocument(data:)` (the `.task` pre-compute) | csvExportFile.ts `prepareCsvExport` / `exportCsvAndShare` | `csvExportFile.test.ts` — "prepareCsvExport returns the generator output the view shares and writes the same file", "rewrites the same cache file on a second export" |
| PL-14 | The file URL goes to the share sheet | SettingsDetailView.swift `ShareLink(item: CSVDocument…)` | csvExportFile.ts `exportCsvAndShare` (expo-sharing, `text/csv`) | `csvExportFile.test.ts` — "exportCsvAndShare writes the generator output to the file and the share port receives its URL" |
| OB-03 | The privacy step's button runs the real JIT ask; granted advances, denied shows the footnote | PrivacyHealthView.swift | features/onboarding (unchanged screen/model) | `PrivacyHealthScreen.test.tsx` (U-31, untouched — the injected ask keeps its `'granted' \| 'denied'` shape), plus the narrowing cases of `healthAccess.test.ts` |

## What still has no caller

State after U-91 (2026-11-30). The caller list of U-42, corrected line by line against
`archive/swiftui-final`:

- ~~`refreshNotifications()`~~ — wired in U-90 (PL-10): the launch sequence runs it after the data
  binding starts (never asking), and `notificationBinding.ts` runs it once per local-mutation signal
  (asking on a write). Foreground and offline-to-online, which Swift routes through the same
  `notifyLocalMutation()`, reach it only through the sync triggers' signals (findings U-90).
- **Deliberate deviation (PL-10, decided by the owner 2026-11-30): when the permission is asked.**
  Swift's refresh asks on every refresh, so it asks at the first foreground (`ForegroundTrigger`,
  `AppEnvironment.swift` 210-212, started at 240) or at the first write (`notifyLocalMutation()`,
  361-363) or the first offline-to-online change (460), whichever comes first, although the doc comment
  of `NotificationScheduler.swift` (106-107) says "lazily, on first scheduling attempt — never at
  launch" and `refresh()` (115) calls `requestAuthorization` unguarded. Swift's first-foreground ask is
  reached through the wiring, not designed. RN follows the comment: the launch refresh never asks and
  a fresh install stays quiet until its first write (`askPermission: true` only on a write signal).
  Foreground and offline-to-online reach the refresh through the sync-run signal only (no seam in
  `data/sync/`), so PL-10 stays partial.
- `todayStepCount()` / `enableBackgroundDeliveryIfAuthorized()` — **bound (U-91).** Swift's
  caller is `TodayModel.loadStepsIfNeeded()` (TodayModel.swift 156-164: ask, then
  `enableBackgroundDeliveryIfAuthorized` at 162, then the read). The RN route binds the same
  service: `app/(tabs)/index.tsx` 40-47 (`stepsReader()`) and 88 (`steps: stepsReader() ??
  undefined`); `todayModel.ts` `loadStepsIfNeeded` (235-256) gained the Swift order — the
  background delivery is registered between the granted ask (247) and the read. The Today
  screen still does not TRIGGER the ask: U-76 removed the Steps card from the frames (the
  recorded decision in parity-detail/today.md; `TodayView.test.tsx` pins "does not ask
  HealthKit for the steps when the screen appears"). Swift's trigger is `TodayView.swift` 248
  (`.task`); the RN trigger returns with the card.
- `deleteMealSamples()` — **none on either side; the U-42 note was stale.** health.md said
  "the Swift delete lives in the diary flow": at `archive/swiftui-final` no method of that name
  exists, and a grep of `native/App/Features/Diary` and `Features/Scan` at the tag finds no
  HealthKit reference at all (the only mentions live in Features/Health, Onboarding, Today and
  the Settings comment). Swift's diary delete is tombstone + detail rows only; the RN delete is
  the same (`diaryDayModel.ts` 174-189). Neither app writes meal samples to HealthKit from the
  diary — the correlation write exists only in the spike's console actions
  (`data/health/spikeActions.ts` over `healthKitMeals.ts`) — so there is nothing to delete.
  `deleteMealSamples` stays a service capability with a test and no caller, like Swift's
  non-existent routine proven by the spike.
- `writeBurnedEnergy()` + `confirmEnergyEntry()` — **none on either side.** Swift's only caller
  is a test (`HealthKitServiceTests.swift` 118); `SettingsDetailView.swift` 163-167 says the
  missing call site is by design (IN-01: "the toggle persists but nothing reads it yet (no
  writeBurnedEnergy call site by design, 04-03-SUMMARY)"). The RN app calls neither. The
  service and the branded `ConfirmedEnergyEntry` type stay as the invariant (no AI-scan type
  converts into it).
- `healthKitService.burnAddBackEnabled()` — **bound (U-91).** Swift reads the Settings
  toggle's stored key in `AppEnvironment` (95-97 the property's didSet, 201 the init read,
  311-314 the `burnAddBackToggle` binding, 333-334 the reset). The RN route binds the stored
  read into the service: `app/(tabs)/profile.tsx` 77-94 (`readBurnAddBack` over
  `platform/storedFlags.ts` `BURN_ADD_BACK_SETTING_KEY`, `profileHealthKitService()`) and the
  mount read at 108-126 — the port of Swift's init read. The flag has no consumer yet on
  either side (IN-01; the budget math is a later unit — not built here). The debug console's
  Health line (`src/app/debug.tsx` 43-72, `spike:health:state` at 176) reads the same stored
  key for evidence: authorization state, today's step count, the flag.
- `exportCsvAndShare()` — **bound since U-77; the U-42 note was stale.** The Settings route
  binds the tap to the file share (`app/settings.tsx` 68-79, `shareExport` over
  `exportCsvAndShare`); opening the screen still only prepares the file (83-84).

## Deliberate deviation from Swift — a read-only type decides by the request status (U-91c)

Apple's `HKHealthStore.authorizationStatus(for:)` reports **sharing (write)** permission
and, per Apple's documentation, never returns `.sharingAuthorized` for a read-only type:
whether the user allowed a read is deliberately unknowable. The Swift app at
`archive/swiftui-final` checked it anyway (`HealthKitService.swift` 65–77: after
`requestAuthorization(toShare: [], read: [stepType])` it tests
`authorizationStatus(for: stepType) == .sharingAuthorized`) — so Swift's
`requestAuthorizationIfNeeded` returned false right after a user tapped Allow, steps never
read, and the background delivery never enabled. The RN port carried the same check until
U-91c.

The RN service now decides by `getRequestStatusForAuthorization` (the library ships it,
`healthkit.ios.d.ts` 60): `shouldRequest` → ask once and treat the completed ask as success
(a denial shows empty reads, never an error); `unnecessary` → the user decided, reads
simply happen. `todayStepCount()` queries unguarded (an authorization error — HKError.Code
6–8 — counts 0); `enableBackgroundDeliveryIfAuthorized()` enables unguarded (`try?`).
Machine proof (U-91c attempt 6, 12/01 02:04–02:13): after the sheet's Allow was driven with
the offset method, the console reads `determined · steps 0 · burn add-back off` — the
decision reported, steps 0 because a fresh simulator records none. The simulator's Health
store holds two status-103 rows (30/11 17:23:29, 12/01 01:54:45) from two Allow presses
whose grants the old read path could never see.

## The sheet-offset rule (U-91c, 2026-11-30/12-01)

`axe describe-ui --point` returns AXFrames **relative to the system sheet's own window**,
while `axe tap -x/-y` takes **screen points**. The Health Access sheet's root reads
`{{0, 0}, {402, 812}}` on an 874 pt screen: the sheet starts at screen
y = height − (root.y + root.height) = **62**. Every AXFrame must get +62 before it becomes a
tap point. Verified element by element on the Health Access sheet (Turn On All 367–421 →
429–483; Steps 476–530 → 538–592; the App Explanation 530–720 → 592–782; Allow 660–712 →
722–774; Don't Allow 722–774 → 784–836): each probe point the flow used landed inside the
screen-span of exactly the element it read. The rule holds for every system sheet read with
`describe-ui --point`. Compute the offset in-run: screen height from `axe displays`, the root
frame from a probe of an empty sheet area; do not hard-code 62.

## Machine evidence and the system-sheet exception (U-91b, 2026-11-30)

The JIT ask ran on the machine (iPhone 17 Pro, iOS 26.4, shared dev client carrying
`com.apple.developer.healthkit`, read from the `__TEXT,__entitlements` section): the tap on
Connect brought the real system "Health Access" sheet —
`docs/rn-migration/evidence/PL-13/u-91-healthkit-sheet.png` (15:52): Turn On All,
Allow "CoachCal" to read with the Steps switch off, the app explanation, a dimmed Allow and
Don't Allow. The sheet could not be driven in that attempt: it belongs to a process other
than the app, so `axe describe-ui` returned only CoachCal's own tree (transcript
`ember-u-91.txt` 92-136 — the FAILs and the false ok are quoted in
`findings/U-91.md` §The machine run). The flow's two "Skip for now" taps then landed on the
sheet and dismissed it — dismissing the sheet is a denial, which is what the console's
`denied · steps 0` and the Health store's authorization row (15:52) recorded. The grant and
the authorized read on the machine stay open; the driving plan is
`findings/U-91.md` §The plan for driving the sheet.

**Coordinate exception.** If no accessibility surface reaches a system sheet (it sits outside
every tree the harness can read), the sheet's buttons may be tapped by coordinates read from
a screenshot OF THE SAME RUN — never from the design frames — and only under the anchor that
the console's Health line must read `authorized · steps <n>` afterwards, else the
expectation fails. The transcript must name the image the coordinates came from. Recorded
here and in `findings/U-91.md` as the justified exception for sheets no accessibility tree
holds.
