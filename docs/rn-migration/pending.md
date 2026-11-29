# Messages the owner could not send

A turn that a worker result started cannot address that worker without the rework flag and a new
thread. A turn opens at most five new threads: a further unit of the same worker goes into a
thread that is already open, with its thread id, or waits for the next turn.

## State on 2026-11-29 at 13:25

`main` is `c598ddc` (PR 83 the widgets and the Live Activity at 12:10; PR 88 the runner at 13:22: `pod install` on a
hit of the cache, and `ci-scan-kcal` seeds its own state). Parity: 30 done, 56 partial, 2 todo, 1 n/a.

**Between 11:10 and 13:25.** The warm path of the cache of PR 86 was broken (PR 88 corrects it); `main` was red only
because the CI scan flow ran after the flow that wipes the store (six base flows green on GitHub: the first full
pass); the waits of G1 and G2 fired without a report; S1 stopped again on a card and U-73e moved to G2; OpenMausBot
restarted at 13:10 and wiped `/tmp` and the log folder of the owner, cut the turn of U-72e, killed the fourth run of
U-74g and dropped the wait of S2. A cold run of the evidence job measures about 61 minutes since PR 83 (build 1833 s).

| Order | Area (rows) | Who | Target |
|---|---|---|---|
| 1 | Widget, Live Activity, icon: stage B (PL-11, PL-12, PL-17) | Worker-S2 on the machine (the build from 13:25) | 18:00 |
| 2 | Diary U-74g: the pull request from the pictures of run 3 (the rows are done) | Worker-G2, without the machine | 14:00 |
| 3 | Progress and Coach (PG-01 to PG-04, CH-01) | Worker-G1 (a cold run from 13:30) | 15:00 |
| 4 | Onboarding (OB-01 to OB-10) | Worker-G2, from S1 (a cold run from 13:30) | 15:30 |
| 5 | Scan (SC-01 to SC-07) | Worker-G1 (a cold run from 13:40) | 16:00 |
| 6 | Data without the API (DB-01, DB-04 to DB-07, PL-03) | Worker-G2 (a cold run from 13:45) | 16:00 |
| 7 | Tests, core, platform rows with stale notes (QA-02, QA-03, CO-05, PL-01, PL-05, PL-08, PL-14) | owner, after the cold run on `main` (46233176418) | 15:00 |
| 8 | Profile, Settings, Billing (PR-01 to PR-03) | the first free hand (S1 when its card is dismissed) | 18:30 |
| 9 | Data, network, backend with the API (DB-02, DB-03, PL-04, NW-01, NW-04, BE-07) | on the machine after stage B, or on GitHub once the API is in the workflow | 20:00, or 18:00 on GitHub |
| 10 | Notifications (PL-10, U-24); HealthKit callers (PL-13); the seed of the weight logs (a unit the owner opens) | Worker-S2; owner or S1 | 19:30 |
| 11 | The tag `archive/swiftui-final`, PR 61, the final report | owner | 23:00, or Monday 30 November at 10:00 |

Rows that wait for Phương (they stay `partial` until he acts; the report lists the steps): BE-06, BE-09, BE-10,
BE-12, NW-03, PL-09, PL-15.

| Unit | Worker (thread) | State | Next |
|---|---|---|---|
| the cold run on `main` 46233176418 (seven flows) | owner | dispatched 13:22; creates the entry of the new key; proves `ci-scan-kcal` after 06 (the owner waits on it) | read; one warm run to measure; rows QA-02, QA-03, PL-01, PL-05 |
| U-78b stage B | Worker-S2 (d4d8ac53) | move one pushed (`df17057`); told at 13:23 to take the lock and build (6865fd73) | the build, the captures |
| U-74g | Worker-G2 (266c7f13) | the fourth run died with the restart; told to finish without the machine (9eec962f) | the pull request |
| U-75e | Worker-G1 (37b5971b) | corrections pushed (`f27645d`), 10 of 15 rows; told to dispatch (cee0a3ad) | the second run |
| U-72e | Worker-G1 (04ed1a4c) | the turn was cut by the restart; told to redo and dispatch (593ef934) | the second run |
| U-73e | Worker-G2 (05427a82), from S1 | corrections pushed (`16670a7`), 5 of 10 rows; told to open the pull request and dispatch (47ebeb43); the thread of S1 stays open on its card | the second run |
| U-87 | Worker-G2 (41a453ba) | told to dispatch (910aeffa) | the second run |
| U-77e | not assigned | worktree `rn-u-77e` from `7a1db9d` (merge main first) | the first free hand |

## The disk and the native build (10:20)

The data volume has 6 GB free of 460 (the other projects build here too). The native build of stage B (the
widgets, the Live Activity and the icon: briefs/U-78b.md) needs 6 GB before it starts and 5.3 GB during; the
owner gives the disk back afterwards. Before the line to Worker-S2: erase the Simulator device when nobody holds
it (`xcrun simctl shutdown all && xcrun simctl erase A902237E-29DE-4A6F-9E93-23199FC2107F`: its data was 3.5 GB
of the 3.5 GB of all devices; the harness installs and seeds again), check out origin/main in rn-native, and read
8 GB free. If that is not enough, stage B runs on the GitHub runner for the home screen widgets and the icon,
and the Lock Screen rows are "needs a hand". The owner deleted the old logs of rn-logs (461 MB) at 10:20 with
the `*.log` pattern: the logs `g2-u74f-ember*.log` that findings U-74 cite as the record of its runs are gone;
the transcripts in the repository are the record.

