# Messages the owner could not send

A turn that a worker result started cannot address that worker without the rework flag and a new
thread. A turn opens at most five new threads: a further unit of the same worker goes into a
thread that is already open, with its thread id, or waits for the next turn.

## State on 2026-11-28 at 22:30

`main` is `2383562` (PR 64, PR 70 and PR 74 landed after `b1bd279`). After PR 76 the parity table
counts 22 done, 64 partial, 2 todo (PL-09, CL-01), 1 n/a.

| Unit | Worker (thread) | State | Next |
|---|---|---|---|
| PR 76 (owner: TD-01 and AU-01 done) | owner | head `42f63c2`, checks running | merge on the checks |
| PR 73 (U-80 stage A, the icon) | Worker-G2 (6ab205df) | correction pushed (`a52325b`): the Android sentence, the steps for Phương, the splash at 1024 px, tRNS, the slash, the fixtures | the owner reads the delta and merges; then PL-17 `partial` and an owner pull request that wires the icon check into the gate and RN CI |
| U-74f (the diary evidence again, PR 62) | Worker-G2 (03d01476) | on the Simulator since 22:05, main merged at `d48604e` | the owner opens every row, merges; DY-01 to DY-08 `done` |
| PR 58 (the iOS workflow) | Worker-G1 (73e61e95) | head `70c4c8f`; run 46156534186 in progress since 21:48 | `RN iOS` green with its artifact (the review at 508 kcal), a re-read of the flows, merge |
| The proof runs of U-82b | Worker-G1 (2f0bc688) | not started at 22:10 (no run of RN Evidence) | a dispatch on main, a cached run, two refs; evidence into `rn/u-82b-proof` |
| PR 75 (U-72c) | Worker-S1 (1c13f27f) | head `85398a5`, running | review, merge; then the compiled Jest run as the default (an owner pull request) |
| U-84d (the notes of three reviews) | Worker-S2 (5de9998f) | running (receipt 690a89dc) in `rn-u-84d` | review, merge; then U-78 stage A |
| U-78 stage A | Worker-S2 after U-84d | worktree `rn-u-78` ready (branch `rn/u-78-widgets-activity`, from main `2383562`) | the line |
| PR 61 (U-70) | Worker-S1 | `a1c9c25`; merges LAST | the last merge of main and the lines for the workflows right before the tag |
| U-73e, U-75e, U-77e | nobody | a runner: GitHub when the proof runs are green, otherwise the Simulator after U-74f | U-73e to Worker-S1, U-75e to Worker-G1, U-77e to Worker-G2 |
| U-72e | nobody | waits for PR 75 | - |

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
