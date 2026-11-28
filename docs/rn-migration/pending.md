# Messages the owner could not send

A turn that a worker result started cannot address that worker without the rework flag and a new
thread. A turn opens at most five new threads: a further unit of the same worker goes into a
thread that is already open, with its thread id, or waits for the next turn.

## State on 2026-11-28 at 21:25

`main` is `6a227ec`. Landed tonight: PR 65 (the integration half of the CI), PR 69 (the docs of
the owner), PR 68 (the sync store), PR 37 (the diary). A merge takes its verdict from the checks
of GitHub on the head, an independent review, and the owner's read of the evidence; the tree of
the merge is computed before with `git merge-tree --write-tree` and compared after.

| Unit | Worker (thread) | State | Next |
|---|---|---|---|
| PR 63 and PR 66 (U-84 A and B) | Worker-S2 (c22ca8d0) | merging the main that holds PR 37 into A, then A into B (receipt d2db5bc1); the reviews of the old heads run | the owner reads the resolutions, merges A, then B |
| PR 67 (U-76e) | Worker-S1 (1c13f27f) | the second capture of the five rows on the Simulator (receipt 324f7e22) | merge; TD-01 `done` |
| PR 70 (U-77ce) | Worker-G2 (11b3cc20) | corrected at `85c2404` (the High Contrast row); row 112 keeps six digits (the Simulator was taken); its review runs | merge; AU-01 `done` |
| PR 64 (U-82b) | Worker-G1 (2f0bc688) | correction 2 queued behind the run on PR 58 (receipt 200d8eb5): the timeout, the cache, the transcripts | merge, then the proof runs by G1 (a dispatch on main first) |
| PR 58 (U-82, the iOS half) | Worker-G1 (73e61e95) | head `ac71fcd` (the driver timeout at 900 s); the run 46151551390 in flight | `RN iOS` green with its artifact, a re-read of the flows, merge |
| PR 62 (the diary evidence) | Worker-G2 after U-80 | waits for PR 63 | capture again on the merged code: the delete confirm, the undo toasts, the Delete of the edit sheet, `run-all.sh` at `0 failed` |
| U-72c (item 4 and the scan under the compiler) | Worker-S1 after PR 67 | waits for PR 63 (it brings `npm run test:compiler`) | briefs/U-72c.md |
| U-80 (the icon, stage A) | Worker-G2 (6ab205df) | running (receipt eb396a47) | review, merge; stage B needs a build |
| U-78 (widgets and Live Activity, stage A) | Worker-S2 after PR 63 and PR 66 | brief ready (briefs/U-78.md) | a small pull request for the notes of PR 37 first |
| PR 61 (U-70) | Worker-S1 | corrected at `a1c9c25`; merges LAST | the last merge of main and the lines for the workflows right before the tag |
| U-73e, U-75e, U-77e | nobody | wait for PR 66 and a runner (the Simulator or GitHub after PR 64) | one at a time |
| U-72e | nobody | waits for U-72c | - |
| U-24, U-50 | nobody | U-24 after PR 66 (it touches settings and coach); U-50 needs the accounts of Sentry and PostHog | briefs to write |

## Could not be sent at 21:27: the agents server answered "unauthorized" again

The messages below are written; send them when the server answers. Until then the pulls wait.

- **To Worker-S2 (thread c22ca8d0, rework), after the merges**: the correction of PR 63 and PR 66
  on the merged heads. ON A: `canInstrument` true or `instrument: false` inward in
  `apps/mobile/jest.compiler-transformer.js`; the dead spy of `DiaryDayViewSnapshot.test.tsx`
  removed; the midnight consequence of the today flag written in the findings (or pinned by a
  test that moves the clock). ON B: the `GeneratingPlanScreen` case and row; the limits of the
  guard in its header and in section 8, plus the exact rule `model.getSnapshot()` under
  `src/features` with its test; the three sentences aligned with their tests; the five comments
  of the models; one paragraph on the values derived from the clock and fixed at publish. Then
  `npm test`, `npm run test:compiler` (the two failures of the scan are known), `npm run test:guard`
  quoted on each head; push both; read the check once on each head. Timebox 60 minutes. PR 63
  (A) is MERGED (35fd2ba): A's notes can land in the branch of B or in the small pull request of
  the notes of PR 37.
- **To Worker-G2 (thread 11b3cc20, rework)**: the correction of PR 70 on head `85c2404`, from
  `reviews/U-77ce-PR-70.md`: findings 2 to 5 (the caret of row 109 said or taken again; the
  differences of rows 61, 62 and 108 to 111 that the rows do not carry; the reason of the derived
  row: a 429 carries VALIDATION_ERROR and draws the line of the frame) and notes 6, 7, 8 and 12.
  Twenty minutes, no Simulator.
- **To Worker-S1 (thread 1c13f27f or a new thread) after the second capture of PR 67**: U-72c
  (briefs/U-72c.md): PR 37 and PR 63 are on main, so its condition holds.
- **To Worker-G2 (a new thread) after U-80 and the correction of PR 70**: the re-capture of the
  diary rows on PR 62 (the worktree rn-u-74e, a merge of main first), with the Simulator.

## The lines the owner writes into threads

- To Worker-S1 when PR 63 is merged: "U-72c" (a new branch from the new main).
- To Worker-G2 when PR 63 is merged and U-80 has reported: the re-capture of the diary rows on
  PR 62 (the worktree rn-u-74e, a merge of main first), with the Simulator.
- To Worker-S2 when PR 63 and PR 66 are merged: the small pull request for the notes of the final
  review of PR 37 (notes 1 to 4 and 7 to 9), then U-78 stage A.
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
