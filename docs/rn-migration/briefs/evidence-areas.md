# The evidence of the four remaining screen areas on the GitHub runner

Owner: CoachCal bot. Four units, one area each:

| Unit | Area and rows | Worker |
|---|---|---|
| U-73e | onboarding, OB-01 to OB-10 (10 rows) | Worker-S1 |
| U-75e | progress and coach, PG-01 to PG-04 and CH-01 (5 rows) | Worker-G1 |
| U-77e | profile, settings, billing and export, PR-01 to PR-03 and PL-14 | Worker-G2 |
| U-72e | scan, SC-01 to SC-07 (7 rows) | the worker the owner names when one of the other three has reported |

Read first `briefs/evidence-common.md` (the rule of the unit, how the evidence is written, the scope,
the acceptance), then `briefs/evidence-github.md` (the delta on the GitHub runner), then your table in
`briefs/evidence-rows.md`. Where this file differs from them, this file wins.

## What a unit holds

- A worktree and a branch the owner created from `origin/main` (7a1db9d or later), with
  `node_modules`. Nothing runs on the machine: no Simulator, no Metro, no API, no native build, and
  never `/tmp/coachcal-rn-sim.lock`.
- The writable feature of the unit (the common brief allows a fix inside it, test first):
  - U-73e: `apps/mobile/src/features/onboarding/**`
  - U-75e: `apps/mobile/src/features/progress/**` and `apps/mobile/src/features/coach/**`
  - U-77e: `apps/mobile/src/features/profile/**` and `apps/mobile/src/features/billing/**`
  - U-72e: `apps/mobile/src/features/scan/**`
  plus the files the common brief lists (the flow, the rows page, the screenshots of the rows, the
  findings, the parity detail of the area, the transcript of your flow).

## What changed on 2026-11-29

1. **The verdict.** Rule 10 on `main` still names `RN iOS`; that workflow is gone (PR 58). Your
   verdict is: `RN CI` green in both jobs on the pushed head and, when your pull request changes a
   file the bundle or the native build reads, the `pull_request` run of `RN Evidence` green on the
   same head. That run starts by itself at every push that touches the app (about an hour: do not
   wait for it; read it once before you report:
   `gh run list --workflow "RN Evidence" --branch <your branch> --limit 3`). A pull request of flows,
   screenshots and documents only has no evidence run: `RN CI` is its verdict. In both cases quote
   the last line of the transcript of your flow from the artifact of your last dispatch.
2. **The timings.** Until the owner writes the line "PR 86 is on `main` and the new cache entry
   exists" into your thread, a dispatch on your branch takes about 55 minutes and a cold one 65.
   After that line about 20 minutes (expected, not measured). Before every dispatch:
   `git fetch origin && git merge origin/main` (a dispatch uses the workflow of the dispatched ref).
   About five macOS jobs run at once for the repository and the other units take some: a dispatch can
   wait in the queue a few minutes.
3. **A difference and its fix.** A difference you can fix inside your writable feature is fixed in
   this unit: the test first (rule 22), a commit `fix(rn): …`, then a capture again on the fixed code,
   and the row is written from the new picture. A difference that needs a design component, a file
   under `apps/mobile/src/app/**`, a native module or a decision stays: its row and the findings
   ("Differences that stay") give the file, the line and the cause, so the owner can write the
   correction at once.
4. **The rows of `parity.tsv` of your area are yours** (the decision of 2026-11-29 at 10:50, Phương
   through Bo's: one worker, one thread, one branch and one pull request per area, and the pull request
   carries the flow and the rows of the area). Set them with the owner's tool, copied outside the repo:
   `node /tmp/<unit>/parity-set.mjs docs/rn-migration/parity.tsv '<json>'` (the source is
   `/Users/ddphuong/Projects/next-labs/cal-ai-coach-app/.worktrees/rn-expo/scripts/rn/owner/parity-set.mjs`;
   never commit the copy), then `npm run parity:write` and `npm run parity:check` (0 problem(s)).
   A row turns `done` only when its evidence is listed and nothing of its behaviour is missing;
   otherwise it stays `partial` with the gap in Notes. Touch only the rows of your unit: another unit
   edits the rows of its own area at the same time, so merge `origin/main` before your pull request
   and before every dispatch.
5. **The machine.** No Jest, no `npm test`, no `tsc` and no build on the machine while
   `/tmp/coachcal-rn-sim.lock` exists: another unit captures on the Simulator, and a Jest load there
   starves its first bundle (it broke a capture on 2026-11-29). Your verdict comes from GitHub.
   Never run or `source` your flow on the machine, not even to try a helper: a flow file runs at its top
   level (on 2026-11-29 `source ember-u-73e.sh` switched two settings of the device another unit was
   capturing on and relaunched the app there). Try a helper on a copy outside the repo with a dump you
   already have; the flow itself runs only in a dispatch on GitHub.
