#!/usr/bin/env bash
# Flow ember-u-113 — the U-113 evidence: the Analyzing screen of a barcode scan (Ember frame 120
# `a-barcode-nostages`; parity row SC-03, unit U-113).
#
# State: a freshly seeded Today (the flow wipes the app's data and re-seeds the demo persona; it never installs). The scan runs on the fixture: --ccFixtureCapture with --ccScanScenario 200 (the golden 200 answers
# every request kind with the same item, "chicken-rice", 464 kcal) and --ccScanDelayMs 40000, which holds the
# answer at the API seam so Analyzing stays up for the two pictures (light, then dark).
#
# How a barcode request is made on the fixture: the viewfinder's mode chip "Barcode" (frame 01's second chip), then
# the library circle "Choose from library". The fixture service's pickFromLibrary() in barcode mode builds the
# request with 4006381333931 (scanCapture.ts); its capture() (the shutter) always builds a photo request, so the
# shutter is not used here. The Analyzing screen must show "Looking up the product" and the digits
# "4 006381 333931", and never "Reading your plate".
#
#   SC-03  u113-analyzing-barcode-light   frame 120  Analyzing for a barcode, light
#   SC-03  u113-analyzing-barcode-dark    frame 120  the same, the Simulator in dark appearance
#
# Harness notes (findings U-74 §12, U-77ce): glass surfaces ignore `axe tap --label`, so chips and the library
# circle tap through tap_label_xy; the first tap after a launch or an appearance switch can be lost (the phases
# retry); dumps stay at least a second apart.
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

BARCODE_TITLE="Looking up the product"
BARCODE_DIGITS="4 006381 333931"

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots over 700 KB, so an oversized shot
# is resampled right after the capture.
shot_u113() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    ok "resampled $path (700 KB rule of side-by-side.mjs)"
  fi
}

# Poll the dump for a text without FAIL bookkeeping; dumps stay a second apart.
peek_text() {
  local text="$1" deadline=$((SECONDS + ${2:-5}))
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- "$text" "$DUMP_FILE"; then return 0; fi
    sleep 1
  done
  return 1
}

# The camera FAB of Today; the first tap after a launch can be lost, so the guidance text is the retry's judge.
open_scan_flow() {
  tap_label "Scan food" || tap_label_xy "Scan food" || return 1
  sleep 2
  if peek_text "Fit the whole plate in the frame" 30; then
    ok "found text: Fit the whole plate in the frame"
  else
    echo "  note: the capture screen did not mount after the first tap — tapping 'Scan food' again"
    tap_label_xy "Scan food" || true
    wait_for_text "Fit the whole plate in the frame" 30 || return 1
  fi
}

# One line of the transcript per dump after the library tap: the second since the tap, the phase the tree shows
# ("barcode-analyzing" = the title "Looking up the product", "photo-analyzing" = "Reading your plate" (wrong for a
# barcode), "review", "viewfinder", "other", "nodump"), how many labelled elements it holds and the first of them.
TRACE_PHASE=""
trace_dump() {
  local t="$1" n first
  if ! ui_dump >/dev/null; then
    TRACE_PHASE="nodump"
    echo "  trace +${t}s: phase=nodump (axe describe-ui returned nothing)"
    return 0
  fi
  if grep -qF -- "$BARCODE_TITLE" "$DUMP_FILE"; then TRACE_PHASE="barcode-analyzing"
  elif grep -qF -- "Reading your plate" "$DUMP_FILE"; then TRACE_PHASE="photo-analyzing"
  elif grep -qF -- "464 kcal" "$DUMP_FILE" || grep -qF -- "Review needed" "$DUMP_FILE"; then TRACE_PHASE="review"
  elif grep -qF -- "Take photo" "$DUMP_FILE"; then TRACE_PHASE="viewfinder"
  else TRACE_PHASE="other"; fi
  n="$(ui_labels | wc -l | tr -d ' ')"
  first="$(ui_labels | cut -f1 | awk '!seen[$0]++' | head -12 | paste -sd'|' - | cut -c1-230)"
  echo "  trace +${t}s: phase=$TRACE_PHASE labels=$n: $first"
}

step "setup: the workflow's seeded Today, light, contrast off"
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
# The demo persona seeds once and its meals date at the seed moment, so a run past midnight finds Today empty
# (found by the U-110 run of 2026-12-02). The flow re-seeds the way ember-u-110.sh does: wipe, the shell launch,
# the seed deep link; then Today holds today's meals.
app_open "Track calories with a photo" 150 --ccFreshStart || bad "the wiped launch did not reach the gate"
app_open "Today" 120 --ccSeedNoTargets
link "coachcal:///?seed=1" "Today" 25
wait_for_text "Spaghetti Bolognese" 30 || bad "the demo persona was not re-seeded"
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200 --ccScanDelayMs 40000

