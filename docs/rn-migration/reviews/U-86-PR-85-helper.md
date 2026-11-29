# Review of PR 85, unit U-86 (head d480275)

## Findings

1. `note | C | apps/mobile/src/features/scan/scanPicker.test.tsx:225-228 ; docs/rn-migration/findings/U-86.md:101-102 | Findings D.1 says the save test "picks a per-serving row"; the row enters through model.addItem and model.setGrams inside act (225-228), not through a pick on the rendered FoodSearchView (no row of the picker is pressed for it). The regression note 1 targets is pinned all the same: the saved detail asserts kcal 1268 (246) and savedKcal 2066 (249), and both fail if the per-100g route's 1267 is written. To do (optional): reword D.1 ("adds"), or pick the row through the picker if the mechanism matters.`

2. `note | C | apps/mobile/src/features/scan/scanPicker.test.tsx:246 | The rendered kilocalories of the per-serving item are still not asserted (no '1268 kcal' text check for the fourth item on the review). The review of PR 82's To do asked only the saved detail, which this PR asserts; the rendered figure stays a gap for a later pass.`

## Verified

The worktree is clean at `d480275` on `rn/u-86-await-fire-events`, even with `origin/rn/u-86-await-fire-events` (`git status --short --branch` prints the branch line only). I ran no fetch, checkout or write outside this review file.

**A. The count** (head `d480275`; parent of the first unit commit `e2e12d9`)

- On the head, `git grep -n "fireEvent" d480275 -- apps/mobile/src` filtered to call lines (`fireEvent` or `fireEvent.<method>(`) prints **120**; **118** carry `await` before the call on the same line. The two without:
  - `features/auth/SignInScreen.test.tsx:536`, `const typeCode = (value: string) => fireEvent.changeText(...)` — a helper that returns the promise; its ten callers all await it: lines 564, 566, 572, 574, 580, 638, 660, 663, 674, 686.
  - `features/diary/__tests__/DiaryDayViewUndoQueue.test.tsx:213`, `const pressing = fireEvent.press(...)` — PR 78's file, the promise is awaited at 218.
