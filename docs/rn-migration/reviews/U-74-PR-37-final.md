# Review of PR 37, unit U-74, the second and third corrections (head 11c2aeb)

The verdict of the independent re-read, as the reviewer wrote it. The reviewer did not write the
code and read only, in the worktree `rn-u-74` at `11c2aeb`; nothing was run. On GitHub the check
`RN CI` is green on `11c2aeb` in both jobs (run 46147449867).

## Findings

1. note | F | `apps/mobile/src/data/sync/diaryUndoSync.test.ts` (new in 21d0ddf); `docs/rn-migration/findings/U-74.md:656, 703-704` | This is the only file of the two corrections outside `apps/mobile/src/features/diary/**` and the findings file, and it sits under `apps/mobile/src/data/sync/**`, a path the brief names as untouched. No production file under that path changed. The findings say "nothing under `src/data/sync/**` was edited" (656) and "is not edited" (703-704), which reads as if nothing was added there. To do: move the file beside the screen's tests (it imports the engine, the store and `FakeServer` by relative path, so it moves unchanged), or keep the place and correct the two sentences.
2. note | D | `docs/rn-migration/findings/U-74.md:746`; `apps/mobile/src/features/diary/__tests__/DiaryWaterExercise.test.tsx:215-216, 260-263, 264-288` | The rule-22 table says the test "an undo whose op the sync takes between the tap and the write re-records the entry" was deleted. It is still in the file at the head (line 264). Its comment (260-263) and the one at 215-216 describe the first correction's cancel-and-fall-back seam, which no longer exists. To do: change the row to "kept, expectation unchanged" and rewrite the two comments.
3. note | D | `docs/rn-migration/findings/U-74.md:589-590, 594-595, 636, 687, 727, 840-841` | Note 8 of the re-read is closed at 579 and 561-573, not everywhere:
   - 589-590 still says the new file holds "the fake-timer and queued-window cases". The file uses no fake timers; the only fake timers in the diary tests are `DiaryDayView.test.tsx:297, 316`.
   - 727 says the policy grep line now includes `useEdSafeMode(`. The grep at 594 does not, and no line of the file does.
   - Two sections carry the number 15 (636 and 687); 838-839 notes it and leaves it.
   - 840-841 counts 23 un-awaited call sites "by `git grep`". The command named in the brief prints 21 lines at the head. Counting the `fireEvent.press(` forms and the calls whose `await` sits in the argument, there are 35 statements in 11 files (list under G).
4. note | A | `apps/mobile/src/features/diary/diarySnapshot.ts:156-163` (comment 140-144) | The stamp takes the tombstone's time only through the pending op. After the acknowledgement the maximum covers `now` and the entry's `updatedAt` from before the delete, so the entry survives only because `now` is not earlier than the delete. A device clock that steps back inside the five seconds makes the upsert lose (`apps/api/src/sync.ts:88-89`), and the acknowledgement's applied path writes the tombstone back (`apps/mobile/src/data/repos/syncMergeRepository.ts:170-172`). To do: read the mirror row's `updatedAt` and `deletedAt` inside the transaction and put them in the maximum. The comment's "beats anything the server may hold" (143-144) also overstates: a later write from another device still wins.
5. note | E | `apps/mobile/src/features/diary/screens/DiaryDayView.tsx:416-419` | The "Edited" chip is `updatedAt > createdAt`. Since 21d0ddf every undo stamps `updatedAt` with the undo time, so an entry brought back by the delete's undo shows "Edited" without an edit, and the edit's undo no longer clears the chip (the first review recorded the opposite). The comment "the only local update path is the edit sheet" is no longer true, and no test pins the chip after an undo through the real model. To do: decide whether the chip follows the stamp; if not, derive it another way, and correct the comment.
6. note | D | `apps/mobile/src/features/diary/screens/DiaryDayView.tsx:128-139`; `apps/mobile/src/design/components/Toast.tsx:93-102` | The second half of note 5 is open. The Undo button has no double-tap guard, and the ref does not make the tap harmless: after the first tap the next queued toast is the front at the same place, so a quick second tap undoes that one too. Only the double slice is closed.
7. note | D | `apps/mobile/src/features/diary/screens/DiaryDayView.tsx:84-94` | `mountedRef` starts at `true`, is set to `false` by the unmount cleanup and is never set back. This is harmless today: no `StrictMode` in `apps/mobile`, none in expo-router 58.0.33's `ExpoRoot.js`. Under StrictMode the first cleanup would leave it `false` and the deferred delete confirmation would never present. To do: set it to `true` in the effect body.
8. note | C, G | `apps/mobile/src/features/diary/__tests__/DiaryDayViewUndoQueue.test.tsx:283-284, 287-294` (also 205-206, 228, 234-235, 253, 260) | The two ingredients of the red gate are still in this pull request's own second test file: two un-awaited `fireEvent(… 'longPress')` one after the other, then `await act(async () => { …; await waitFor(…) })`. By reading React 19.3.0, the scope depth is left at 2 when line 294 ends and the renders from line 291 on are not flushed by `act`. The test stays green because its assertions from 298 are on mock calls and the file ends at 307. To do: await the nine calls and take both `waitFor` out of their `act`, the change f47a219 made in the other file. No sentence changes.
9. note | C | `apps/mobile/src/features/diary/__tests__/DiaryDayView.test.tsx:149-153` | The extra `act` added in 21d0ddf blames the sql.js-heavy suites for a late first commit. §16 of the findings shows the late commits came from the leaked act scope. The `act` is harmless and not needed. To do: correct the comment or drop the three lines.
10. note | A | `apps/mobile/src/features/diary/diarySnapshot.ts:168-191`; `apps/mobile/src/data/repos/diaryEntryRepository.ts:120-146`; `apps/mobile/src/features/diary/deps.ts:16` | The seam writes the mirror row, the detail row and the outbox op with three inline inserts, while `deps.db` is documented as "read-only uses". The repository exports `upsertDiaryEntry`, `upsertDiaryEntryDetail` and `insertPendingOp` for this; 180-191 repeats `insertPendingOp` field by field. The brief's scope kept the fix in the feature, so this is for the final report: call the three helpers (no behaviour change), or move the seam beside `recordUpserts` in a later unit.