step "SC-03: the Barcode chip, then the library circle (a barcode request on the fixture)"
open_scan_flow || bad "the capture screen did not mount"
tap_label_xy "Barcode" || bad "the Barcode chip did not tap"
# In barcode mode the viewfinder drops the plate guidance and draws the picker canvas, whose accessibility label is
# "Choose from library" (the text "Pick a barcode photo" is merged into it): the guidance text going away is the proof.
barcode_mode_on() {
  local deadline=$((SECONDS + ${1:-8}))
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && ! grep -qF -- "Fit the whole plate in the frame" "$DUMP_FILE" && grep -qF -- "Choose from library" "$DUMP_FILE"; then return 0; fi
    sleep 1
  done
  return 1
}
if barcode_mode_on 8; then
  ok "the viewfinder is in barcode mode (the plate guidance is gone)"
else
  echo "  note: still the plate guidance — tapping the Barcode chip once more"
  tap_label_xy "Barcode" || true
  barcode_mode_on 10 && ok "the viewfinder is in barcode mode (the plate guidance is gone)" || bad "the viewfinder did not switch to barcode mode"
fi
sc03_t0=$SECONDS
tap_label_xy "Choose from library" || bad "the library circle did not tap"

sc03_light=0; sc03_dark=0; sc03_retried=0; sc03_first=""; sc03_first_t=""; sc03_review_t=""; sc03_photo_title=0
while (( SECONDS - sc03_t0 < 55 )); do
  sc03_t=$(( SECONDS - sc03_t0 ))
  trace_dump "$sc03_t"
  if [ -z "$sc03_first" ] && [ "$TRACE_PHASE" != "viewfinder" ] && [ "$TRACE_PHASE" != "nodump" ]; then
    sc03_first="$TRACE_PHASE"; sc03_first_t="$sc03_t"
    echo "  first screen after the library tap: $sc03_first at +${sc03_first_t}s"
  fi
  if [ "$TRACE_PHASE" = "photo-analyzing" ]; then
    sc03_photo_title=1
  fi
  if [ "$TRACE_PHASE" = "barcode-analyzing" ]; then
    if [ "$sc03_light" -eq 0 ]; then
      if grep -qF -- "$BARCODE_DIGITS" "$DUMP_FILE"; then ok "the digits '$BARCODE_DIGITS' are in the tree"; else bad "the digits '$BARCODE_DIGITS' are not in the tree"; fi
      if grep -qF -- "Usually under 5 seconds" "$DUMP_FILE"; then ok "the time line is in the tree"; else bad "the time line is not in the tree"; fi
      if ui_labels | cut -f1 | grep -qx -- "Cancel"; then ok "Cancel is in the tree"; else bad "Cancel is not in the tree"; fi
      sleep 1
      shot_u113 SC-03 u113-analyzing-barcode-light
      sc03_light=1
      sim_appearance dark
      sleep 3
      continue
    elif [ "$sc03_dark" -eq 0 ]; then
      shot_u113 SC-03 u113-analyzing-barcode-dark
      sc03_dark=1
    fi
  elif [ "$TRACE_PHASE" = "review" ]; then
    sc03_review_t="$sc03_t"
    echo "  the review came at +${sc03_review_t}s (the answer left the seam)"
    break
  elif [ "$TRACE_PHASE" = "viewfinder" ] && [ "$sc03_retried" -eq 0 ] && (( sc03_t >= 6 )); then
    sc03_retried=1
    echo "  note: the viewfinder is still on screen after 6 s: tapping the library circle once more"
    tap_label_xy "Choose from library" || true
  fi
  sleep 1
done
sim_appearance light
sleep 2
if [ "$sc03_photo_title" -eq 1 ]; then bad "the barcode scan showed 'Reading your plate' (the photo title)"; fi
if [ "$sc03_light" -eq 1 ] && [ "$sc03_dark" -eq 1 ]; then
  ok "Analyzing for a barcode was on screen (first screen after the library tap: $sc03_first at +${sc03_first_t}s); light and dark taken"
else
  bad "SC-03 incomplete: first screen after the library tap was '${sc03_first:-none}'; light=$sc03_light dark=$sc03_dark (see the trace lines above)"
fi

step "SC-03: let the held answer finish to the review"
if [ -z "$sc03_review_t" ]; then
  if wait_for_text "464 kcal" 60; then ok "the review shows after the held answer (the barcode request reached the fixture API)"; else bad "the review did not come after the held answer"; fi
else
  ok "the held answer arrived at +${sc03_review_t}s after the library tap (delay 40 s) and the review shows"
fi

step "put the Simulator back: terminate the app, light, contrast off"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
ok "increase_contrast after: $(xcrun simctl ui "$UDID" increase_contrast)"

finish
