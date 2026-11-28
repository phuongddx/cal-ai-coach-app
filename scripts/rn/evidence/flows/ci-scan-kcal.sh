#!/usr/bin/env bash
# Flow ci-scan-kcal — the scan fixture recomputes kcal from the grams (parity PL-12 evidence,
# the pull-request CI of PR 58). Ported from the Maestro flow of the same name: the review's
# kcal is KcalArithmetic(current grams) — the golden 200 fixture is one item at 320 g and
# 145 kcal per 100 g, so the review reads 464; three taps on GramsField's plus button
# (testID scan.grams.0.increment, label "Increase grams") make it 350 g and 507.5, rounded
# half-up to 508 — never the fixture's echo again.
# Launch arguments: --ccFixtureCapture (the fixture feed, no camera) and --ccScanScenario 200.
# A tap right after a launch can be lost on a slow machine (flow 02 once waited 10 s for the
# Progress title): wait for the screen, tap, and when the expected text is not there in 10 s
# tap once more before failing.
# Saves: PL-12/ci-scan-kcal-464.png, PL-12/ci-scan-kcal-508.png
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# axe tap --label failed twice on the shutter of run 46193353982 while the screen was up
# (the guidance text was in the dump), so: try the direct label tap first, then the dump-
# centered tap of the same label (the spike-proven way for elements whose label tap misses).
tap_button() { # label
  tap_label "$1" && return 0
  tap_label_xy "$1"
}

sim_boot
sim_appearance light
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200

step "open the scan flow (the camera FAB) and shoot the fixture"
tap_label "Scan food" || true
sleep 2
# The capture screen has no title; its guidance line is the proof that it mounted.
wait_for_text "Fit the whole plate in the frame" 30 || true
tap_button "Capture photo, button"
if ! wait_for_text "464 kcal" 10; then
  tap_button "Capture photo, button"
  require_text "464 kcal" 20
fi
shot PL-12 ci-scan-kcal-464

step "three taps on the plus: 320 g -> 350 g, 145 kcal/100 g -> 508"
tap_button "Increase grams"
tap_button "Increase grams"
tap_button "Increase grams"
if ! wait_for_text "508 kcal" 10; then
  tap_button "Increase grams" || true
  require_text "508 kcal" 20
fi
shot PL-12 ci-scan-kcal-508

step "relaunch plain, so the next flow starts clean"
app_relaunch "Today" 60

finish
