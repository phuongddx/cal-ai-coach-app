# An evidence unit on the GitHub runner (the delta with the common brief)

Owner: CoachCal bot. Read `briefs/evidence-common.md` first (the rule of the unit, how the evidence
is written, the scope, the acceptance), then your rows in `briefs/evidence-rows.md`, then this
file. Where this file differs from the common brief, this file wins.

The workflow is `.github/workflows/rn-evidence.yml` on `main` (unit U-82b); what it does beyond
`run-all.sh` is in `docs/rn-migration/findings/U-82b.md` on `main`.

## Nothing runs on the machine

You hold no Simulator, no Metro, no native build and no API slot on the machine of Phương. Every
capture runs on a GitHub-hosted macOS runner: the build of the app, the Simulator, Metro, `axe`
and your flow. You never take `/tmp/coachcal-rn-sim.lock`.

## The loop of a capture

1. Write or change your flow `scripts/rn/evidence/flows/ember-u-<unit>.sh` (the helpers are in
   `scripts/rn/evidence/lib.sh`; `docs/rn-migration/findings/U-74.md` section "Stage B" and
   `findings/U-77ce.md` hold what the diary and the sign-in units learned about `axe`), commit
   and push your branch.
2. Dispatch one run on your branch, with your flow only:

   ```sh
   gh workflow run rn-evidence.yml --repo phuongddx/cal-ai-coach-app --ref <your branch> -f flows="ember-u-<unit>"
   ```

   The workflow seeds the demo persona itself before `run-all.sh`, so your flow does not run
   flow 01 and does not install the app. A warm run (the build restored from the cache) takes
   about fifteen minutes from the dispatch to the artifact: two minutes of setup, one to boot
   the device, one to install, two for `axe`, one for Metro, one to three for the first bundle,
   the seed, then your flow.
3. Read the run once it has ended (`gh run view <id> --repo phuongddx/cal-ai-coach-app`: the
   conclusion; `--log-failed` for the failed step; `gh run list --workflow "RN Evidence"
   --branch <your branch>` gives the id). Never wait inside a command for it.
4. Download the artifact:

   ```sh
   gh run download <id> --repo phuongddx/cal-ai-coach-app -n rn-evidence-<id> -D <a folder outside the repo>
   ```

   It holds `steps.txt` (the status and the outcome of every step), `axe-version.txt`,
   `evidence/` (every file the run created or changed under `docs/rn-migration/evidence`: your
   screenshots under `evidence/<ROW>/` and the transcripts when the flows ran) and `rn-logs/`
   (the Metro logs).
5. Read the transcript of your flow and open every screenshot. Copy the screenshots of your rows
   into your worktree under `docs/rn-migration/evidence/<ROW>/`, write the rows with
   `scripts/rn/evidence/side-by-side.mjs` as the common brief says, commit the flow, the
   screenshots, the rows page and the transcript of your flow. Go back to step 1 until the flow
   ends `0 failed` and every row matches its picture.

Only your flow runs, so no screenshot outside your rows changes and rule 23 has nothing to
restore. Do not commit the transcripts of other flows.

## What makes a run slow

The build is cached under a key that hashes `package-lock.json`, `apps/mobile/package.json`,
`apps/mobile/app.config.ts`, `apps/mobile/modules/**`, `apps/mobile/plugins/**`,
`apps/mobile/assets/**` and `apps/mobile/src/widgets/**`. Your unit changes none of them: a run
stays warm. A run is cold (about 65 minutes; the build took 29 to 34 minutes in every run of
2026-11-29) only after `main` changed one of those files and no run on `main` has rebuilt since:
tell the owner, who dispatches one run on `main`.

Only a run on `main` saves the entry (PR 91). The entry is 3 598 MB and a repository keeps 10 GB
of caches, so two entries fit: on 2026-11-29 the cold runs of main, PR 89, PR 90 and U-72e each
saved the same key from their own ref between 06:56 and 08:03 UTC, GitHub evicted the oldest, the
entry of `main` was gone after seventeen minutes, and no run of the day was warm. A dispatch on
your branch restores the entry of `main`. Before you dispatch, read once whether it exists:

```sh
gh api "repos/phuongddx/cal-ai-coach-app/actions/caches" --jq '.actions_caches[] | "\(.ref) \(.key[0:44])"'
```

A line `refs/heads/main rn-evidence-build-v2-…` means your run is warm; quote in your report the
lines `Cache hit for: rn-evidence-build-v2-…` (the restore step), `cache hit (exact key): true`
and `build duration: Ns` (the build step). Without the entry your dispatch is cold and still
correct, only slower. A branch that changed a hashed file is cold on every dispatch (its key
differs from the entry of `main`) and saves nothing: such a branch is merged first, then the owner
dispatches once on `main`.

The runner has three cores: Metro's first bundle takes minutes. The workflow asks for it before
the first launch; inside your flow, wait for what the screen shows (a text, an identifier), never
for a fixed number of seconds alone.

## The device

`iPhone 17 Pro` on the newest runtime of the image (iOS 26.5; the machine runs 26.4). The points
and the pixels of the frames are the same. High Contrast is the Simulator's own setting, inside
your flow: `xcrun simctl ui "$UDID" increase_contrast enabled`, the capture, then `disabled`; the
row says what the picture shows (the High Contrast tokens apply; the layout is identical), never
"no visible change".

## What stays on the machine

The rows page, the findings of your unit, the pull request and its review: all in your worktree.
Your verdict is the check `RN CI` of GitHub on the pushed head, both jobs, plus the last line of
the transcript of your flow in the artifact (`flow done — 0 failed`).

## Timebox

Three hours from the first dispatch. On expiry: commit what the last green run captured, write
the rows that are missing with their reason, push, open or update the pull request, report
partial.

## Two facts of the runner and of the machine (learned on 2026-11-29)

- A dispatch uses the workflow file of the dispatched ref. Merge `origin/main` into your branch before the first
  dispatch: a branch that forked before a fix of the workflow fails the way the old workflow did (the warm-up of
  `rn/u-74e-diary-evidence` answered 404 in run 46192944224).
- Nothing of this unit runs on the machine of Phương; if you ever start a long command there, a job detached from
  its shell call dies with the call: use `nohup … > log 2>&1 &` and read the log, or the foreground with a long
  timeout.