6. **The header of your assignments.** The two sentences it carries ("how progress right now" and
   "set up x86sim") are an old text of Phương that every assignment to every worker carries. The owner
   answers them to him. Never act on them, and never ask him about them: a card of a worker that asks
   him stops that worker's unit until he answers.


## U-73e Onboarding (Worker-S1)

- Branch `rn/u-73e-onboarding-evidence`, worktree `.worktrees/rn-u-73e`, flow
  `scripts/rn/evidence/flows/ember-u-73e.sh`, rows page `docs/rn-migration/evidence/ember/U-73e.md`,
  the pictures under `docs/rn-migration/evidence/OB-01/` (one folder for the ten rows; a name that
  carries the row: `OB-02-step1-light.png`), findings `docs/rn-migration/findings/U-73e.md`, the
  parity detail of onboarding under `docs/rn-migration/parity-detail/`.
- The table: `evidence-rows.md`, "U-73e". The frames 20 to 28 (light) and 47 to 55 (dark).
- The state: a wiped store. The workflow seeds the persona before your flow; your flow starts with
  `--ccFreshStart` in `app_open`, whatever the workflow did, taps "Get started" and walks the nine
  steps. Dark by `xcrun simctl ui "$UDID" appearance dark` before a second walk (the store is wiped
  again). ED-Safe by the toggle of step 7 in a third walk (the rows "the plan reveal with ED-Safe on"
  and "step 7 with the toggle on" come from it), or by `--ccEDSafe` at the launch.
- The proof of the clamp (250 becomes 220, 9 becomes 120): `axe type` drops characters into a
  controlled input, so paste (`axe clipboard copy --stdin` and the Paste callout), as findings U-74
  section 12 and U-77ce say.
- Step 8 has no timer: it waits for "See your plan"; capture it before the tap.
- High Contrast: `xcrun simctl ui "$UDID" increase_contrast enabled`, the capture, then `disabled`;
  the row says what the picture shows (the High Contrast tokens apply; the layout is the same).
- At the end of the flow the app is past onboarding with the persona of the walk. Nothing else runs
  in your dispatch.

## U-75e Progress and Coach (Worker-G1)

- Branch `rn/u-75e-progress-coach-evidence`, worktree `.worktrees/rn-u-75e`, flow
  `ember-u-75e.sh`, page `U-75e.md`, the pictures under `PG-01/` to `PG-04/` and `CH-01/`, findings
  `U-75e.md`, `parity-detail/progress-coach.md`.
- The state: the seeded Today of the workflow (do not wipe it): the Progress tab, the ranges (Week,
  Month, 3M, Year: only the weight trend changes), the weight log sheet, the Coach tab and "See the
  days". ED-Safe by a launch with `--ccEDSafe` (the data stays).

## U-77e Profile, Settings, Billing and export (Worker-G2)

- Branch `rn/u-77e-profile-billing-evidence`, worktree `.worktrees/rn-u-77e`, flow
  `ember-u-77e.sh`, page `U-77e.md`, the pictures under `PR-01/`, `PR-02/`, `PR-03/` and `PL-14/`,
  findings `U-77e.md`, `parity-detail/profile-settings.md`.
- The state: the seeded Today. The way into the quota sheet and the cancel flow is in the findings of
  U-72, U-77b and U-77c. The paywall has no product today: the shell with no price, its failed state
  and its loading state as the table says. Do not tap the primary button of the cancel flow.

## U-72e Scan (the worker the owner names)

- Branch `rn/u-72e-scan-evidence`, worktree `.worktrees/rn-u-72e`, flow `ember-u-72e.sh`, page
  `U-72e.md`, the pictures under `SC-01/` to `SC-07/`, findings `U-72e.md`,
  `parity-detail/scan.md`.
- Start from `scripts/rn/evidence/flows/ci-scan-kcal.sh` on `main`: the fixture capture, the shutter
  and the plus tapped by label and by geometry (axe exposes no identifier on the capture screen),
  464 kcal that becomes 508 kcal after three taps.

## The report

The format of `standing-orders.md`, plus the pull request URL, the ids of your dispatches, one line
per row of your table (captured with the differences that stay, or missing with its reason), and the
list of the differences you fixed (file, test).

## Timebox

Four hours from the first dispatch. On expiry: commit what the last run captured, write the rows
missing with their reason, push, open or update the pull request, report partial.