## Verified

**A. The undo transaction**

- **One transaction.** `undoRecordWithOps` is at `apps/mobile/src/features/diary/diarySnapshot.ts:154-193`, inside one `inTransaction` (155; queue and BEGIN/COMMIT/ROLLBACK at `apps/mobile/src/data/repos/sqlDb.ts:44-73`). Every statement runs on `tx`:
  - the read of the record's ops, with no filter on kind or quarantine (156-159);
  - the delete with the same predicate (164-166);
  - the mirror upsert (167-172);
  - the detail upsert, covering every column of the table (173-179; `apps/mobile/src/data/db/schema.ts:114-137`);
  - one op of kind `upsert`, with `clientTimestamp: toIso(undoTime)` (180-191).
- **One stamp.** The op's stamp is the same `undoTime` as the row's `updatedAt` (167-168, through `entryToRow`, `diaryEntryRepository.ts:69-81`).
- **Strictly later.** Line 163 is `max(now, entry.updatedAt, every pending op's time) + 1`, so it is later than every op it replaces and than the entry's own `updatedAt`, including on a still clock.
- **The tombstone's time.** It is covered through the pending op. After the acknowledgement it is covered only by `now` (finding 4).
- **No zero-op path.** `git grep` of the three old names prints nothing over `apps/mobile` and over `apps packages scripts` (exit 1). The only writers of a mirror row that write no op are the sync merges (`syncMergeRepository.ts:98-118, 176-228`) and the seeder (`seedDataManager.ts:149`).
- **Both undos.** `diaryDayModel.ts:172-186` (delete) and 187-198 (edit) call the seam and nothing else.
- **Server rule.** `apps/api/src/sync.ts:86-91`: an upsert wins only when `meal.updatedAt > stored.updatedAt`; a tombstone is stored with `updatedAt = clientTimestamp` (104-117). `fakeServer.ts:68, 76-77` has the same rule. The wire meal's `updatedAt` is the mirror row's and the op's time is the outbox row's (`store.sqlite.ts:85, 413-433, 436-468`).
- **Client rules.**
  - An acknowledgement for an op no longer in the outbox returns `unknown` and writes nothing (`syncMergeRepository.ts:151-153`).
  - A pulled row is refused while the record has any pending op (184-191).

The three states, on a still clock, delete at D and undo at D:

| State | What the undo meets | What the engine then does | Entry |
|---|---|---|---|
| Op not yet read | the tombstone; it is deleted, one upsert at D+1 is written | reads one op (`engine.ts:230`), the meal comes from the restored row, `D+1 > D`, the ack stamps it (`syncMergeRepository.ts:165-167`) | stays |
| Read, push in flight | the push carries the tombstone read earlier; the undo deletes that op and writes the upsert at D+1 | the ack finds no op and writes nothing; the pull of the same run skips the record (`store.sqlite.ts:299-313`); the next run pushes the upsert and it wins | stays |
| Acknowledged | no op; the stamp is D+1; the server holds the tombstone at D | the upsert wins, the ack stamps it, a later pull of the same version is not applied (193-201, 258-267) | stays |