- Lines that name `fireEvent` without calling it are import lines and two comments (`SignInScreen.test.tsx:517`, `DiaryDayViewUndoQueue.test.tsx:189`); no call hides in them.
- On `e2e12d9` (parent of the branch's first commit `e8cacdf`) the same 120 call lines exist and **28** lack an `await` before the call: the two above plus exactly the 26 rows of findings U-86 section A — files and line numbers match the table row by row (GramsRuler 124, 125, 129; WheelField 58, 62, 80, 84; Stepper 96; WaterLogSheet 22, 29, 36; SignInScreen 89, 178, 213; PrivacyHealthScreen 108, 126; WaterCard 46; SettingsDetailView 122, 128, 146, 160; FoodSearchView 218, 262, 270; TargetEditSheet 128, 196). 22 of the 26 have no `await` at all and 4 carry it inside the argument (`fireEvent(await screen.findBy…)`: SignInScreen 89, 178; FoodSearchView 218, 262), as the findings say. **26 before, 0 after holds.**

**B. Awaited semantics**

- I walked every hunk of the 14-file diff. Every post-fire assertion is kept and none weakened: the handler now flushes inside the await before the expects run (Stepper.test.tsx:96-97 press then `toHaveBeenLastCalledWith(20)`; FoodSearchView.test.tsx:270-271 back then `onDismiss` once; SignInScreen.test.tsx:89-91 press then `waitFor(onSignedIn)`). No test gained a skip, a guard or an early return.
- The calls inside `await act(async () => …)` (GramsRuler 124, 125, 129; WheelField 58, 62, 80, 84; PrivacyHealthScreen 108, 126; SettingsDetailView 122, 128, 146, 160; TargetEditSheet 128, 196) follow the brief's step 2: awaited inside the awaited act.
- The only case whose meaning changed is FoodSearchView's create-custom case, which had passed because the call was un-awaited (section C of the findings); see C below. In the other ten files the diff adds only `await` keywords — the testID lines of the diff differ by the prefix alone.
- My runs (I) agree with the body: both runners 11 suites / 127 tests, zero `overlapping act` and zero `not wrapped in act` lines.

**C. The deviation** (`FoodSearchView.test.tsx:262-263`)

- The line now reads `expect(await screen.findByTestId('custom.title')).toHaveTextContent('Create custom food')`, replacing `findByText('Create custom food')` + `toBeOnTheScreen`.
- `custom.title` exists on the head: `CustomFoodSheet.tsx:82` renders `SheetHeader … testID="custom"`, and `SheetHeader.tsx:56` derives `testID={titleTestID ?? \`${testID}.title\`}` for the title `Text`. FoodSearchView presents that sheet on the very press the test makes: `FoodSearchView.tsx:232` (`search.createCustom`, `onPress={() => setIsCustomSheetPresented(true)}`, state at 94, Modal `visible` at 261, `CustomFoodSheet` inside at 267). The testID is on no element while the sheet is closed, so the query resolves only once the sheet is open and the text assertion pins the title — strictly stronger than the old line, which (un-awaited) resolved on the search row and asserted nothing about the sheet.
- The deviation is written in findings U-86 section C (lines 90-97), which names the masked assertion, the new form and that it is the single assertion change of the unit; the PR body flags it for the owner too.

**D. The new test of commit 5b0a13d**

- `scanPicker.test.tsx` holds 14 cases on the head: 10 in the `ScanModel.addItem` describe (its at 90, 103, 110, 117, the `it.each` two at 129, then 142, 150, 159, 167), 3 in the ghost-row describe (175, 180, 207), 1 save case (218). My runs print `Tests: 14 passed, 14 total` for this file under both runners.
- The save case does what its sentence says, through the view and the saved detail: it picks Chicken Breast on the rendered FoodSearchView (223, `userEvent.press`), adds the per-serving row and sets 455 g (225-228), presses `scan.save` on the view (229), waits for the saved phase (230), then asserts through the real persistence repository: the fourth detail reads `title: 'Rice bowl', grams: 455, kcal: 1268, source: 'manual'` (246), `savedKcal` is `798 + 1268` = 2066 (249), `persistence.save` still once (247).
- The figures, by `node -e`: `Math.round(195*455/70)` = **1268** (1267.5 exactly — the half point); the per-100g route gives 278.57142857142856 × 455 / 100 = 1267.4999999999998 → **1267**. A regression that writes the converted figure into the detail row now fails lines 246 and 249 — the hole note 1 named (the old save case had only Chicken Breast, a catalog food, whose two routes agree at 248 for 150 g).
- Residuals: the row enters through the model, not a picker pick, and the rendered kcal is not asserted — findings 1 and 2 above.

**E. The notes 1 to 5 of the review of PR 82, each answered in findings U-86 section D**

1. Done — the save test pins 1268 on the saved detail (D above); recorded at `U-86.md:101-102`.
2. Done — the catalog case writes the literal `751` (`scanPicker.test.tsx:147`, arithmetic comment at 146); the `KcalArithmetic` import is removed (imports at 18-26 name no core module) and no reference remains in the file. `node -e`: `Math.round(165*455/100)` = 751.
3. Done — `it.each([['null', null], ['0', 0]])` (129-140): the row starts at 100 g (135), reads 120 (136), 240 at 200 g (137-139); `node -e` confirms both. Both sub-cases run (the 14 include them).
4. Done — `parity-detail/scan.md:71` now reads "14 cases: 10 red then green in U-72c, 2 in U-75n for the half point, 2 in U-86 for a per-serving row without a serving weight" (10 + 2 + 2 = 14).
5. Done — `findings/U-72.md:378` now carries the green run: the `-t "reads its kcal from the serving figures"` command and `Tests: 13 skipped, 1 passed, 14 total` under both runners. The file's 14 tests pass in my runs; the filtered figure itself is the worker's quote (Not checked).

**F. Rule 22 (sentences and identifiers)**

- The three-dot diff filtered on title lines prints one `+` line (`+  it.each([`, `scanPicker.test.tsx:129`) and **no `−` line**: no `it(`/`test(`/`describe(` sentence of `origin/main` changed or moved. The save case's own sentence is unchanged (218); the added sentences are the two cases the notes asked for. The PR-78 precedent (a changed `describe(` title without a tabulated reason) does not recur.
- The testID and label lines of the diff differ only by the `await` prefix, except the one FoodSearchView assertion (C) — a query of the test, not an identifier of the app. No component file is touched at all, so no app-side identifier moved.
- The expectation changes are the ones the notes demand and are recorded in findings section D (the catalog literal D.2, the fourth detail and 2066 D.1, the `it.each` cases D.3); the one modified assertion outside the notes is the FoodSearchView line, recorded in section C. Rule 22's "a test may change only where it asserts a visual value" covers it — it asserts the sheet's title text.

**G. Scope and the rules**

- `git diff --name-status origin/main...HEAD` (merge base `f6269c5`, the main commit the merge `d480275` brought in) lists exactly 14 files: the eleven test files plus `docs/rn-migration/findings/U-72.md` (M), `docs/rn-migration/findings/U-86.md` (A), `docs/rn-migration/parity-detail/scan.md` (M). No package file, no lockfile, no workflow, nothing under `scripts/**`, no `parity.tsv`, no `app/**` file, no production file under `src/design/**` (only its test files). Rule 4 holds; rule 9's port rule does not apply (no Swift or Deno source is ported here).
- `origin/main` moved past the merge to `3d2d964` (PR 58 and PR 84: 8 files — `rn-evidence.yml`, `findings/U-82.md`, `parity.tsv`, `standing-orders.md`, four scripts). `comm` of the two file lists is empty: none overlaps this PR's 14 files, so the merge recipe needs no second merge before this one lands.

**H. Commits and the body**

- `git log --format='%h %G? %an <%ae> | %cn | %s' origin/main..origin/rn/u-86-await-fire-events`:
  - `e8cacdf G … test(rn): await every fire event of the app's tests`
  - `5b0a13d G … test(rn): pin the per-serving rule of the picker through the save and the half point`
  - `d90e9aa G … docs(rn): findings U-86 and the notes of the review of PR 82`
  - `d480275 G … Merge remote-tracking branch 'origin/main' into rn/u-86-await-fire-events` — the subject git writes, as rule 3 prescribes.
- Types `test`/`test`/`docs`, scope `rn`, subjects lowercase imperative; `%G?` is `G` on all four; author and committer are `PhuongDoan <95doanphuong@gmail.com>` on all four. A case-insensitive grep of the four messages for `co-authored-by|generated with|claude|codex|gpt|gemini|glm|anthropic|openai|assistant` finds **0** hits; the PR body (read once via `gh pr view 85`) names no AI either, and its title is the first commit's subject (rule 2).
- The commit bodies agree with the code: e8cacdf says "26 calls in ten test files" — the awaited files are exactly ten (scanPicker has no `fireEvent`; it is the eleventh touched test file).

**I. The check and my runs** (worktree at `d480275`, clean)

- `gh pr checks 85 --repo phuongddx/cal-ai-coach-app`, read once: "Typecheck, Jest and parity gate" **pass** (1m43s); "API suites against PostgreSQL 17, smoke and sync scripts" **pass** (2m7s); "Evidence flows on the Simulator" **pending** — started 02:52Z today, outside this review.
- `npm run typecheck` (worktree root): **exit 0**.
- The eleven touched files, from `apps/mobile`, `npm test -- <the eleven files>`: **exit 0**; `Test Suites: 11 passed, 11 total`, `Tests: 127 passed, 127 total`, `Snapshots: 0 total`, `Time: 28.363 s`; `overlapping act` 0 lines, `not wrapped in act` 0 lines.
- The same files, `npm run test:plain -- <the same files>`: **exit 0**; `Test Suites: 11 passed, 11 total`, `Tests: 127 passed, 127 total`, `Time: 20.983 s`; `overlapping act` 0 lines.
- `apps/mobile/package.json`: `"test": "jest --config jest.compiler.config.js"`, `"test:compiler": "npm run test"`, `"test:plain": "jest"` — the findings' claim that `test:compiler` is an alias of `npm test` and that `test:plain` is the second runner is what the scripts say.
- Body figures checked on the head: 26 before / 0 after (A), 120 calls / 118 awaited (A), ten `typeCode` callers (A), the one deviation documented (C), 14 cases in scanPicker (D), 11 suites / 127 tests under both runners (I above).

## Not checked

- The red proof on the old tree: the "3 overlapping act() prints" and the GramsRuler pair (124, 125) un-awaited on `e2e12d9`. I did not check out the old code; the green side is mine (I).
- "Three runs in a row" per runner: I ran each runner once; the repetition is the worker's claim.
- The `-t` filtered summary "13 skipped, 1 passed, 14 total" quoted at `U-72.md:378`: consistent with the file's 14 passing tests in my runs, but not re-run with the filter.
- `test:guard`, the whole mobile suite, `RN iOS`, anything on a Simulator: not allowed for this review.
- Whether the two green CI jobs ran exactly on `d480275`: the rollup carries no commit id (the precedent of the review of PR 78).
- `scanModel.ts` (the detail row's kcal write) is judged here through the save test's behavior; the file itself is unchanged on `origin/main` and on this branch, and I did not re-read the write site.

## Verdict

PASS+NOTES — no must-fix: the counts hold (26 un-awaited before, 0 after; 120 calls, 118 awaited, the two exempt helpers), the one deviation is stronger than what it replaced and documented in findings section C, the new save case pins 1268 through the saved detail at the exact half point, no test sentence or identifier changed, the scope is the eleven test files and the three documents, the commits and body are clean, RN CI is green and my runs repeat the body's totals; the notes are the "picks" wording in findings D.1 and the still-unasserted rendered kcal of the per-serving item.

## What the owner did
