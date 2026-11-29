# Review of the correction of PR 83, unit U-78 stage A (head 6c77a05)

The independent reviewer of the owner (read-only, model glm-5.4), of the nine commits that answer
`reviews/U-78-PR-83.md`.

## Findings

1. must-fix | D | apps/mobile/src/features/scan/scanActivity.test.ts:74; apps/mobile/src/widgets/CaloriesWidget.test.tsx:204, :218; apps/mobile/src/widgets/ScanLiveActivity.test.tsx:43, :189, :203; docs/rn-migration/findings/U-78.md:100-112 | Six test sentences changed between `99b14ed` and the head and none has its row in the rule-22 table (the table stops at the changes against `main`). Old → new: "copies a captured still into the App Group and hands the widget its file URI" → "writes a small copy of the captured still into the App Group and hands the widget its file URI"; "uses the Ember surface, text and accent values of tokens.ts" → "names the ember surface, the ember text, the accent and the ink, each from its own token"; "uses the dark-mode macro colours of tokens.ts for the macro bars" → "…, one per bar"; "draws the surface from the ember token the widgets share" → "draws the surface and the ink on the accent from lightColors.ember (#141210): darkColors.ember is #1C1A18, not drawn"; "fills every region the frames draw" → "fills every region the frames draw, per stage: frame 90 puts Review at the trailing edge and nothing at the bottom"; "uses the dark Ember tokens of tokens.ts for surface, text, accent, track and the three status colours" → "names the dark Ember tokens for text, accent, track and the three status colours". No sentence of `main` is among them (all six were added by this PR) and no test is weakened (each new body keeps the old assertions, see D). But rule 22 keeps the sentences unless the change is tabulated, and the table's own sentence is false on the head: "the only ones whose sentence or meaning changed. Everything else in the scan suites keeps its sentence and identifier" (`U-78.md`:102-103) — `scanActivity.test.ts` is a scan suite and its sentence changed. To do: six rows (old, new, why: findings 3, 4 and 12 of the first review) and the sentence at 102-103 limited to the changes against `main`.

2. must-fix | F/A-11 | docs/rn-migration/findings/U-78.md:72-79; /tmp/u78-step5-red.log:50 | Note 11 is not done; the quote was edited instead of the claim. The block titled "Red runs (quoted)" now cites `/tmp/u78-step5-red.log` with the line "in ED-safe mode the ready update carries no kcal but keeps the confidence tier and the item count". The log's own line 50 reads "…carries no kcal and no confidence". The correction changed that line (`git diff 0bdd0e1..6c77a05` shows the `-` and `+` pair). So the findings now state that the final sentence was seen red, which is what note 11 said was not so. Rule 14 is "evidence beats description". To do: put the log's line back and add one sentence: the test was renamed and extended to keep the tier (frame 91) after that run; the tier assertion was not seen red.

3. note | C | apps/mobile/src/features/scan/scanActivity.ts:153-156, :229-238; scanActivity.test.ts:81-90, :257-266 | Two removals the code does have no assertion. When `writeThumb` throws, `start` calls `removeFile(name)` (155); the test "draws no thumb for a bundled fixture image or when the copy fails" (81-90) never asserts `files.remove`. The seam test asserts that the source is not deleted (265) but not that the temp file is (the `finally` at 232-238). Suggestion: `expect(failing.files.remove).toHaveBeenCalledTimes(1)` and `expect(deleted).toContain('file:///cache/upload-1024.jpg#manipulated')`.

4. note | A | apps/mobile/src/data/widget/widgetFeed.ts:26, :59, :70-73 | A refused publish is retried on every tick for as long as the flag differs from the last published one, with no bound: three reads of the store, a publish attempt and a `widget-publish-failed` log line each second (`publishedEdSafe` stays `null` if the first publish is refused, and `false !== null`). In practice `publish` answers false only when `updateTimeline` throws (`WidgetObject.swift`:20-23, `UpdatedTimelineWithoutLayout`), which a build able to import `CaloriesWidget.tsx` cannot reach, so I found no live path. The comment at line 26 ("the feed then tries again on the next tick or read") holds for the flag only: a refused publish of a new meal with an unchanged flag waits for the next read, as before the correction.