- The edit's undo takes the same three paths, and its detail row is not rewritten: the ack returns `unknown`, and `store.sqlite.ts:283-289` writes a detail only for `applied`.
- The delete's "not yet read" state is pinned at the store level only (`DiaryWaterExercise.test.tsx:217-238, 264-288`). Through the engine that state is tested for the edit only (T4). This is as the owner's list of four tests specifies.

**B. T1 to T4** (`apps/mobile/src/data/sync/diaryUndoSync.test.ts`)

- **Real engine and server.** The harness builds the real store over the sql.js fixture (52), the real `createSyncEngine` (53-59) and a transport that wraps `FakeServer` (39, 44-50). The model is the real `createDiaryDayModel` over real repositories (61-74). Only the first row is seeded by hand (100-132).
- **Still clock.** It is fixed at `FIXED_NOW_MS` (`data/repos/testing/fixtures.ts:8, 22, 29`), so `undoMs` is the clock plus one (140, 172, 203, 228).
- **T2 holds and releases the push.** `holdNextPush` (86-90) sets a promise the transport awaits before `server.push` (46); T2 uses it at 177-182. The assertion `pending_ops` is 1 after the held run (187) can only hold if the pushed op was the tombstone. Had the undo come first, the engine would have pushed the undo's op and acked it away.
- **Server and local state.**
  - T1 asserts both after the run (151-156) and again after a further run (159-164).
  - T2 asserts the local state (185-189), then server and local after the next run (192-196).
  - T3 (213-221) and T4 (236-245) assert both after the one run.
  - Each run ends with a pull (`engine.ts:313-345`), so the row the server holds after the undo is pulled and not applied. A second run is asserted in T1 only.
- **Red on cfa35a5, read from `git show cfa35a5:…`.** The old `undoDelete` cancelled a pending tombstone or re-recorded `item.entry` as it was, and the old `writeEntry` re-recorded verbatim (`diaryDayModel.ts:172-190` there).
  - T1: the re-record carries the old `updatedAt`, loses to the tombstone, and line 152 sees `deleted` true.
  - T2: the op is cancelled with zero ops, the pull applies the tombstone, and line 186 sees a `deletedAt`.
  - T3: the verbatim re-record loses, and line 215 sees the clock, not the clock plus one.
  - T4: both ops travel, the second loses, the loser path strips the detail, and line 241 sees `grams` null.
- **The findings' quotes match this.**
  - Red (U-74.md:830-836): the received values are the fixture clock (1768300000000 is 2026-01-13T10:26:40.000Z) and that plus one; `4 failed, 4 total` is the file's four tests.
  - Green (817-819, 836): the quote is the full-run summary line (`3 skipped, 1292 passed, 1295 total`) plus "they pass". No line shows the four by name. "88 passed (11 suites)" for the diary folder matches 88 `it(` in the 11 test files under `features/diary`.

**C. The red gate and its fix** (`f47a219`)

- **Lines changed in `DiaryDayView.test.tsx`.**
  - Six `fireEvent(…)` became `await fireEvent(…)` (now 248, 275, 287, 304, 329, 342).
  - The five-second test (296-323) lost the `waitFor` inside `act` and the switch to real timers. It now has `await act(async () => { callback(0); })`, an assertion, `await act(async () => { jest.advanceTimersByTime(5000); })`, an assertion.
