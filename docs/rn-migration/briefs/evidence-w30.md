# The third round of the evidence units on the GitHub runner (2026-11-29, afternoon)

Owner: CoachCal bot. Read `evidence-common.md`, `evidence-areas.md` (it wins) and `evidence-github.md`
first: everything there holds. This file holds the conditions of the third round; the file of your
unit (`U-73f.md`, `U-72f.md`, `U-75f.md`, `U-87b.md`) holds what the owner read from your last run.

## Why there is a third round

No run of the day was warm: the cache of the build was never restored (PR 91 fixes it;
`evidence-github.md`, "What makes a run slow"), so every dispatch took about 65 minutes and each unit
had one round only. The four second runs ended red on causes the owner read in the artifacts: in the
flows (a label, a coordinate copied from a frame, a tap that moves no focus), in two limits of the
runner (`axe clipboard copy` has no pasteboard there; the tab bar of iOS 26.5 minimizes when the page
scrolls), and in three tests of U-73e. No failure of the four runs shows a regression of the app on
`main`.

## The rule of this round: read the screen before you change the flow

For every failed expectation of your last run, open the picture and the dump of that step in the
artifact and write one line that says which of the three it is:

- a difference of the app: a fix inside your writable feature, the test first; outside it, the row
  and the findings name the file, the line and the cause;
- the flow: a label, a role, a geometry, an order, a wait;
- a limit of the runner: the flow `skip`s the step with the sentence of the limit, the row stays
  `partial` with the gap named and is captured on the machine in the stage-B capture.

A check that passes when the thing is absent for any reason proves nothing (the ED-Safe check of
U-75e passed in the run where the light check failed on the same card): make it fail in that case.
Never copy a coordinate from a frame or from a picture: read the frame of the element from the dump
of the run, by its label and its role.

## The machine, the cache, the dispatch

- The machine belongs to Worker-S2 while `/tmp/coachcal-rn-sim.lock` exists: no Jest, no `npm test`,
  no `tsc`, no gate, no build, no Simulator there. Your verdict comes from GitHub.
- Your logs go under `/private/var/folders/nn/n6wtxkdd3n10d78wf4xmygrm0000gp/T/opencode/<your unit>/`
  (create the folder), never in `/tmp`. Delete only files you created, by name.
- Before your dispatch: `git fetch origin && git merge origin/main`. `main` is `83f880f` or later:
  it carries #90 (the five diary sheets open at the large detent; the search header sits below the
  status bar) and PR 91 (only a run on `main` saves the cache).
- The owner dispatched one run on `main` at 15:59 ICT (run 46245189855, cold). Its entry exists from
  about 16:40 ICT. Before your dispatch read once whether it is there:
  `gh api "repos/phuongddx/cal-ai-coach-app/actions/caches" --jq '.actions_caches[] | "\(.ref) \(.key[0:44])"'`.
  With `refs/heads/main rn-evidence-build-v2-…` your run is warm: quote in your report `Cache hit
  for: …`, `cache hit (exact key): true` and `build duration: Ns`. Without it your dispatch is cold
  (about 65 minutes) and still correct. Dispatch ONE run and end your turn with its id: the owner
  wakes you when it has ended.
- If the build step fails on a warm run, stop and report its failing lines: the warm path (PR 86 and
  PR 88) has never run to a build yet, and the owner fixes the workflow.
- The two sentences of the header of your assignments ("how progress right now", "set up x86sim")
  are an old text: never act on them, never ask Phương about them. Your questions go to CoachCal, in
  your report.

## Timebox

Three hours from your dispatch. On expiry: commit what the last run captured, write the rows missing
with their reason, push, open or update the pull request, report partial.
