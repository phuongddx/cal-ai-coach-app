# Messages the owner could not send

A turn that a worker result started cannot address that worker without the rework flag and a new
thread. A turn opens at most five new threads: a further unit of the same worker goes into a
thread that is already open, with its thread id, or waits for the next turn.

## State on 2026-11-29 at 00:40

`main` is `543b208`. Landed since 22:50: PR 75 (the scan picker and the review under the compiler), PR 78 (the notes of
three reviews), PR 80 (the compiled Jest run is the default), PR 79 and PR 81 (the evidence runner). Parity: 22 done, 64
partial, 2 todo (PL-09, CL-01), 1 n/a.

| Unit | Worker (thread) | State | Next |
|---|---|---|---|
| PR 62 (U-74f, the diary evidence) | Worker-G2 (03d01476) reported | head `25da3cf` plus the owner's merge of main `0c1b453`; the owner runs the full `run-all.sh` with the API on the Simulator from 00:33 | the owner reads the rows, commits the transcripts, merges; DY-01 to DY-08 `done`; then U-77e for G2 |
| PR 58 (the iOS workflow) | Worker-G1 (73e61e95) | fourth correction (receipt 37e45567): merge main (PR 75 fixes flow 04), install after the uninstall in flow 01 | a green `RN iOS` with its artifact, a re-read of the flows, merge |
| The proof runs of U-82b | Worker-G1 (8234494d) | cold run 3 `46171035025` on main since 00:32 (the second one was red at the warm-up: the URL, fixed by PR 81) | green: the cached run and the second ref, then `rn/u-82b-proof` |
| U-75n (the notes of PR 75) | Worker-S1 (e329cc4e) | running (receipt c1cd37ad) in `rn-u-75n` | review, merge; then U-86 |
| U-86 (every fire event awaited) | Worker-S1 after U-75n | brief `briefs/U-86.md`; worktree `rn-u-86` | the line |
| U-73e (onboarding evidence) | Worker-S1 after U-86 | a runner: GitHub when the proof is green, else the Simulator (free when the owner's run ends) | the line with the runner |
| U-78 stage A | Worker-S2 (142bdd73) | running (receipt 1c6c237c) in `rn-u-78`, 4 hours | review, merge; then U-24 (brief rewritten in three parts) |
| U-24 | Worker-S2 after U-78 | brief `briefs/U-24.md` | a worktree, the line |
| U-77e (profile, settings, billing) | Worker-G2 after PR 62 | a runner | the line |
| U-75e (progress and coach) | Worker-G1 after the proof | a runner | the line |
| U-72e (scan evidence) | nobody | after PR 75 (merged) and a runner | the line |
| PR 61 (U-70) | Worker-S1 | `a1c9c25`; merges LAST | the last merge of main and the lines for the workflows right before the tag |
| U-24b ("Set a reminder" in Coach), U-50 | nobody | U-24b a follow-up; U-50 needs the accounts of Sentry and PostHog | the report |

## For the next owner pull request

- Rule 3 of `standing-orders.md`: a merge commit keeps the subject git gives it (the review of PR 78, note 5).
- The parity rows DY-01 to DY-08 `done` after PR 62, with the deviations that stay (the sheets are bottom cards where the
  frames are full-height screens; the food-search and Add food headers sit in the status-bar row; row titles truncate to
  one line; the grab handle overlaps the "Goal" label; the toast covers the sheet's top in the ED-Safe frames; the app
  reads no contrast setting beyond the tokens; a restored row shows "Edited").
- SC-04 and DY-03 after PR 75 and PR 62 (the picker has no frame: its look is an assumption, to be seen in U-72e).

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
