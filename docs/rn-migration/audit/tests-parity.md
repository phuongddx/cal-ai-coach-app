# Test parity audit (U-60a)

One row per Swift test file of the old app: does the RN tree have its tests, how many cases each
side has, which sentences are missing or reworded, which unit wrote the twin, and who owns each
gap. Counted mechanically on `main` @ `00baa0d` (U-60a) and recounted on `main` @ `89a38ef`
(U-98, 2026-12-01 — the Swift tree had left `main` by then, so its files were read from the tag
`archive/swiftui-final`, byte-identical to `00baa0d`); the method, the commands and their output
are in `docs/rn-migration/findings/U-60a.md`, the recount in `docs/rn-migration/findings/U-98.md`.
"verbatim" = every case of the file has a Jest twin with the same sentence (camelCase read as
words); "reworded" = twinned, different wording; "missing" = no twin found for the case by the
mechanical pass, verified by hand.

Headline (the U-98 recount): of the 40 unit-test files (46 minus the 6 snapshot files of the
second table), **38 have a complete twin, 1 is partial (AuthSessionTests 2/3 — its live proof is
excluded, see below), 1 has no twin possible (MetricKitIsolationTests)**. Of their 205 Swift
cases, 203 have Jest twins (99 verbatim, 104 reworded); MetricKitIsolationTests' 1 case has no
twin possible (MetricKit does not exist in React Native without a native module — candidate n/a,
owner list); and 1 live proof stays uncovered in Jest
(`AuthSessionTests.liveSignInThenSyncEngineBindsAndDispatches`, covered by
`scripts/rn/smoke-auth.sh`). The U-60a count at `00baa0d` said: 35 complete, 1 partial, 4 with no
twin (Settings 10, HealthKit 8, design smoke 1, MetricKit 1 missing); 185 of 205 cases twinned.
U-41's settings suites, U-42/U-91c's HealthKit suites and this unit's design smoke closed every
twinable gap except the two named above.

## 1. Module test files (native/Modules/*/Tests/) — 29 files