5. note | C | apps/mobile/src/features/scan/scanActivity.ts:151; scanModel.ts:516-529 | The copy is now awaited before `factory.start`, so the window in which a start resolves after its scan ended (a cancel, or `dispose` on unmount) is the time of one image resize instead of one native call. The card can appear on the Lock Screen for a moment and then end itself. Guarded by the session counter (`scanModel.ts`:518-524; test `scanModelTransitions.test.ts`:608-618). Not a defect.

6. note | E | origin/main `ac8f40a`; docs/rn-migration/findings/U-78.md:3-4; parity-detail/scan.md | `origin/main` moved again after the merge: 48 paths since the merge base `3d2d964`, one in common with this PR, `docs/rn-migration/parity-detail/scan.md`. The hunks do not overlap (`main` changed line 71; the PR adds at 106-121, `git diff -U0`). The PR needs `main` merged once more before it lands (standing-order rule 3); the findings name `3d2d964`, true at the time of the merge.

7. note | G | commit `bfeb143` | "feat(rn): widget families small, medium, ED-Safe and Lock Screen on Ember (U-78)" has no imperative verb. It is before the first review and history is not rewritten (rule 2). Recorded only.

## Verified

**A. Findings 2 to 7 and notes 8 to 17 of the first review**

- **2 done.** `ScanFlowView.tsx:6` imports `useEffect`; `:53` `useEffect(() => () => void model.dispose(), [model])`; `scanModel.ts:580` `dispose: endScanActivity`. Test `scanScreens.test.tsx:337-354`. The route keeps `ScanFlowView` mounted while the picker modal (`app/scan/index.tsx:142-157`) and `/plans` (`:159`) are open, so `dispose` fires when the flow is left. On a tree without line 53 nothing calls `end` on unmount (the first review's grep), so `waitUntil(() => activity.end.mock.calls.length === 1)` at `:350` throws `condition never became true within 5000ms` (`scanTestKit.ts`:88-94). Red is certain.
- **3 done.** (a) `scanActivity.ts:44` `ACTIVITY_THUMB_WIDTH = 168`; `:223-226` `manipulateAsync(sourceUri, [{ resize: { width: 168 } }], { compress: 0.7, format: JPEG })`; test `scanActivity.test.ts:257-266`. (b) `:162-166` the catch of `start` removes the copy; test `:142-148`. (c) `:128-131` a swept instance found in `tracked` loses its copy; test `:150-162`. (d) `:109-119` and `:135` every `scan-thumb-<ms>-<n>.jpg` older than `maxMs` goes at each sweep; test `:164-173`. The refusal test on the old code: no removal in the catch, so `:146-147` fail.
- **4 done.** `CaloriesWidget.tsx:102-112`: one surface, no read of `colorScheme` (`git grep` in the two layouts prints nothing). Drift tests both ways: `CaloriesWidget.test.tsx:200-229`, `ScanLiveActivity.test.tsx:185-205`. Per-frame rows `U-78.md`:137-139, 144. Red on the old branch (`99b14ed` `CaloriesWidget.tsx`:102-107 had `#F7F5F2` and `#5F5B57`): `:212-216` and `:223-229`. The author's "2 widget tests" matches.
- **5 done.** `U-78.md`:215: frames 85, 86, 87, 104 "by hand: the first addition of the widget through the widget gallery (`simctl` cannot drive it)".
- **6 done.** `scanModel.ts:499` `caloriesRemaining: isEdSafe ? 0 : remaining`; comment `:491-492`; `scanTypes.ts`:155-157. Test `scanModelTransitions.test.ts:505-521`: `fakePersistence` loads `todayKcal: 376, goalKcal: 2000` (`:31`), so the old code sends 1624 and `:518` fails for `[true, 0]`. The author's "1624 against 0" matches.
- **7 done.** `WidgetSnapshotPublisher.ts:59-62`; tests `WidgetSnapshotPublisher.test.ts:57-84` (the four values at midnight, streak and ED-Safe kept) and `:86-90` (an older payload gains none). Without the four spreads the `toEqual` at `:68-81` fails.
- **8 done.** The accepted limit: `U-78.md`:169-172 ("with the app suspended or killed, the card stays (stale after 8 h) until the person dismisses it or the app runs again").
- **9 done.** `widgetFeed.ts:89` `pollEdSafe(intervalMs = 1000)`; `:72` compares with `publishedEdSafe`; `:59-62` marks it only after a publish. Windows in `U-78.md`:162-168. Red on the old code: `:105-112` (the old watch enqueued on every tick, so `goalReads` moves), `:126-136` (old `lastKey = key` before the throw, the next tick dedupes, published stays `[false]`), `:140-150` (same with false), `:157-166` (old signature `pollEdSafe(read)`, `read` undefined).
- **10 done.** `scanModelTransitions.test.ts:409-422`. The two assertions are on `main` at the lines the table names (`3d2d964` `:451` "undo ends it at once", `:462` "already ended: undo does not end it twice"); rows `U-78.md`:110-111; the cover is as written (`:565-576` `end` with `activity-1`, `start` once; `:578-590` `end` once after `dispose`). This test passes on the old code too; the author claims no red.
- **11 not done** — finding 2. The findings' line 79 does equal the test name at `scanModelTransitions.test.ts:494`.
- **12 done.** `ScanLiveActivity.tsx:215-216`: ready → `expandedTrailing: button('Review', …)` and no `expandedBottom`; processing → the bar at the bottom; failed → Open at the bottom. `expandedTrailing` is in the SDK type (`Widgets.types.d.ts`:204). Tests `ScanLiveActivity.test.tsx:43-60`, `:105-108`. Recorded `U-78.md`:32-34, 142 and `platform.md`. Both tests fail on the old layout (no `expandedTrailing`); the author claims no red.
- **13 done.** `U-78.md`:191-193; `platform.md` "No High Contrast variant exists for the widgets (deviation)". `#141210` is read from `lightColors.ember` (`ScanLiveActivity.test.tsx:203-205`).
- **14 done.** `CaloriesWidget.tsx:323` `ring(120, 26)`; `:354` `ring(96, 22)`; test `CaloriesWidget.test.tsx:97-110` (104 and 24 on the old code, so red); `U-78.md`:137, 139, 144, 194-197.
- **15, 16, 17 recorded.** `U-78.md`:198-204.

**B. The owner's decisions**

- Ember surface in every appearance: `CaloriesWidget.tsx:102-112`; test `CaloriesWidget.test.tsx:223-229` (light and dark draws identical for four families and both flags). The activity never reads an appearance (`ScanLiveActivity.tsx:38-41`, `:51`).
- `caloriesRemaining: 0` under ED-Safe: `scanModel.ts:499`. Not drawn: the layout never reads the field.
- Swept at app start and before a scan: `binding.ts:162` `void liveScanActivity.sweep()…`, inside `startDataBinding()` (`:151`), which `launchSequence.ts:83` calls once; `scanActivity.ts:145` `await sweepActivities(true)` before each start; `:191-197` `sweep()` skips what `tracked` holds (`:127`). `getInstances()` reads ActivityKit's list, earlier runs included (`LiveActivityFactory.swift`:39-60).
- `expandedTrailing` carries Review: `ScanLiveActivity.tsx:215`.
- Thumb of about 168 px: `scanActivity.ts:44`, `:223`.
- The route: `git diff origin/main...HEAD -- apps/mobile/src/app/scan/index.tsx` shows line 27 (`noopScanActivity` → `liveScanActivity`) and line 80 (`activity: liveScanActivity`) and nothing else; `git diff 99b14ed..6c77a05 --` that file is empty. There is no sweep call in the route; the one call is in `binding.ts`.

**C. The thumb**

- The copy is made by `expo-image-manipulator`'s `manipulateAsync` (`scanActivity.ts:222-226`), the same one-shot call the capture uses (`scanCapture.ts:102-112`), then moved by `expo-file-system`'s `File.copy` (`:227-231`). The file in the App Group is a new 168 px JPEG whatever the source: the 1024 px upload still (`scanCapture.ts:131-132`) or the barcode original (`:129`). The fixture (a number, `scanCapture.ts:82`) and a live barcode read (`thumb: null`, `:155`) write nothing (`scanActivity.ts:147`).
- The copy can reject (unreadable source, a missing module, no App Group). `start` catches it (`:153-156`), removes the name, and still starts the activity without a picture (`thumbUri` null, `:158`); the scan request is independent of the port (`scanModel.ts:516`, fire and forget). Tests `scanActivity.test.ts:81-90` (`resolves.toBe('act-1')`, `thumbUri: null`) and `:126-131`. If `factory.start` then throws, the copy goes (`:164`).
- Three removals, three tests: `:142-148`, `:150-162`, `:164-173`; the app-start sweep `:175-191` and `binding.test.ts:113-127`.

**D. Rule 22**

Method: `git grep -o` of every `it(`, `test(`, `describe(` with a literal on the call line, over every `*.test.ts(x)` under `apps/mobile`, compared as sorted lists. Sentences with a literal: `main` 1479, `99b14ed` 1586, head 1618.

- `origin/main` → head: removed 2, "the Live Activity ends itself when its lifetime runs out" and "the Live Activity starts after the save with the calories remaining and the ED-safe flag", both tabulated (`U-78.md`:107-108). Added 141, none replacing a sentence of `main`. Same sentence, new body: "a refused Live Activity is silent" (tabulated, `:109`), "opens the scan flow from the Review button" (`expandedBottom` → `expandedTrailing`), "draws no thumb for a bundled fixture image or when the copy fails" (`copyIn` → `writeThumb`). I do not print the 109 sentences added before the first review (new tests of this PR: binding 7, snapshotFromMeals 5, widgetFeed 3, scanActivity 13, scanModelTransitions 15, CaloriesWidget 19, ScanLiveActivity 22, widgetFamilies 4).
- `99b14ed` → head: changed 6 (finding 1; no row). Added 32: `binding.test.ts` describe "startDataBinding: the scan Live Activity sweep at app start", it "sweeps once when the app starts: a card the killed app left behind goes", it "a sweep that rejects never breaks the binding"; `WidgetSnapshotPublisher.test.ts` it "resets the four fields of the day at midnight when the payload carries them, and keeps streak and ED-Safe", it "adds none of the four fields to a payload that does not carry them"; `widgetFeed.test.ts` describe "the ED-Safe watch compares against the flag the feed last published", it "does no read at all on a tick while the flag still equals the one on the widget", it "republishes a flag that flipped and flipped back inside one poll window, after a diary push carried the flipped one", describe "a publish that failed is retried by the next tick", it "keeps the flag unpublished until a publish went through, so the poll tries again", describe "a publish answered false is retried too", it "the real publish answers false when the widget refuses: the flag stays unpublished", describe "pollEdSafe", it "ticks every 1000 ms by default and stops on unsubscribe: the feed decides whether the flag moved"; `scanActivity.test.ts` describe "the thumb copy in the App Group", it "removes the copy again when the system refuses the start", it "a sweep at the next start removes the copy of the instance it ends", it "removes a copy older than eight hours at the first start, and keeps a younger one and files that are not its own", it "the app-start sweep ends an activity a killed app left and drops an old copy, but never ends the scan this process runs", it "a sweep never throws, with the module missing or an instance that cannot end", describe "the real folder seam", it "shrinks the source to 168 px before it copies, and copies the shrunk file, not the source", it "lists the folder by file name"; `scanModelTransitions.test.ts` it "undo touches no activity: the save already ended it", it "under ED-safe the content state carries caloriesRemaining 0 and a normal one carries the real figure"; `scanScreens.test.tsx` it "closing the review without saving ends the Live Activity once"; `CaloriesWidget.test.tsx` it "draws the ring at the 120 pt of frame 87 with a 26 pt number; the small ring stays at 96 pt until stage B", it "every hex literal of the function is a value of tokens.ts", it "draws no light-mode value: no light surface, no light secondary text, no light macro colour", it "the surface is the same in a light and a dark appearance: the two draws are identical"; `ScanLiveActivity.test.tsx` it "every hex literal of the function is a value of tokens.ts", it "the expanded Review button of the ready state is the button of the card: label, 44 pt, orange, the scan link". No `describe` sentence removed in either range. The merge of `main` brought no test sentence.
- No test weakened: I compared each old body (`99b14ed`) with its new one. "names the ember surface…" keeps the four assertions and adds one; "…one per bar" replaces a containment check by an exact per-bar check; the two activity renamings check three stages where the old one checked `ready` only; "names the dark Ember tokens…" keeps its list unchanged.
- Identifiers: `99b14ed` → head, empty diff for `testID=`, `accessibilityLabel=`, `accessibilityIdentifier=` props and for `accessibilityLabel('…')` modifier calls (544 strings on both). Against `main`: no testID, no identifier removed or changed; the PR adds the spoken labels of the two widget layouts, all before the first review (`CaloriesWidget.tsx`:174, 261, 274; `ScanLiveActivity.tsx`:95, 108). No test lookup (`getByTestId` and the like) was removed.

**E. Scope**

- `git diff --name-only origin/main...HEAD`: 26 paths, merge base `3d2d964`. All inside the writable list: `app.config.ts`, the route's two lines, `data/binding.ts` and its test, `data/widget/` (6), `features/scan/` (7), `widgets/` (6), `findings/U-78.md`, `parity-detail/scan.md`, `parity-detail/platform.md`.
- `git diff --name-only 99b14ed..6c77a05`: 63 paths. 19 are the correction's (`git diff --name-only 0bdd0e1..6c77a05`, all inside the list). The other 44 came with the merge `0bdd0e1` (parents `99b14ed` and `3d2d964`): evidence of U-74, `findings/U-74.md`, `U-82.md`, `parity.tsv`, `standing-orders.md`, three scripts and the `rn-evidence.yml` workflow. None differs from `3d2d964`; the combined diff of the merge is empty (no conflict resolved by hand). No path outside the scope. `package.json` and the lockfile are untouched.

**F. The findings** (`docs/rn-migration/findings/U-78.md`)

- Stage B table `:213-218`: 85, 86, 87, 104 by hand for the first addition.
- Poll `:162-168`: 1000 ms, compared with the last published flag, the two windows.
- Accepted limit `:169-172`; the sweep at app start `:44-45`, `:169-172`.
- The two removed assertions `:110-111`, with the covering tests.
- "No High Contrast variant" `:191-193` and `platform.md`.
- Ring `:137` (96/22 against 112/26, the reason), `:139` (120/26), `:144`, `:194-197`.
- Counts match the head: 18 (`scanActivity`), 26 (`ScanLiveActivity`), 27 (`CaloriesWidget`), 3 (families), `:114-116`.
- What the tree contradicts: `:79` (finding 2) and `:102-103` (finding 1). The rest of the file matches what I read.
- Rule 20: `git grep "edSafeMode\(|edSafeHidden\(|useEdSafeHidden\("` over `src/widgets` and `src/features/scan` prints nothing on the head.

**G. Commits** (`git log --format='%h %G? %an <%ae> | %cn | %s%n%b' origin/main..HEAD`)

- 15 commits, 15 `G`, author and committer `PhuongDoan <95doanphuong@gmail.com>` on all.
- The nine of the correction: `379cb9e` fix, `f63e2a7` fix, `6adea9c` fix, `83bac3d` fix, `c8791f3` fix, `068d92b` fix, `84959a6` test, `bf6a090` fix, `6c77a05` docs — each `type(rn): imperative lowercase`, the last with a one-line body.
- `0bdd0e1` and `d1c78a8`: "Merge remote-tracking branch 'origin/main' into rn/u-78-widgets-activity", git's subject, empty body.
- `99b14ed` docs, `7f2841a`, `bfeb143`, `105d04f` feat. The body of `7f2841a` says "ED-Safe drops the kcal figure from the content", true on the head.
- No trailer on any commit; a grep of the messages and of the added lines for Co-Authored-By, Generated with, Claude, Codex, GPT, Gemini, GLM, OpenCode, Copilot prints nothing. Finding 7 is the one subject without a verb.

**H. The checks of the head** (each command run once)

- `gh pr view 83 … --json statusCheckRollup,headRefOid,mergeStateStatus`: open, head `6c77a056a7d514708f6e3620deb48ae56f04e20e`, `mergeStateStatus` `UNKNOWN`.
- "RN CI" / "Typecheck, Jest and parity gate": `SUCCESS`, `COMPLETED`, completed 2026-11-29T03:15:51Z (run 46219370437).
- "RN CI" / "API suites against PostgreSQL 17, smoke and sync scripts": `SUCCESS`, `COMPLETED`, completed 2026-11-29T03:16:12Z.
- "RN Evidence" / "Evidence flows on the Simulator": `IN_PROGRESS`, started 2026-11-29T03:15:05Z (run 46219370457).
- `gh run list … --workflow "RN Evidence" --branch rn/u-78-widgets-activity --limit 3`: run 46219370457 `pull_request` `in_progress` (26m34s at the read), 2026-11-29T03:13:28Z; run 46217790088 `pull_request` `cancelled`. The rollup ties run 46219370457 to the head. It was still running.
- The lock existed, so I ran none of the three suites, no `tsc`, no `parity:check`. The only evidence that Jest and the typecheck pass on `6c77a05` is the "RN CI" job.

## Not checked

- Every suite, locally (the lock): `npm run test`, `npm run test:plain`, `npm run test:guard`, the root `npm run typecheck`, `npm run parity:check`, `gen-tokens --check`. The findings' lines 124-131 are the author's.
- The red runs of the correction: no log exists in `/tmp` or in the log directory; I judged each from the test and the diff, as above. That the tests "came first" is not visible in the final tree.
- The brief `briefs/U-78.md`: not in this worktree (gitignored planning state). I read rule 22 in `standing-orders.md`:104-107 and took the rest from the task.
- Everything the SwiftUI runtime does: whether a 44 pt "Review" capsule fits the expanded trailing region; `uiImage` reading the 168 px copy from the App Group; `manipulateAsync` on a device for that copy (the findings say unverified, `:180-181`).
- Whether the sentence in `U-78.md`:159 ("a light secondary text that was no token") describes an earlier state of the development; on `99b14ed` the value was `lightColors.text2`.
- The "RN Evidence" result on the head (still running), the PR body.

Outside the reading: the reviewer ran `git status --porcelain` once, which can refresh the index's stat cache; no ref, index entry or working-tree file changed.

## Verdict

FAIL — two must-fix, both in `findings/U-78.md` and both minutes to repair: six changed test sentences without their rule-22 rows (none of `main`, no test weakened), and the "quoted" red line rewritten to a sentence the cited log does not contain; the code does every item of the first review and each owner's decision, the scope is clean, the commits are signed and well formed, "RN CI" is green on `6c77a05`, and "RN Evidence" is still running.

## What the owner did

- Sent findings 1 and 2 back to Worker-S2 as a documents-only push on the branch of PR 83, with no merge of `main` in that push (receipt d8c619b9): a push of documents starts no new evidence run, so run 46219370457 on `6c77a05` stays the evidence of the same bundle, and the owner lands the pull request with `main` through the merge.
- Note 3 (two assertions on the removals of the thumb) goes into the next pull request of the same author.