- **Sentences and identifiers.** The `it(`, `describe(` and testID lines are identical between cfa35a5 and the head in `DiaryDayView.test.tsx`, `DiaryDayViewUndoQueue.test.tsx` and `DiaryWaterExercise.test.tsx`. Every `diary.*` string in the feature is the same. There is no `.skip`, `.todo`, `.only`, `xit` or `xdescribe`.
- **Assertions.** None was removed or weakened. The test keeps its four: toast on screen, its title, toast gone after five seconds, `undoDelete` not called. The two screen assertions are now synchronous after an `act`, which is stricter than the `waitFor` and `setTimeout(0)` forms.
- **Long presses.** Six in the file, all awaited.
- **`DiaryDayView.tsx`.** `git diff 21d0ddf 11c2aeb` on it is two deletions, the `console.log('PROBE …')` lines. No `console.log` or `PROBE` is left under `features/diary`.
- **The stated cause is consistent with the library** (RNTL 14.1.0, React 19.3.0).
  - `fireEvent` is `async` (`node_modules/@testing-library/react-native/dist/events/fire-event.js:18-24`) and runs the handler inside `await act(...)` (73-77). The package docs say the same (`docs/api/fire-event.md:31, 44`).
  - An un-awaited call opens React's scope synchronously (`react/cjs/react.development.js:882-888`). The scope closes only when its thenable is consumed, a few microtasks later (915-942). RNTL's act-environment flag stays on until then (`dist/act.js:27-56`).
  - An `act` opened in that window overlaps it. `popActScope` restores the depth out of order (628-634): the fire's scope closes first and sets 0, the test's closes last and sets 1.
  - From then `0 === prevActScopeDepth` is never true (921, 959, 980). No act flushes its queue or resets `actQueue` to null (648, 970, 981). The dismissal stays queued, which is the first failure; every later `render` of the file lands nowhere, which is the other twelve.
  - A `waitFor` inside an `act` cannot see the enqueue, because it sits in that scope's queue. Under fake timers it runs out after 1000 ms (`dist/wait-for.js:44-79`).
  - This fits the file. It has 21 tests; the five-second test is the ninth (296); tests 9 to 21 are 13.
- **What the findings add.** The evidence table at U-74.md:779-789 is consistent with the above. I did not see its logs.

**D. Notes 4, 5 and 8**

- **Deferred action sheet.** The handle is kept (`DiaryDayView.tsx:83`), cleared on unmount together with the mounted flag (85-94), and the presentation is guarded (325-330).
- **`undoCurrent`.** It reads the queue through a ref (79-80, 128-139). The ref holds the last rendered queue; what stops the double slice is the conditional updater at 133. The toast's timer is cleared by the effect cleanup (106).
- **Findings §13.**
  - Fixed: 579 (the deferral test runs on real timers) and 561-573 (the restore claim is struck, the undo promise is qualified).
  - Not fixed: 589-590 and 594-595 (finding 3).
- **Rule 22.** The tables at 677-683 and 732-747 match the files, with the one wrong row at 746 (finding 2). §16 claims no sentence changed, and that holds.

**E. What the first reviews asked**

- **No kilocalorie in the confirmation.** `confirmDelete` (`DiaryDayView.tsx:146-165`) has the title `Delete ${item.title}?`, the message `This will remove it from <meal>. You can undo for 5 seconds.`, the options `['Delete item', 'Cancel']`, and no accessibility label and no `kcal` read.
  - The row path is line 233 (long press at 427).
  - The edit-sheet path is `DiaryEditSheet.tsx:205-213` (label `Delete, <title>`) into `DiaryDayView.tsx:319-331`. Both reach the same function.
  - The tests are `DiaryDayView.test.tsx:243-268, 325-349`.
  - The only mode reads in the feature are the three old `useEdSafeMode(` sites (`CustomFoodSheet.tsx:43`, `FoodSearchView.tsx:305`, `WaterCard.tsx:46`); `edSafeMode(`, `edSafeHidden(` and `useEdSafeHidden(` have none.
- **The toast queue.**
  - The front is index 0 (75-76) and a new toast appends (118-120).
  - The timer of 5000 ms (46) starts per front and its cleanup clears it (99-107).
  - Undo undoes the front (128-139).
  - The tests are `DiaryDayViewUndoQueue.test.tsx:200-307` and `DiaryDayView.test.tsx:296-323`.

**F. Scope and rules**