| Swift file | Cases | Jest twin | Jest cases | Missing / reworded | Unit | Gap owner |
|---|---|---|---|---|---|---|
| CoachCalCore/CoachCalCoreTests/CoachCalCoreTests.swift | 1 | `packages/core/src/index.test.ts` | 11 | verbatim 1/1 (+10 spike extras) | U-10 | — |
| CoachCalCore/CoachCalCoreTests/KcalArithmeticTests.swift | 5 | `packages/core/src/kcal.test.ts` | 10 | verbatim 5/5 (+5 extras: the golden-parity vector and the serving-path cases) | U-10 | — |
| CoachCalCore/CoachCalCoreTests/LWWComparatorTests.swift | 4 | `packages/core/src/canonicalVersion.test.ts` | 4 | verbatim 4/4 | U-10 | — |
| CoachCalCore/CoachCalCoreTests/NotificationSchedulerTests.swift | 7 | `packages/core/src/notificationSchedule.test.ts` | 7 | verbatim 7/7 | U-10 | — |
| CoachCalCore/CoachCalCoreTests/ProofSerializerTests.swift | 4 | `packages/core/src/proofRecord.test.ts` | 4 | verbatim 4/4 | U-10 | — |
| CoachCalCore/CoachCalCoreTests/StreakEngineTests.swift | 11 | `packages/core/src/streak.test.ts` | 11 | verbatim 11/11 | U-10 | — |
| CoachCalCore/CoachCalCoreTests/StrictCodableTests.swift | 4 | `packages/core/src/syncEnvelope.test.ts` | 7 | verbatim 4/4 (+3 extras) | U-10 | — |
| CoachCalCore/CoachCalCoreTests/TargetsEngineTests.swift | 17 | `packages/core/src/targets.test.ts` | 17 | verbatim 12, reworded 5, missing 0 | U-10 | — |
| CoachCalCore/CoachCalCoreTests/WidgetSnapshotTests.swift | 4 | `packages/core/src/widgetSnapshot.test.ts` | 6 | verbatim 4/4 (+2 extras) | U-10 | — |
| CoachCalDesignSystem/CoachCalDesignSystemTests/CoachCalDesignSystemTests.swift | 1 | `apps/mobile/src/design/designModule.test.ts` | 1 | verbatim 1/1 (`moduleName` exported from the `src/design` barrel; U-98 wrote the export + case) | U-22 | — (closed by U-98) |
| CoachCalNetworking/CoachCalNetworkingTests/AuthSessionTests.swift | 3 | `apps/mobile/src/data/auth/sessionStore.test.ts` | 13 | reworded 2/3 (mocked-storage covers), **missing 1**: `liveSignInThenSyncEngineBindsAndDispatches` (needs a live API; `parity-detail/networking-auth.md` documents it) | U-20 | owner (`scripts/rn/smoke-auth.sh` covers the flow; no Jest twin) |
| CoachCalNetworking/CoachCalNetworkingTests/CoachCalNetworkingTests.swift | 1 | `apps/mobile/src/data/api/networkingModule.test.ts` | 1 | verbatim 1/1 | U-20 | — |
| CoachCalNetworking/CoachCalNetworkingTests/FixtureScenarioTests.swift | 8 | `apps/mobile/src/testing/fixtureScanApi.test.ts` | 10 | verbatim 2, reworded 6, missing 0 (+2 extras) | U-20 | — |
| CoachCalNetworking/CoachCalNetworkingTests/GoldenFixtureTests.swift | 3 | `apps/mobile/src/data/api/goldenFixtures.test.ts` | 4 | verbatim 3/3 (+1 extra) | U-20 | — |
| CoachCalNetworking/CoachCalNetworkingTests/LiveApiClientTests.swift | 5 | `apps/mobile/src/data/api/scanClient.test.ts` | 13 | verbatim 1, reworded 4, missing 0 (+8 extras) | U-20 | — |
| CoachCalNetworking/CoachCalNetworkingTests/SupabaseSyncTransportTests.swift | 3 | `apps/mobile/src/data/api/syncTransport.test.ts` | 11 | verbatim 3/3 (+8 extras) | U-20 | — |
| CoachCalPersistence/CoachCalPersistenceTests/CSVExportServiceTests.swift | 3 | `apps/mobile/src/data/repos/csvExport.test.ts` | 3 | reworded 3/3 | U-12 | — |
| CoachCalPersistence/CoachCalPersistenceTests/CoachCalPersistenceTests.swift | 1 | `apps/mobile/src/data/repos/coachCalPersistence.test.ts` | 1 | verbatim 1/1 | U-12 | — |
| CoachCalPersistence/CoachCalPersistenceTests/DiaryEntryRepositoryTests.swift | 5 | `apps/mobile/src/data/repos/diaryEntryRepository.test.ts` | 6 | verbatim 1, reworded 4, missing 0 (+1 extra) | U-12 | — |
| CoachCalPersistence/CoachCalPersistenceTests/DomainMigrationTests.swift | 6 | `apps/mobile/src/data/db/domainMigrationTests.test.ts` | 6 | verbatim 3, reworded 3, missing 0 | U-12 | — |
| CoachCalPersistence/CoachCalPersistenceTests/DomainRepositoryTests.swift | 8 | `apps/mobile/src/data/repos/domainRepositoryTests.test.ts` | 8 | verbatim 4, reworded 4, missing 0 | U-12 | — |
| CoachCalPersistence/CoachCalPersistenceTests/MigrationTests.swift | 3 | `apps/mobile/src/data/db/migrationTests.test.ts` | 3 | verbatim 1, reworded 2, missing 0 | U-12 | — |
| CoachCalPersistence/CoachCalPersistenceTests/OutboxRepositoryTests.swift | 4 | `apps/mobile/src/data/repos/outboxRepository.test.ts` | 4 | reworded 4/4, missing 0 | U-12 | — |
| CoachCalPersistence/CoachCalPersistenceTests/SeedDataManagerTests.swift | 6 | `apps/mobile/src/data/repos/seedDataManager.test.ts` | 8 | verbatim 2, reworded 4, missing 0 (+2 extras) | U-12 | — |
| CoachCalSync/CoachCalSyncTests/AckIntegrityTests.swift | 3 | `apps/mobile/src/data/sync/ackIntegrity.test.ts` | 3 | verbatim 3/3 | U-23 | — |
| CoachCalSync/CoachCalSyncTests/CoachCalSyncTests.swift | 1 | `apps/mobile/src/data/sync/coachCalSync.test.ts` | 1 | verbatim 1/1 | U-23 | — |
| CoachCalSync/CoachCalSyncTests/LifecycleBarrierTests.swift | 2 | `apps/mobile/src/data/sync/lifecycleBarrier.test.ts` | 2 | verbatim 1, reworded 1, missing 0 | U-23 | — |
| CoachCalSync/CoachCalSyncTests/SyncEngineDispatchTests.swift | 7 | `apps/mobile/src/data/sync/syncEngineDispatch.test.ts` | 7 | verbatim 7/7 | U-23 | — |
| CoachCalSync/CoachCalSyncTests/TriggerTests.swift | 1 | `apps/mobile/src/data/sync/triggerSeams.test.ts` | 4 | verbatim 1/1 (+3 extras) | U-23 | — |

