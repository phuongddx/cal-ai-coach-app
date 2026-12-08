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
# (the guidance text was in the dump), so the taps below resolve their targets from the
# accessibility dump and tap exact coordinates (the spike-proven way for elements whose label
# tap misses).

# axe's tree on the capture screen holds the text nodes but NOT the buttons ("the capture
# controls are not in the tree", run 46204668375), so the taps fall back to fractions of the
# screen, measured from the fixture screenshots: the shutter rides the bottom controls row at
# the horizontal center (~92.5% height); the grams plus sits at ~86% width, ~40% height of the
# review. The bounds come from the dump itself (the largest right/bottom over framed elements).
screen_size() { # prints "W H" — the largest right/bottom over the labeled elements of the dump
  ui_dump >/dev/null || return 1
  # Keep the dump for the artifact: the tree of the capture screen is the open question.
  cp "$DUMP_FILE" "$EV_DIR/PL-12/ui-dump.json" 2>/dev/null || true
  ui_labels | awk -F'\t' '{r = $3 + $5; b = $4 + $6; if (r > mw) mw = r; if (b > mb) mb = b} END {if (mw > 0 && mb > 0) print mw, mb; else exit 1}'
}

# The shutter has no label in axe's tree, but its two neighbours do: the library circle on the
# left and the flip circle on the right of the same controls row. The shutter is the horizontal
# midpoint of the two, at their shared center height — and when even they are missing, the
# screen-fraction tap.
tap_shutter() {
  ui_dump >/dev/null || return 1
  local lib flip
  lib="$(ui_labels | awk -F'\t' -v l="Choose from library" '$1 == l {print; exit}')"
  flip="$(ui_labels | awk -F'\t' -v l="Flip camera" '$1 == l {print; exit}')"
  if [ -n "$lib" ] && [ -n "$flip" ]; then
    local lcx fcx cy
    lcx="$(awk -F'\t' -v l="$lib" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    fcx="$(awk -F'\t' -v l="$flip" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    cy="$(awk -F'\t' -v l="$flip" 'BEGIN {split(l, a, "\t"); printf "%d", a[4] + a[6] / 2}')"
    tap_xy "$(( (lcx + fcx) / 2 ))" "$cy" && return 0
  fi
  local bounds w h
  bounds="$(screen_size)" || { bad "neither the capture controls nor the screen bounds are in the tree"; return 1; }
  w="${bounds% *}"; h="${bounds#* }"
  tap_xy "$(( w / 2 ))" "$(( h * 925 / 1000 ))"
}

# The grams plus button may be flattened into the accessible "Grams" row of axe's tree; when
# its own label is not there, tap near the row's right edge — and when the row is missing too,
# the screen-fraction tap measured off the fixture review screenshot.
tap_plus() {
  tap_label "Increase grams" && return 0
  tap_label_xy "Increase grams" && return 0
  ui_dump >/dev/null || return 1
  local row
  row="$(ui_labels | awk -F'\t' -v l="Grams" '$1 == l {print; exit}')"
  if [ -n "$row" ]; then
    local x y w h
    x="$(cut -f3 <<<"$row")"; y="$(cut -f4 <<<"$row")"; w="$(cut -f5 <<<"$row")"; h="$(cut -f6 <<<"$row")"
    tap_xy "$(( x + w - 22 ))" "$(( y + h / 2 ))" && return 0
  fi
  local bounds w h
  bounds="$(screen_size)" || { bad "neither the grams row nor the screen bounds are in the tree"; return 1; }
  w="${bounds% *}"; h="${bounds#* }"
  tap_xy "$(( w * 859 / 1000 ))" "$(( h * 405 / 1000 ))"
}

sim_boot
sim_appearance light

# The scan button lives on the seeded Today. In the full run this flow comes after
# 06-launch-args, which ends with a wiped store (run 46221723444: "the app never showed
# 'Today'"), so the persona is seeded first; after the pull-request flows it is already there,
# and this only seeds it again.
app_open "Today" 120 --ccSeedNoTargets
link "coachcal:///?seed=1" "Today" 25
wait_for_text "Spaghetti Bolognese" 30 || bad "the demo persona was not seeded"
sleep 2
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sleep 1

app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200

step "open the scan flow (the camera FAB) and shoot the fixture"
tap_label "Scan food" || true
sleep 2
# The capture screen has no title; its guidance line is the proof that it mounted.
wait_for_text "Fit the whole plate in the frame" 30 || true
shot PL-12 ci-scan-kcal-capture || true
# A tap finds its target in a dump, and the dump right after the screenshot failed on 05/12 and
# 06/12 (runs 47524281540 and 47610431869): the shutter was never tapped and the flow waited 30 s
# for a review nobody had asked for. Each round retries the tap until one really went out.
retry_tap 6 tap_shutter || true
if ! wait_for_text "464 kcal" 10; then
  retry_tap 6 tap_shutter || true
  if ! wait_for_text "464 kcal" 20; then
    # What the screen held when the flow gave up: the picture and the labels go into the artifact.
    shot PL-12 ci-scan-kcal-no-review || true
    _wedge_report "after the shutter" || true
    fatal "the app never showed '464 kcal' — cannot continue"
  fi
fi
shot PL-12 ci-scan-kcal-464

step "three taps on the plus: 320 g -> 350 g, 145 kcal/100 g -> 508"
retry_tap 4 tap_plus || true
retry_tap 4 tap_plus || true
retry_tap 4 tap_plus || true
if ! wait_for_text "508 kcal" 10; then
  retry_tap 4 tap_plus || true
  require_text "508 kcal" 20
fi
shot PL-12 ci-scan-kcal-508

step "relaunch plain, so the next flow starts clean"
app_relaunch "Today" 60

finish