## For the next owner pull request

- Rule 10 of `standing-orders.md`: the verdict of a pull request that changes the app adds the pull_request run of
  `RN Evidence` (PR 58 is on main).
- Parity rows after U-78 stage A merges: PL-11 and PL-12 partial with the notes of the stage; after PR 85: QA-01.
- The brief of an evidence unit on GitHub (`briefs/evidence-github.md`) must say: a detached run dies with its
  shell call on the machine of Phương; a dispatch uses the workflow of the dispatched ref (merge main first).

## For the final report (added at 22:30)

- The splash logo is a square tile with sharp corners where the sign-in tile is rounded (review of
  PR 73, note 4): a judgement of stage B.
- `docs/design/ember/FRAMES.md` still says the Ember ring icon is not adopted (note 13): the file is
  Designer's; the app carries the icon since PR 73.
- Not checked for the icon: whether App Store Connect takes the store PNG without an sRGB, gAMA or
  iCCP chunk; Xcode receives the `.icon` bundle as `lastKnownFileType = unknown` (the standard
  output of the SDK: the first line to read if a build fails on the icon).
- U-77e must look at the Profile tab after a change: `src/app/(tabs)/profile.tsx` reads
  `model.stats` with no subscription (a view under the React Compiler).

## The lines the owner writes into threads

- To Worker-S2 when U-84c is pushed: "U-78 stage A" with a worktree `rn-u-78` from main.
- To the evidence units U-73e, U-75e, U-77e: who runs where depends on PR 64: on GitHub in
  parallel when its proof runs are green, otherwise on the Simulator after U-74f.
- To Worker-G1 when PR 64 is merged: nothing (its message says the proof runs start by themselves).

## The order to the end

1. PR 63 merged → PR 66 merged → the diary evidence (PR 62) captured again and merged.
2. PR 67 merged (TD-01 `done`), PR 70 merged (AU-01 `done`), PR 58 merged (`RN iOS` is a verdict),
   PR 64 merged and its proof runs (evidence on GitHub runners).
3. The evidence units: U-73e, U-75e, U-77e, U-72e; the widgets and the Live Activity (U-78) with a
   build.
4. Every parity row with its evidence → `done`.
5. The other units of the closing plan (U-80, U-24, U-50) or named in the report as what remains.
6. The tag `archive/swiftui-final` on main, then the pull request of U-70 merged last.
7. `docs/rn-migration/report.md` in Vietnamese: the six sections, the list of design deviations,
   what Phương does himself.

## For the next owner pull request

- Parity rows: DY-08 `partial` (the edit sheet is built, PR 37; the evidence waits); TD-01 and
  AU-01 `done` after PR 67 and PR 70; the notes of DY-01 to DY-07 say that PR 37 is merged and the
  evidence of record is PR 62.
- The follow-ups for the final report: the undo of a save that fails in the scan; whole centimetres
  for a decimal height; `purchaseSelected` without a catch in the paywall shell; the paragraph on
  testIDs in the parity detail of sign-in; the label "Report sent" in the parity detail of the
  scan; the background-task seam of the sync engine is unused; no release pipeline for the React
  Native app; the saved toast and the undo toast share one place on the diary day sheet; the cut
  assertion of the queue test; the "Edited" chip after an undo (a stored `editedAt` is the fix);
  the double tap on Undo; the 23 un-awaited `fireEvent` calls of the other test files; a loss
  against another device drops the grams, the confidence and the scan id of a scanned entry (the
  wire carries no grams: a product decision); the macro cell draws its square with a 4 pt gap where
  the frame has 6 px; the page of Today is white where the frame is light grey (the token source
  against the frame); the shell draws the scan button at the centre of the tab bar (PL-01); the
  code field of the sign-in cannot take a paste (its hidden input is at opacity 0); the sheets of
  the diary are cards at the bottom where the frames are full-height screens.

## The lines the owner writes into threads

- To Worker-S1 when PR 37 and PR 63 are on main: "item 4 of U-72b and the scan under the
  compiler", one unit, a new branch from the new main.
- To Worker-S2 when PR 37 and PR 63 are merged: the re-capture of the diary rows (the delete
  confirm three times and High Contrast, the two undo toasts, the Delete of the edit sheet),
  `run-all.sh` at `0 failed`, when the Simulator is free.
- To Worker-G1 when PR 64 is merged: nothing (its message already says the proof runs start by
  themselves).

## The order to the end

1. PR 37 merged (diary code) → PR 63 (the day sheet under the compiler) merged → the diary
   evidence (PR 62) re-captured and merged → PR 66 merged.
