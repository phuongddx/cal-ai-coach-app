# Messages the owner could not send

A turn that a worker result started cannot address that worker without the rework flag and a new
thread. A turn opens at most five new threads: a further unit of the same worker goes into a
thread that is already open, with its thread id, or waits for the next turn.

## State on 2026-11-29 at 10:40

`main` is `b456a04` (PR 85 at 10:15, PR 87 at 10:33, PR 86 the cache of the runner at 10:43). Parity: 30 done, 56 partial, 2 todo (PL-09, CL-01), 1 n/a.

**The order to done (Phương asked through Bo's at 10:08).** One pull request per area closes its rows, as
PR 84 did for the diary. The times are targets in Vietnam time; a second correction round in an area moves
its end by two to three hours.

| Order | Area (rows) | Who | Target |
|---|---|---|---|
| 1 | Diary: the sheets at the height of their frames (U-74g; the rows are done) | Worker-G2 | 12:30 |
| 2 | Tests (QA-02, QA-03) and the rows whose note is stale (PL-14, BE-07, CO-05) | owner | 13:00 |
| 3 | Widgets and Live Activity, stage A (PR 83) | Worker-S2 | 13:00 |
| 4 | Onboarding (OB-01 to OB-10) | Worker-S1 (answered at 11:00; its run 46220838364 ends about 11:27); GitHub runner | 14:00 |
| 5 | Progress and Coach (PG-01 to PG-04, CH-01) | Worker-G1, GitHub runner (run 46221639378 ends about 11:40) | 13:00 |
| 6 | Data (U-87): DB-01, DB-04 to DB-07 and PL-03 on GitHub (Worker-G2), the rows DB-02, DB-03, PL-04, NW-01, NW-04 and BE-07 with the API on the machine after stage B, or on GitHub once the API is in the workflow (an owner pull request) | Worker-G2; owner | 15:30 without the API; 18:00 with it on the machine |
| 7 | Profile, Settings, Billing (PR-01 to PR-03) | Worker-S1 when its card is answered (worktree `rn-u-77e` is ready), else Worker-G2 after U-87 | 14:00 with S1; 17:00 without |
| 8 | Scan (SC-01 to SC-07) | Worker-G1 beside U-75e, GitHub runner; no change under features/scan before the merge of PR 83 | 14:30 |
| 9 | Platform on the Simulator (PL-11, PL-12, PL-17 by stage B; PL-01, PL-05, PL-08 by citation) | Worker-S2 on the machine | 19:00 |
| 10 | Notifications (PL-10, U-24) | Worker-S2 | 20:00 |
| 11 | The tag `archive/swiftui-final`, PR 61, the final report | owner | 21:00 to 22:00 |

Rows that wait for Phương (they stay `partial` until he acts; the report lists the steps): NW-03, BE-06,
BE-09, BE-10, BE-12, PL-09, PL-15, and on a real device the looks of PL-11, PL-12 and PL-13.

| Unit | Worker (thread) | State | Next |
|---|---|---|---|
| PR 86 (the runner caches the prebuild output) | owner | merged `b456a04` at 10:43: its first cold run 46218351867 green in 36 m 24 s (build 1176 s, the four flows at 0 failed); the cold run on `main` with the seven flows that need no API, 46221723444, runs since 10:44 (the owner waits on it) | when it ends: one warm run to measure; the number into findings U-82b and into the threads of the workers; seven flows at 0 failed close PL-01, PL-05 and QA-03 |
| U-73e onboarding | Worker-S1 (a7b1579a) | answered by the owner at 11:00 through post_to_thread with a wake (the thread still shows the card as unread); its run 46220838364 ends about 11:32 (the owner waits on a watcher, pid 17347 and wakes S1) | S1 was answered by the owner at 11:00 (the macOS runner; the card can be dismissed); the owner wakes it at the end of its run; then U-77e (worktree `rn-u-77e`) |
| U-74g | Worker-G2 (266c7f13) | two runs died the same way: the dumps of axe are empty on this Simulator session while the welcome is on screen (read by the owner at 10:36 to 10:38); the reboot cured the empty dumps; run 3 (from 10:44) read by the owner at 11:12: flows 01 to 06 at 0 failed each; G2 wakes on its own wait; the estimate of G2: the pull request about 12:00 | after the pull request of U-74g: U-73e (the rows of onboarding, if S1 is still stopped), else U-77e on GitHub (worktree `rn-u-77e`) |
| U-75e progress and coach | Worker-G1 (37b5971b) | the flow is pushed; one run 46221639378 dispatched 10:43 (old workflow, warm), ends about 11:40; G1 has a wait on it; head `611eeba` (main with PR 86 merged) | the report; the estimate of G1: the pull request at the earliest 13:00 |
| PR 83 (U-78 stage A) | Worker-S2 (4acddbeb) | the review of the correction (`reviews/U-78-PR-83-correction.md`): the code answers every item; FAIL on two points of the findings (six changed test sentences without rows; a quoted log line rewritten); S2 repaired them (head `42130a2`, read by the owner); the push started a new evidence run 46221844608 (the paths filter holds on the whole diff of the pull request) and the run of `6c77a05` is replaced; the owner waits on a watcher of the new run | merge when RN CI and 46221844608 are green (about 11:50); then the line for part two |
| U-78b stage B | Worker-S2 (d4d8ac53) | part one done: the flow with switches for the steps never tried and the plan with fourteen blocks under `/tmp/u78b`; five notes where the brief differs from the repo (the frames are in sections 15 and 18 of FRAMES.md; one widget in the gallery, the ED-Safe flag by the payload; the labels of the capture screen; the size limit of `shot()`; no `shutdown all`) | the line of the owner after the merge of PR 83 and the release of the Simulator (erase the device first) |
| U-72e scan | Worker-G1 (04ed1a4c) | the flow is pushed (`3d55355`); run 46223236762 from 11:05 under the new workflow; no wait of G1 here: the owner's watcher pid 34276 wakes the thread | the rows after the rows of U-75e |
| U-73e first pass | Worker-S2 (0edf987e) | closed at 11:03: S2 confirmed, its orphaned wait ends at 14:00 by itself (to be ignored); the worktree `rn-u-73e-b` and its local branch are removed; the three notes of S2 on the flow of S1 are in the thread of S1 | nothing |
| U-87 data | Worker-G2 (41a453ba) | the flow is pushed (`6775a0d`); run 46223720107 queued at 11:11 behind the five macOS jobs in use; the owner's watcher pid 34277 wakes the thread | the rows after the pull request of U-74g |
| U-77e | Worker-S1 when its card is answered, else Worker-G2 after U-87 | worktree `rn-u-77e` is ready | the line |

No Jest, `npm test`, `tsc` or build on the machine while `/tmp/coachcal-rn-sim.lock` exists (the load of three Jest
runners broke the first flow of the capture of U-74g at 10:15). Workers log under `/tmp/<unit>-*.log`, never in `rn-logs`: the wildcard cleanup of the owner at 10:06 removed
the live log of the run of U-74g.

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