All paths under `native/Modules/`. A file is twinned by exactly one Jest file except the design
contract (row 12 of the app table), which is twinned in aggregate.

## 2. App test files (native/App/CoachCalTests/) — 17 files

| Swift file | Cases | Jest twin | Jest cases | Missing / reworded | Unit | Gap owner |
|---|---|---|---|---|---|---|
| AppLaunchMigrationTests.swift | 1 | `apps/mobile/src/data/db/appLaunchMigrationTests.test.ts` | 1 | reworded 1/1 | U-12 | — |
| ChartDescriptorTests.swift | 4 | `apps/mobile/src/features/progress/__tests__/ChartDescriptor.test.tsx` | 5 | reworded 4/4, missing 0 (+1 extra) | U-40 | — |
| ComponentContractTests.swift | 12 | aggregate: `apps/mobile/src/design/components/*.test.tsx` (46 files, 280 cases) | 280 | all 12 behaviors twinned (ConfidenceBadge ×2, Stepper ×2, OptionCard ×1, WarningChip ×2, Toast ×2, CalorieRing ×2, ChartCard ×1), reworded, missing 0 — **no single-file twin, so nothing fails CI if a new component ports without its contract case** | U-22 | owner (add a case to the component test that ports the contract) |
| DiaryWaterExerciseTests.swift | 13 | `apps/mobile/src/features/diary/__tests__/DiaryWaterExercise.test.ts` | 17 | reworded 13/13, missing 0 (+4 extras). One fixture difference: the Swift boundary test never seeds (`ensureSeeded` absent from it), the RN twin runs on the seeded harness and asserts today's 4 items (3 boundary + seeded dinner). The grouping behavior under test is identical; the wording in `findings/U-32.md` §3 needs the owner's correction | U-32 | owner (wording only) |
| EdSafeSweepSnapshotTests.swift | 9 | snapshot suite — second table | — | — | U-14 wrote the harness | U-52/U-53 |
| HealthKitServiceTests.swift | 8 | `apps/mobile/src/data/health/healthKitService.test.ts` | 16 | reworded 8/8, missing 0 (+8 extras, the U-42 block). **The permission cases twin the new rule, not the Swift sentences' mechanism**: HealthKitServiceTests consults `authorizationStatus(for:)`, which U-91c proved can never report a grant for a read-only ask (the sharing status stays `notDetermined` forever), so the twins assert the request status instead — `shouldRequest` asks once and decides true, `unnecessary` never re-asks (the authorized case), `unknown` returns false without re-asking (the denied case, whose "without throwing" half is the failing-ask extra), and background delivery runs without a sharing guard. Aggregation ×2, the confirmed-energy write and the burn-add-back default twin 1:1 | U-42 (suites of U-91c: also `mealToHealthKit.test.ts`, `healthAccess.test.ts`) | — |
| MetricKitIsolationTests.swift | 1 | none — **no twin possible** | — | `objCDispatchOffMainDeliversBothPayloadTypesWithoutIsolationTrap` pins the Objective-C dispatch/isolation trap of MetricKit payload delivery; MetricKit does not exist in React Native without a native module, and this unit adds none. Candidate n/a — the owner lists it for Phương; not counted as a parity gap | U-50 (PL-09) | owner (candidate n/a) |
| OnboardingContractTests.swift | 8 | `apps/mobile/src/features/onboarding/onboardingModel.test.tsx` | 19 | reworded 8/8, missing 0 (+11 extras) | U-31 | — |
| OnboardingSnapshotTests.swift | 1 | snapshot suite — second table | — | — | U-31 | U-52/U-53 (ED-safe reveal variant also U-41) |
| ProgressSnapshotTests.swift | 4 | snapshot suite — second table | — | — | U-40 | U-52/U-53 |
| ScanCapturePermissionTests.swift | 3 | `apps/mobile/src/features/scan/scanCapturePermission.test.tsx` | 5 | verbatim 3/3 (+2 extras) | U-30 | — |
| ScanKcalParityTests.swift | 8 | `apps/mobile/src/features/scan/scanKcalParity.test.ts` | 9 | verbatim 8/8 (Swift names kept as the Jest sentences) (+1 extra) | U-30 | — |
| ScanSnapshotTests.swift | 1 | snapshot suite — second table | — | — | U-30 | U-52/U-53 |
| SettingsTests.swift | 10 | `apps/mobile/src/features/profile/settingsModel.test.tsx` | 10 | reworded 10/10, missing 0 — one `it` per Swift case, each named in a comment (ED-safe toggle persist/announce, burn-add-back toggle, delete-account copy, local reset, subscription card, CSV share link, target edit reclamp, profile inventory, Apple Health footnote). Sibling suites cover the Swift cases' deep assertions: `settingsReset.test.ts` (the reset against a real migrated store) and `SettingsDetailView.test.tsx` (11 view cases) | U-41 (reworked by the account-reset unit) | — |
| StreakBadgeInsightTests.swift | 6 | `apps/mobile/src/features/progress/__tests__/StreakBadgeInsight.test.ts` | 7 | reworded 6/6, missing 0 (+1 extra) | U-40 | — |
| TodayDiarySnapshotTests.swift | 4 | snapshot suite — second table | — | — | U-32/U-33 | U-52/U-53 |
| WidgetSnapshotSnapshotTests.swift | 5 | snapshot suite — second table | — | — | U-10/U-43 | U-43 |