2. PR 67 merged (Today evidence) → TD-01 `done`. PR 58 merged (the iOS workflow) → `RN iOS` is a
   verdict for a pull request that changes the app. PR 64 merged → evidence on GitHub runners.
3. The evidence units: U-77ce now; U-73e, U-75e, U-77e, U-72e after their code.
4. Every parity row with its evidence → `done`.
5. The native units of the closing plan (U-78, U-80, U-50) and U-24, or named in the report as
   what remains.
6. The tag `archive/swiftui-final` on main, then the pull request of U-70 merged last.
7. `docs/rn-migration/report.md` in Vietnamese: the six sections, the list of design deviations,
   what Phương does himself (Icon Composer, the support address, the products of the App Store,
   the promise about training models, the pages of Terms and Privacy).

## For the next owner pull request

- `standing-orders.md`: rule 10 names the checks of GitHub as the verdict and the local gate as
  the exception; a new rule on the lock of a Simulator session (`/tmp/coachcal-rn-sim.lock`).
- `plan.md`: U-84, U-85, U-82b, U-83 dropped, the verdict from GitHub, PR 65, the state of the
  evening.
- Parity rows: TD-01 `done` with its deviations that stay (after PR 67); PL-02 and QA-01 are still
  `todo` although U-51 and U-60 landed: read their evidence and set them.
- `test:compiler` joins the gate only when the two scan tests are green (a unit of Worker-S1).
- Before the merge of PR 61: the GitHub branch protection (a required check named after the
  deleted Swift workflow) and the Xcode Cloud workflow that ran `ci_post_clone.sh` (review of PR
  61, "Not checked"); `scripts/proof-capture/capture-golden-fixtures.mjs` recreates `native/`
  through its default output directory (note 18); the stale ignore lines of `.gitignore` and
  `.dockerignore` (note 17); the sentence "This is the only workflow" in `rn-ci.yml` (note 22).
- The follow-ups for the final report: the undo of a save that fails in the scan (nothing shown);
  whole centimetres for a decimal height; `purchaseSelected` without a catch in the paywall shell;
  the paragraph on testIDs in the parity detail of sign-in; the label "Report sent" in the parity
  detail of the scan; the background-task seam of the sync engine is unused; no release pipeline
  for the React Native app (findings U-70); the saved toast and the undo toast share one place on
  the diary day sheet (review of PR 37, note 7); the cut assertion of the queue test (note 6).

## The lines the owner writes into threads

- To Worker-S1 (994c6d28) once PR 37 is merged: "PR 37 is on main: do item 4 of U-72b (the
  picker)" with the worktree `rn-u-72c` and a branch from the new main.
- To Worker-S1 (10185721) after that line was sent: the correction of PR 61 (the seven
  should-fixes and the notes of reviews/U-70-PR-61.md), a first pass now, the last merge of main
  and the lines for `rn-ios.yml` right before the tag.
- To Worker-G2 once PR 37 is merged: U-76e, with the Simulator and port 8081, three hours.
- To Worker-S2 once PR A of U-84 is merged: the re-capture of the diary rows (the delete confirm
  ×3 and High Contrast, the two undo toasts, the Delete of the edit sheet), `run-all.sh` at
  `0 failed`, when the Simulator is free.

## The order to the end

1. PR 37 merged (diary code) → U-84 A merged → the diary evidence (PR 62) re-captured and merged.
2. PR 58 merged (gates on GitHub Actions) → merges take their verdict from GitHub.
3. U-82b merged (evidence on GitHub runners) → the six evidence units, in parallel on GitHub.
4. Every parity row with its evidence → `done`.
5. The native units of the closing plan (U-78, U-80, U-50) and U-24, or named in the report as
   what remains.
6. The tag `archive/swiftui-final` on main, then the pull request of U-70 merged last.
7. `docs/rn-migration/report.md` in Vietnamese: the six sections, the list of design deviations,
   what Phương does himself (Icon Composer, the support address, the products of the App Store,
   the promise about training models, the pages of Terms and Privacy).

## For the next owner pull request

- `plan.md`: U-84, U-82b, U-83 dropped, the evidence on GitHub runners, the state of the evening.
- The parity rows PL-02 and QA-01 are still `todo` although U-51 and U-60 landed: read their
  evidence and set them.
- Before the merge of PR 61: the GitHub branch protection (a required check named after the deleted
  Swift workflow) and the Xcode Cloud workflow that ran `ci_post_clone.sh` (review of PR 61, "Not
  checked"); `scripts/proof-capture/capture-golden-fixtures.mjs` recreates `native/` through its
  default output directory (note 18); the stale ignore lines of `.gitignore` and `.dockerignore`
  (note 17); the sentence "This is the only workflow" in `rn-ci.yml` (note 22).
- The follow-ups for the final report: the undo of a save that fails in the scan (nothing shown);
  whole centimetres for a decimal height; `purchaseSelected` without a catch in the paywall shell;
  the paragraph on testIDs in the parity detail of sign-in; the label "Report sent" in the parity
  detail of the scan; the background-task seam of the sync engine is unused; no release pipeline
  for the React Native app (findings U-70).