- **Files of the two corrections** (`git diff --name-only ced1d02 11c2aeb`): eight, namely the new test file (finding 1), six files under `features/diary`, and `findings/U-74.md`. `parity-detail/diary.md` was not touched by them.
- **Nothing else.** Against main, the only file under `design/**`, `data/**`, `apps/api/**` or `packages/**` is that test file. Nothing under `design/**`, `apps/api/**` or `packages/**` changed.
- **Evidence.** `git diff --stat origin/main 11c2aeb -- docs/rn-migration/evidence` prints nothing.
- **Merge.** `ced1d02` is a clean merge: its combined diff is empty and main had touched none of the pull request's files.
- **Older delta.** `apps/mobile/src/app/diary.tsx` and `parity-detail/diary.md` are in the pull request's delta against main from commits before cfa35a5.
- **Commits.** The five own commits (ced1d02, 21d0ddf, f47a219, 40e2d75, 11c2aeb) are signed, with author and committer PhuongDoan and empty bodies. Over the whole `cfa35a5..11c2aeb` (54 commits, main's included) there is no `Co-authored-by` and no AI wording in subjects, bodies or trailers.

**G. Un-awaited `fireEvent` at the head**

The brief's command prints 21 lines. Fourteen more statements are not awaited although the line has an `await` in its argument or uses `fireEvent.press(`.

| File | Lines | By reading, today |
|---|---|---|
| `design/components/GramsRuler.test.tsx` | 124, 125, 129 | inside an awaited `act`: no leak; the pair at 124-125 makes React print the overlapping-act error |
| `design/components/Stepper.test.tsx` | 96 | bare, a synchronous assertion after: no overlap |
| `design/components/WheelField.test.tsx` | 58, 62, 80, 84 | inside an awaited `act`: no leak |
| `features/onboarding/PrivacyHealthScreen.test.tsx` | 108, 126 | inside an awaited `act`: no leak |
| `features/profile/SettingsDetailView.test.tsx` | 122, 128, 146, 160 | inside an awaited `act`: no leak |
| `features/profile/TargetEditSheet.test.tsx` | 128, 196 | inside an awaited `act`: no leak |
| `features/auth/SignInScreen.test.tsx` | 89, 178, 213 | followed by `waitFor` or `findBy` on real timers, which is not an `act`: no overlap |
| `features/diary/__tests__/FoodSearchView.test.tsx` | 218, 262, 270 | same: no overlap |
| `features/diary/__tests__/WaterCard.test.tsx` | 46 | bare: no overlap |
| `features/diary/__tests__/WaterLogSheet.test.tsx` | 22, 29, 36 | bare: no overlap |
| `features/diary/__tests__/DiaryDayViewUndoQueue.test.tsx` | 205, 206, 228, 234, 235, 253, 260, 283, 284 | this pull request's file; 283-284 with 287-294 is the red-gate pattern (finding 8) |

- **Why the others are safe.** Where the un-awaited call sits inside an awaited `act`, the inner scope closes first and the outer pop comes last, so the depth returns to 0 and the queue is flushed at the outer exit (`react.development.js:628-634, 957-970`).
- **Could they turn red in a full run?** Not as they stand. The leak is fixed state bookkeeping, not timing, and React's module state is fresh per test file. They turn red only if someone adds a second un-awaited fire, an explicit `act`, a `userEvent` call or a fake-timer `waitFor` in the same synchronous segment. A fake-timer `waitFor` polls inside `act` (`wait-for.js:66`).
- **One false positive.** `SignInScreen.test.tsx:536` returns the promise and its callers await it.

## Not checked

- The pull request body: I cannot read it.
- Nothing was run. The red on `cfa35a5` and on `21d0ddf`, and the green on the head, are read from the code and the library. The logs the findings cite (`rn-logs/s2-u74-*`) are not in the checkout, and I did not see CI run 46147449867.
- `environment.now` in `apps/mobile/src/data/environment.ts`, which the route passes at `app/diary.tsx:89`.
- RNTL's `user-event` and the scheduler's timer under Jest. My reading of the last test of `DiaryDayViewUndoQueue.test.tsx` assumes both.
- The deployed server. I read `apps/api/src/sync.ts` and `fakeServer.ts` in this checkout.

## Verdict

PASS+NOTES — The three must-fixes are closed: one transaction replaces the record's ops by a single upsert stamped later than everything it replaces, both undos go through it, and T1 to T4 run the real engine against the fake server with assertions that fail on `cfa35a5` for the reasons given. What remains is findings text that does not match the code, one test file outside the brief's paths, and the same un-awaited pattern left in the pull request's own second test file.

## What the owner did

- PR 37 merges on this verdict after one more step: `main` took PR 68 (the sync store keeps only the
  newest pending op of a record) after the head was checked, and the undo tests run through that
  store; the author merges `main`, runs the three files that meet PR 68 and pushes, and the check
  of GitHub on that head is the verdict of the merge.
- Notes 1 to 4 and 7 to 9 become a small pull request after the merge (the stamp takes the
  mirror row's own times inside the transaction; the un-awaited events of the queue test; the
  findings and the table row).
- Notes 5 and 6 are a decision and a follow-up: the "Edited" chip follows `updatedAt`, so an
  entry brought back by an undo shows it; the Undo button has no double-tap guard. Both go to the
  final report with the fix proposed (a stored `editedAt` on the detail row, a short guard on the
  button).
- Note 10 and the list under G go to the final report.