## 3. Snapshot suites and UI tests (evidence, not Jest twins)

`rule 9` twins are code; the machine-sensitive snapshot baselines (71 PNGs under
`native/App/CoachCalTests/__Snapshots__/`) and the XCUITest flows are replaced by Simulator
evidence under `docs/rn-migration/evidence/<id>/`. Present evidence folders at the U-98 recount
(49): AU-01, BE-07, BE-10, CH-01, DB-01/02/04–07, DY-01–08, NW-01/04, OB-01, PG-01/02,
PL-01/03/04/05/08/10–15/17, PR-01–03, SC-01–07, TD-01, U-13, ember, spike, transcripts.

### Snapshot suites

| Swift suite | Cases | What it pinned | Replacing evidence | Owner |
|---|---|---|---|---|
| EdSafeSweepSnapshotTests | 9 matrices | every screen in light/dark/ED-safe (today, diary, add-food, food-search, review, progress, coach, profile, settings) | committed ED-safe pictures per screen: today `evidence/TD-01/u76e-today-ed-safe.png`; food search `evidence/DY-03/u74-food-search-ed-{light,dark}.png`; review `evidence/SC-04/u72e-review-ed-safe.png`; progress `evidence/PG-01/u75e-progress-ed-safe{,-scrolled}.png`; coach `evidence/CH-01/u75e-coach-ed-safe.png`; profile, settings and billing `evidence/PL-08/u96-{profile,settings,billing}-edsafe.png`; onboarding steps `evidence/OB-01/OB-{03,08,09}-step*-ed-safe-on.png`; widget `evidence/PL-11/u78b-{86,104}-*-edsafe-light.png` and Live Activity `evidence/PL-12/u78b-91-activity-edsafe-lock.png`; diary edit and delete states `evidence/DY-08/u74-{edit,delete}-ed.png` — no ED-safe picture for the diary day sheet (DY-01 is light/dark) or the add-food sheet itself (DY-02 is light) | U-52/U-53 |
| OnboardingSnapshotTests | 1 | plan reveal light/dark/ED-safe | `evidence/OB-01/OB-08-step8-{light,dark,ed-safe-on}.png` (the plan reveal) and the gate set `evidence/OB-01/u96-gate-{first-launch-fresh,relaunch-fresh,relaunch-seeded}.png` | U-52/U-53 |
| ProgressSnapshotTests | 4 | coach, achievements, weight trend, progress-ED-safe-hides-weekly-energy | coach `evidence/CH-01/u75e-coach-{light,dark,ed-safe}.png` and `u75e-coach-see-days.png`; progress with the ED-safe weekly-energy hidden `evidence/PG-01/u75e-progress-{light,dark,ed-safe}.png`; weight trend `evidence/PG-02/u75e-weight-log-sheet.png` and `evidence/PG-02/u96-weight-log-wheel.png`; the goal sheet `evidence/DB-05/u102-edit-goal-sheet.png` | U-52/U-53 |
| ScanSnapshotTests | 1 | scan flow matrices | the flow screens of the U-72e sweep: viewfinder `evidence/SC-01/u72e-viewfinder.png` with its chips (`SC-02`), analyzing `evidence/SC-03/u72e-analyzing{,-dark}.png`, review `evidence/SC-04/u72e-review-{light,dark-unresolved,ed-safe,high-contrast}.png`, describe `evidence/SC-05/`, kcal rule and report sheet `evidence/SC-06/`, saved `evidence/SC-07/u72e-saved.png` | U-52/U-53 |
| TodayDiarySnapshotTests | 4 | today, diary day, add-food, food-search-empty | today `evidence/TD-01/03-today-seeded-{light,dark}.png` plus the U-76e sweep in TD-01; diary day `evidence/DY-01/u74-diary-day-{light,dark}.png`; add-food `evidence/DY-02/u74-add-food-sheet.png`; the empty search (opened fresh, no query) `evidence/DY-03/u74-food-search-{off-light,ed-light,ed-dark}.png` | U-52/U-53 |
| WidgetSnapshotSnapshotTests | 5 | widget small/medium light/dark/ED-safe + no-raw-kcal check | the production widget gallery `evidence/PL-11/u78b-{85-small-light,85-small-dark,86-small-edsafe-light,87-medium-light,87-medium-dark,104-medium-edsafe-light}.png` (kcal hidden in the ED-safe cells); the Live Activity and Dynamic Island set `evidence/PL-12/u78b-*.png` | U-43 |

