# Parity detail — the data area (U-87, 2026-11-29; U-92 update, 2026-11-30; U-99 update, 2026-12-01)

Worker: Worker-G2. Owner: CoachCal bot. Rows: DB-01 to DB-07 and PL-03 (U-87); DB-02 and DB-03
against the live API (U-92).

## What the unit proved on the device

The repositories run on the native store (`expo-sqlite`) on the device, seen in the app: every
write of the flow survived an app relaunch and read back the same value.

- **DB-01 (manual log)**: the manual sheet opens at the food's serving with the kcal recomputing
  live through the stepper (260 -> 273 -> 286 -> 299 kcal on the machine, three +10 g taps, every
  tap verified against the sheet's own figure); the save stores the displayed figure (299), the
  day sheet moves 543 -> 842 and the figure and the row survive the relaunch. The GitHub round
  (run 46256353754) shows the same persistence at its own seed figure (264 kcal, day 807 across
  the relaunch).
- **DB-04 (food search)**: the seed catalog lists through the search (three rows for "rice" on the
  machine, 19 before the filter on the GitHub round).
- **DB-05 (goal and target)**: the daily target steps 2,150 -> 2,200 and the ring reads 2,200
  after the relaunch; Profile reads Goal weight, 74 kg after U-77f and the Edit goal sheet opens.
- **DB-06 (water and exercise)**: water +500 ml persists across the relaunch (1.25 -> 1.75 of 2 L);
  an exercise entry typed 6000 kcal saves clamped at the 5,000 kcal model boundary and the section
  reads −5,300 kcal across the relaunch.
- **DB-07 (engagement)**: Today reads "12 day streak, 1 freeze left"; Progress reads the seeded
  badges from the tree.
- **PL-03 (bootstrap and migrations)**: the seeded persona stands past onboarding with its target
  — the store bootstrapped and migrated at first start; the Debug console prints no schema label
  (named in the row).
- **DB-02 (sync card)**: after the writes the Debug console reads online · last run unauthorized ·
  outbox 0 · cursor 0 · quarantined 0 · meals 7.

## U-92 — DB-02 and DB-03 against the live API (2026-11-30)

The flow `scripts/rn/evidence/flows/ember-u-92.sh` on the iPhone 17 Pro Simulator, the app
signed in with a real e-mail-code session, `scripts/rn/start-api.sh` up (PostgreSQL 17 on 5433,
API on 8787). Ends `flow done — 1 failed` (the known first-tap flake of the manual sheet,
recovered in-line). Findings: `findings/U-92.md`.

- **DB-02 (the outbox against the live API)**: an in-app manual-log write put one op in the
  outbox; the 500 ms debounce drained it (`online · last run synced · outbox 0`, cursor
  advanced) and the row is on the server under the signed-in user. The dead letter is exercised
  with five real attempts: the API process stopped, five console `sync` actions counted one
  attempt each (the backoff 1/2/4/8/16 s between them) and the op quarantined — the card reads
  `quarantined 1`, the store holds one `quarantined=1` row for the record. The batch of fifty
  stays with RN CI's integration job (not driven on the device).
- **DB-03 (the merge on the device)**: both halves are driven by the unit's own SQL writes
  (psql as `coachcal_owner`: the envelope rebuilt with a new name/kcal/`updatedAt`, the
  `server_version` bumped from `diary_entry_version_seq`). Last writer wins: a bumped C was
  pulled and applied — the store reads `C renamed on the server (SQL) | 777`. The
  pending-intent skip: A's op, quarantined by the five failed pushes, stays a pending_ops row,
  so the pull delivered A's newer server row and did NOT apply it — the local row keeps the
  local edit (`A won on the server (SQL) | 450`). One dead letter also blocks a losing push's
  acknowledgement on the same record (the store's documented "when no newer op is pending");
  BE-07 therefore runs on a clean record in the flow.
- App defect named (open for its own unit): the `--ccForceOffline` launch flag races the
  app-start trigger — `applyForcedOffline` (rootRuntime.ts lines 22-25) resolves the runtime
  asynchronously and the first dispatch pushes a pending op before the flag lands. The flag
  itself persists across the relaunch; writes made while flagged in the same session stay
  pending.

## U-99 — the goal wheel under a real drag (2026-12-01)

The flow `scripts/rn/evidence/flows/ember-u-99.sh` on the machine (iPhone 17 Pro, iOS 26.4,
05:05 ICT). Ends `flow done — 0 failed`. Findings: `findings/U-99.md`.

- **DB-05 (the goal-weight half)**: the Edit goal sheet opened on the seeded 74 kg; one real
  `axe drag` (selected row centre (200, 276) → (200, 240) — one 36 pt snap interval, 0.6 s,
  60 touch moves) scrolled the wheel: the value line read 75 kg after the drag, the visible
  band moved 73/74/75 → 74/75/76 (both from this run's dump), `Save goal` stored 75 kg and
  the Profile row read "Goal weight, 75 kg" before and after a plain relaunch. The
  2026-11-29 limit below was the command, not the wheel: `axe swipe` leaves every frame
  unchanged, `axe drag` moves it. Row → done.

## U-102 — the Edit goal sheet presented as the other sheets are (2026-12-01)

The route now presents the sheet in a Modal (the WeightTrendView way) instead of the in-tree
absolute overlay that laid it out from y=0 — the title under the status bar and the native tab
bar over the sheet's foot in both DB-05 pictures (U-87's and U-99's); the fix's own picture is
`DB-05/u102-edit-goal-sheet.png`, findings in `findings/U-102.md`.

## Differences that stay

1. **The goal wheel scrolls under `axe drag`** — the "does not scroll under the harness"
   limit of 2026-11-29 is lifted in U-99. What stays of it is the recipe: `axe swipe`
   (36/40/72/110 pt, 0.25/0.5/0.8/1.2 s, both directions) still leaves every picker frame
   unchanged — the drag-and-momentum cycle of the ScrollView never starts — so a wheel move
   goes through `axe drag` with the row centres read from the dump of the same run
   (WheelField, `apps/mobile/src/design/components/WheelField.tsx`).
2. **The DS Stepper's ± buttons carry no accessibility label** (design Stepper.tsx, testID only;
   the accessible container aggregates its children). The flow drives the plus by geometry read
   from the dump (138 pt from the container's left edge). A label like the review sheet's
   "Increase grams" would make the tap label-based.
3. **The exercise type field has no surface label** for axe (TextInput); the flow reaches it by
   the offset below a labeled element (a harness limit that stays).
4. **The Debug console prints no schema version label** (PL-03); the bootstrap/migration proof is
   the seeded persona standing on Today.

## Runs

| Run | Where | Head | Result |
|---|---|---|---|
| 46233325035 | GitHub | 0958996 | flow done — 34 failed (the stepper tap at x+w−22 and the StaticText save) |
| 46248422717 | GitHub | c3077e0 | the seed step never handed the app a tree (axe wedge class; app alive) |
| 46256353754 | GitHub | c3077e0 | flow done — 31 failed (expected figures hardcoded wrong; DB-05 blocked by the U-77f defect, fixed) |
| try 1–4 | machine, iPhone 17 Pro iOS 26.4 | 4973b95 → ea23721 | 17, 7, 13, 26 failed; try 2 holds the clean DB-01/05/06/07 transcript |
| ember-u-99 | machine, iPhone 17 Pro iOS 26.4 | 369223d + this unit's flow | flow done — 0 failed; the wheel moved 74 → 75 kg under axe drag and the value stored across the relaunch |
| ember-u-99 (U-102) | machine, iPhone 17 Pro iOS 26.4 | this branch (U-102's Modal presentation, uncommitted at run time) | flow done — 0 failed; the dump-driven taps followed the bottom-anchored sheet (value line y=625, rows 657/693/729) and the wheel again moved 74 → 75 kg, stored across the relaunch |

The machine tries of one session overwrite each other's pictures; the pictures of the rows are
from the GitHub round and from try 4, and every number quoted above is from a transcript that is
committed with this branch.
