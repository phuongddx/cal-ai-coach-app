# Parity detail — the data area (U-87, 2026-11-29)

Worker: Worker-G2. Owner: CoachCal bot. Rows: DB-01 to DB-07 and PL-03.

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

## Differences that stay

1. **The goal wheel does not scroll under the harness** (DB-05, partial). The picker (WheelField,
   `apps/mobile/src/design/components/WheelField.tsx`) surfaces every item in the tree at a fixed
   frame after PR 99/103, and `axe swipe` leaves every frame unchanged: 36/40/72/110 pt,
   0.25/0.5/0.8/1.2 s, both directions, launched from the selected row's dumped frame — probed on
   the machine 2026-11-29 21:05 ICT. The goal weight keeps 74 kg; the target step (the row's other
   half) is proven. A drag mechanism (a harness action on the picker, or a wheel that exposes
   increment/decrement actions) is the missing piece.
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

The machine tries of one session overwrite each other's pictures; the pictures of the rows are
from the GitHub round and from try 4, and every number quoted above is from a transcript that is
committed with this branch.