### UI tests (native/App/CoachCalUITests/, 11 files)

| UI test | What it drove | Replacing evidence or twin | Owner |
|---|---|---|---|
| AccessibilityAuditTests | VoiceOver audit of the shell | none | U-52 (accessibility pass) |
| E2ESyncConvergenceTests | two-device sync convergence | `apps/mobile/src/data/sync/e2e.integration.test.ts` + `scripts/rn/e2e-sync.sh` + `evidence/transcripts/run-all.txt` (partial: not yet run from CI) | U-61 |
| EdSafeTests | ED-safe flows end to end | none | U-52/U-53 |
| FoodSearchTests | search, recents, custom food | none on the Simulator (RNTL twins exist: `FoodSearchView.test.tsx`, `DiaryWaterExercise.test.ts`) | U-52/U-53 |
| MainShellSmokeTests | first launch, tabs | `evidence/PL-01/01-first-launch-*.png`, `02-tab-*.png` (partial) | U-52/U-53 |
| NavigationSmokeTests | tab navigation | `evidence/PL-01/02-tab-*.png` (partial) | U-52/U-53 |
| OfflineStateTests | offline banner and recovery | none | U-52/U-53 |
| OnboardingFlowTests | the nine steps on device | none (RNTL twins exist under `features/onboarding/`) | U-52/U-53 |
| ScanFlowTests | capture → review → saved | none (RNTL twins exist under `features/scan/`) | U-52/U-53 |
| SignInFlowTests | sign-in flows | none (Apple sheet needs a signed-in Apple account; known Simulator limit) | U-52/U-53 |
| TodayScreenTests | today screen over seeded data | `evidence/TD-01/03-today-seeded-*.png` (partial) | U-52/U-53 |

## 4. Jest files that twin no Swift test file

Group (a) — the API Jest files twin the Deno tests of `supabase/functions/tests/` (the Swift
app never tested the server; they are listed to keep the count complete): `apps/api/src/app.test.ts`,
`arithmetic.test.ts`, `config.test.ts`, `contracts.test.ts`, `hiddenFat.test.ts`, `modes.test.ts`,
`privileges.test.ts`, `testing/sqlHarness.env.test.ts`, `auth/{accessToken,authPrivileges,crypto,deleteAccount,rateLimit,session,signIn}.test.ts`,
`grounding/cascade.test.ts`, `lookup/{barcode,search}.test.ts`, `scan/{analyze-food.e2e,gates}.test.ts`,
`vlm/gemini-provider.test.ts`, `webhook/webhook.test.ts` (23 files since U-96 added the live smoke;
`grounding/live-smoke.test.ts` runs only under `GROUNDING_LIVE=1`); plus
`packages/api-contract/src/{auth,golden,index,sync}.test.ts`
and `packages/core/src/arithmetic.test.ts` (server-rule parity vectors).

Group (b) — no Swift unit-test file, but the behavior has a Swift counterpart elsewhere (snapshot
suite, UI test, or the aggregate design contract): all 46 `apps/mobile/src/design/components/*.test.tsx`
+ `design/__tests__/{edSafe,tokens,useTokens}.test.ts*` and `design/calorieFigure.test.ts`
(ComponentContractTests is the aggregate
Swift counterpart for the components; EdSafe.swift/Tokens.swift have no Swift test file of their own);
`features/scan/{scanModelTransitions,scanScreens,scanCapture,scanActivity,scanPicker}.test.tsx?`
(ScanSnapshotTests + ScanFlowTests);
the 10 diary screen tests (DiaryWaterExerciseTests + TodayDiarySnapshotTests + FoodSearchTests;
`DiaryDayViewUndoQueue`, `DiaryRoute` among them);
the 13 onboarding screen tests (OnboardingContractTests + OnboardingSnapshotTests + OnboardingFlowTests;
`OnboardingSnapshot`, `StepScaffold`, `healthAccess` among them);
the 8 progress screen tests and `features/coach/__tests__/CoachView.test.tsx` (ProgressSnapshotTests
+ CoachSnapshotTests matrix); `features/auth/SignInScreen.test.tsx` (SignInFlowTests);
`features/billing/{CancelFlowView,PaywallView,PaywallViewSnapshot}.test.tsx` (the Swift billing
screens; the subscription card of SettingsTests is their unit-test neighbor);
`features/today/__tests__/{TodayRoute,TodayScreen,TodayView,todayFormat,todayModel}.test.tsx?`
(TodayDiarySnapshotTests + TodayScreenTests);
`features/profile/{ProfileView,SettingsDetailView,TargetEditSheet,TargetEditSheetSnapshot,profileModel,settingsModel,settingsReset}.test.tsx?`
+ `features/profile/__tests__/ProfileRoute.test.tsx` (SettingsTests — `settingsModel` is the
one-per-case twin, the rest are its deep half and the profile screens);
`data/api/{http,accountClient,goldenFixtures}.test.ts`-adjacent client surfaces, `data/auth/{appleNonce,appleSignIn,authApi,authServices,sessionRefresh}.test.ts`
(AuthSessionTests covers the behavior with mocks); `data/sync/{e2e.integration,store.sqlite,engine,engineChange,repository,runtime.session,diaryUndoSync,syncLoserPath}.test.ts`
(E2ESyncConvergenceTests, SyncEngine internals), `data/repos/syncMergeRepository.test.ts`
(DB-03; Swift tests the merge inside `SyncEngineDispatchTests`), `data/db/generatedMigrations.test.ts`
(bundle guard, Swift enforced at compile time), `data/widget/widgetFeed.test.ts`,
`widgets/{CaloriesWidget,ScanLiveActivity,widgetFamilies}.test.tsx`
(WidgetSnapshotSnapshotTests / U-43), `platform/accountReset.test.ts` and
`platform/csv/csvExportFile.test.ts` (the deep halves of SettingsTests' reset and
CSVExportServiceTests' export against the real platform seams).

Group (c) — nothing on the Swift side at all (spike and new-infra guards): `apps/mobile/src/__tests__/{EmberView,nativeModulesSmoke,routes,spikeDeepLink,onboardingRoute,rootLayoutGate}.test.tsx?`,
`data/environment.test.ts`, `data/binding.test.ts`, `debug/{launchArgs,loadLaunchArguments,debugConsoleFlags,logBox}.test.tsx?`,
`data/repos/sqlDb.test.ts`, `data/sync/uuid.test.ts`,
`design/components/{EdSafeCollapse,EdSafeAlternate}.test.tsx` (RN-side composition the old app did not have),
`design/designModule.test.ts`'s siblings aside, the composition-root and platform plumbing guards
`platform/{appEnvironment,appEnvironmentDeps,launchSequence,rootController,rootGate,rootRuntime}.test.ts?`,
`platform/notifications/{loggedMealSlots,notificationBinding,notificationConsole,notificationRefresher,notificationScheduler}.test.ts?`,
`platform/telemetry/telemetry.test.ts` (the seams are the RN composition; the Swift app tested
their behaviors through the files of tables 1–2).

## 5. What the numbers say

- 46 Swift test files: 29 module + 17 app, exactly as the plan rows QA-01 claims; no other
  `*Tests*.swift` exists under `native/` outside `CoachCalUITests/`. The Swift side is byte-stable
  since the U-60a count (`git diff --stat 00baa0d archive/swiftui-final -- native` is empty), so
  every number below that differs from U-60a's is the Jest side growing.
- 229 Swift cases counted mechanically (parameterized `@Test(arguments:)` count as one — see
  findings; 5 files use them: SeedDataManagerTests, DomainMigrationTests, MigrationTests,
  CSVExportServiceTests, StreakBadgeInsightTests).
- Twin status of the 40 unit-test files after the U-98 recount: **38 complete, 1 partial
  (AuthSessionTests 2/3 — the live proof is excluded from the verdict), 1 no twin possible
  (MetricKitIsolationTests)**. The 6 snapshot files need evidence, not twins (section 3). The
  U-60a count said 35 complete, 1 partial, 4 none; U-41 closed Settings, U-42/U-91c closed
  HealthKit, U-98 closed the design smoke, and MetricKit moves from "missing" to "no twin
  possible" (no MetricKit in React Native without a native module).
- 205 unit-test cases: 203 twinned (99 verbatim, 104 reworded), 1 with no twin possible
  (MetricKitIsolationTests), 1 live proof uncovered (`AuthSessionTests.liveSignInThenSyncEngineBindsAndDispatches`,
  covered by `scripts/rn/smoke-auth.sh`; the owner lists MetricKit as a candidate n/a).
- Jest side at the recount: 220 test files, 1,791 cases (`it(`/`test(` occurrences), up from
  U-60a's 151 files and 1,004 cases. The Jest files of groups (b) and (c) in section 4 are extra
  coverage the old app carried as snapshots or UI tests — QA-03's sweep, not QA-01's gap.
- The U-60a headline's "185 twinned (99 verbatim, 86 reworded)" summed to 184 in its own rows
  (verbatim 98, reworded 86); the recount's sums are exact against the rows above.
