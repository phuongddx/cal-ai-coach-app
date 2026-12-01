#!/usr/bin/env bash
# Flow ember-u-72e — the U-72e evidence: the scan flow on the GitHub runner
# (parity rows SC-01…SC-07, unit U-72e).
#
# State: the seeded Today of the workflow (the demo persona is on the store;
# this flow never wipes and never installs). The camera of the Simulator shows
# no picture, so every scan runs on the fixture: --ccFixtureCapture with
# --ccScanScenario 200 (the golden 200: one item "chicken-rice" at 320 g and
# 145 kcal per 100 g — the review's item line reads "464 kcal"; three taps on
# "Increase grams" (step 10) make it 350 g and 507.5, rounded half-up to 508 —
# KcalArithmetic, never the fixture's echo). --ccScanScenario 200-unresolved
# leaves the same item unresolved: "Review needed" and the dock reads
# "Resolve 1 item to save" (disabled). ED-Safe is a launch argument; dark and
# High Contrast are the Simulator's settings.
#
# Labels of the capture screen on the base of this unit (main b456a04,
# CaptureViewfinderView.tsx): the shutter is "Take photo" (testID scan.shutter),
# the flip circle "Switch camera", the library circle "Choose from library",
# the guidance "Fit the whole plate in the frame"; the mode chips are Food,
# Barcode, Label, Describe. The transcript of the last green run of
# ci-scan-kcal (46213315096) reached the shutter by the fraction tap
# (201, 808) and tapped "Increase grams" by label — the helpers below try the
# label, then the label's frame, then the geometry. The review's first item is
# expanded by default, so "Increase grams" is in the tree without a tap.
#
# Rows (pictures under docs/rn-migration/evidence/SC-01/ … SC-07/):
#   SC-01  u72e-viewfinder                  frame 01  the viewfinder on the fixture capture
#   SC-02  u72e-viewfinder-describe-chip    next to 01  the four mode chips (Describe is the fourth)
#   SC-03  u72e-analyzing / -dark           frame 02  Analyzing held up by --ccScanDelayMs (U-93:
#                                            the debug flag waits at the API seam before the answer)
#   SC-04  u72e-review-light                frame 03
#   SC-04  u72e-review-dark-unresolved      frame 04  scenario 200-unresolved, appearance dark
#   SC-04  u72e-review-ed-safe              frame 05  --ccEDSafe: the kcal framing is hidden
#   SC-04  u72e-review-high-contrast        next to 03 (derived)  increase_contrast enabled
#   SC-06  u72e-kcal-508                    proof (no frame)  464 -> 508 by three plus taps
#   SC-05  u72e-describe-typing-light/-dark frames 72/73  the Describe sheet, text pasted in
#   SC-05  u72e-describe-estimating         frame 74  after "Estimate", held by --ccScanDelayMs
#   SC-06  u72e-report-sheet / -dark        frames 75/76  "Report a problem" over the item
#   SC-06  u72e-report-saved                frame 77  after "Save report"
#   SC-07  u72e-saved                       frame 06  "Saved to <meal>" with Undo
#
# Harness notes (findings U-74 §12, U-77ce): glass surfaces ignore `axe tap
# --label`, so chips and dock buttons tap through tap_label_xy; the first tap
# after a launch or an appearance switch can be lost (every phase retries);
# dumps stay at least a second apart; paste is the only way into a controlled
# field (`axe clipboard copy --stdin` and the Paste callout).
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

DESCRIBE_TEXT="Grilled salmon with rice and avocado, about 400 g"
DESCRIBE_FIELD_LABEL="What did you eat? Describe the dish, portions, and anything hidden in it."

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots
# over 700 KB, so an oversized shot is resampled right after the capture.
shot_u72e() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    ok "resampled $path (700 KB rule of side-by-side.mjs)"
  fi
}

# Poll the dump for a text without FAIL bookkeeping: a phase the fixture can
# resolve before it renders (analyzing, estimating) is a derived row, not a
# failed expectation. Dumps stay a second apart.
peek_text() {
  local text="$1" deadline=$((SECONDS + ${2:-5}))
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- "$text" "$DUMP_FILE"; then return 0; fi
    sleep 1
  done
  return 1
}

# The bounds of the screen from the dump itself (the capture screen exposes no
# identifier; the largest right/bottom over the framed elements). The dump is
# kept under SC-01/ for the artifact: its tree is the open question.
screen_size() {
  ui_dump >/dev/null || return 1
  mkdir -p "$EV_DIR/SC-01"
  cp "$DUMP_FILE" "$EV_DIR/SC-01/ui-dump.json" 2>/dev/null || true
  ui_labels | awk -F'\t' '{r = $3 + $5; b = $4 + $6; if (r > mw) mw = r; if (b > mb) mb = b} END {if (mw > 0 && mb > 0) print mw, mb; else exit 1}'
}

# One line of the transcript per dump after the shutter (U-93b): the second since the tap, the phase the
# tree shows, how many labelled elements it holds and the first of them. TRACE_PHASE is "analyzing" (the text
# "Reading your plate"), "review" (the item line "464 kcal" or "Review needed"), "viewfinder" (the guidance
# text), "other" (none of the three) or "nodump" (axe returned nothing).
TRACE_PHASE=""
trace_dump() {
  local t="$1" n first
  if ! ui_dump >/dev/null; then
    TRACE_PHASE="nodump"
    echo "  trace +${t}s: phase=nodump (axe describe-ui returned nothing)"
    return 0
  fi
  if grep -qF -- "Reading your plate" "$DUMP_FILE"; then TRACE_PHASE="analyzing"
  elif grep -qF -- "464 kcal" "$DUMP_FILE" || grep -qF -- "Review needed" "$DUMP_FILE"; then TRACE_PHASE="review"
  elif grep -qF -- "Fit the whole plate in the frame" "$DUMP_FILE"; then TRACE_PHASE="viewfinder"
  else TRACE_PHASE="other"; fi
  n="$(ui_labels | wc -l | tr -d ' ')"
  first="$(ui_labels | cut -f1 | awk '!seen[$0]++' | head -12 | paste -sd'|' - | cut -c1-230)"
  echo "  trace +${t}s: phase=$TRACE_PHASE labels=$n: $first"
}

# The shutter: label, then the frame of the label, then the midpoint of its two
# labelled neighbours (library circle left, flip circle right, one controls
# row), then the screen fraction the fixture screenshots measured.
tap_shutter() {
  tap_label "Take photo" && return 0
  tap_label_xy "Take photo" && return 0
  ui_dump >/dev/null || return 1
  local lib flip
  lib="$(ui_labels | awk -F'\t' -v l="Choose from library" '$1 == l {print; exit}')"
  flip="$(ui_labels | awk -F'\t' -v l="Switch camera" '$1 == l {print; exit}')"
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

# The grams plus of the expanded first item: label, then the frame, then the
# "Grams" row's right edge, then the review fraction (ci-scan-kcal's routes).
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

tap_minus() {
  tap_label "Decrease grams" && return 0
  tap_label_xy "Decrease grams"
}

# The Describe chip: label, then the fourth of the four chips inside the "Scan mode"
# segment (evenly spaced: centers at 1/8, 3/8, 5/8, 7/8 of its width), then the screen
# fraction measured off the fixture viewfinder screenshot (0.809 width, 0.833 height).
tap_describe_chip() {
  tap_label_xy "Describe" && return 0
  ui_dump >/dev/null || return 1
  local row
  row="$(ui_labels | awk -F'\t' -v l="Scan mode" '$1 == l {print; exit}')"
  if [ -n "$row" ]; then
    local x y w h
    x="$(cut -f3 <<<"$row")"; y="$(cut -f4 <<<"$row")"; w="$(cut -f5 <<<"$row")"; h="$(cut -f6 <<<"$row")"
    tap_xy "$(( x + w * 875 / 1000 ))" "$(( y + h / 2 ))" && return 0
  fi
  local bounds w h
  bounds="$(screen_size)" || { bad "neither the mode segment nor the screen bounds are in the tree"; return 1; }
  w="${bounds% *}"; h="${bounds#* }"
  tap_xy "$(( w * 809 / 1000 ))" "$(( h * 833 / 1000 ))"
}

# The camera FAB of Today; the first tap after a launch can be lost, so the
# guidance text is the retry's judge.
open_scan_flow() {
  tap_label "Scan food" || tap_label_xy "Scan food" || return 1
  sleep 2
  # A quiet look: a lost first tap is recovered below, and only the retry's miss reddens the flow.
  if peek_text "Fit the whole plate in the frame" 30; then
    ok "found text: Fit the whole plate in the frame"
  else
    echo "  note: the capture screen did not mount after the first tap — tapping 'Scan food' again"
    tap_label_xy "Scan food" || true
    wait_for_text "Fit the whole plate in the frame" 30 || return 1
  fi
}

# Shutter, then wait for the review's item line; one shutter retry covers a
# lost tap (the fixture capture answers at once once the tap lands).
shoot_to_review() {
  tap_shutter || return 1
  if ! wait_for_text "464 kcal" 15; then
    tap_shutter || true
    wait_for_text "464 kcal" 25 || return 1
  fi
}

# The dock button's title carries the meal slot ("Save to Breakfast"/"Save to
# Lunch"), so find the exact label in the tree instead of guessing the slot.
tap_save() {
  ui_dump >/dev/null || { bad "no dump before the save tap"; return 1; }
  local label
  label="$(ui_labels | awk -F'\t' '$1 ~ /^Save to / {print $1; exit}')"
  [ -n "$label" ] || { bad "no 'Save to <meal>' button in the tree"; return 1; }
  tap_label_xy "$label"
}

# The system "Paste" bubble over the focused field: a GenericElement the label
# tap does not reach, tapped by the coordinates of a fresh dump (U-77ce).
tap_paste_callout() {
  ui_dump >/dev/null || return 1
  local c
  c="$(ui_labels | awk -F'\t' '$1 == "Paste" && $2 == "GenericElement" { printf "%d %d", $3 + $5 / 2, $4 + $6 / 2; found = 1; exit } END { if (!found) exit 1 }')" || return 1
  axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || return 1
  sleep 1.5
}

# Two "Close" buttons are in the tree while the report sheet is open: the review header's X
# (under the modal, y ~ 26) and the sheet's own X (y ~ 400+). The first match is the one under the
# modal and does nothing — run of 2026-11-29 17:1x: that first tap left the sheet open and the
# next "Save to" tap landed on the sheet's "Back to review". Tap the lowest "Close".
tap_sheet_close() {
  ui_dump >/dev/null || return 1
  local c
  c="$(ui_labels | awk -F'\t' '$1 == "Close" && $4 > best { best = $4; x = $3 + $5 / 2; y = $4 + $6 / 2; found = 1 } END { if (!found) exit 1; printf "%d %d", x, y }')" || { bad "no Close button in the tree"; return 1; }
  echo "  tap the sheet's Close at (${c% *}, ${c#* })"
  tap_xy "${c% *}" "${c#* }"
}

# The center of the describe field: the TextArea of the sheet (its AXLabel is the placeholder
# sentence twice, so an exact label match never hits).
describe_field_xy() {
  ui_dump >/dev/null || return 1
  ui_labels | awk -F'\t' '$2 == "TextArea" { printf "%d %d", $3 + $5 / 2, $4 + $6 / 2; found = 1; exit } END { if (!found) exit 1 }'
}

# The software keyboard is in the tree at y < the screen height when it shows (a hardware
# keyboard parks it below the screen, y >= 874): the "Q" key is the proof.
keyboard_shows() {
  ui_dump >/dev/null || return 1
  ui_labels | awk -F'\t' '$1 == "Q" && $2 == "Button" && $4 < 874 { found = 1 } END { exit !found }'
}

# Paste the describe text into the sheet's field; the character counter
# ("<n>/500") is the proof the paste landed (the field's label is its
# placeholder constant, so the value never shows in AXLabel).
# Return codes: 0 pasted, 1 failed (a FAIL was printed), 2 no pasteboard on this device (a note, not a
# FAIL: the GitHub macOS runner has none, `axe clipboard copy` exits 64 there; frames 72/73 come from the machine).
paste_describe() {
  local clip_err
  if ! clip_err="$(printf '%s' "$DESCRIBE_TEXT" | axe clipboard copy --stdin --udid "$UDID" 2>&1)"; then
    echo "  axe clipboard copy said: $(printf '%s' "$clip_err" | tr '\n' ' ' | cut -c1-200)"
    echo "  note: no pasteboard on this runner; frames 72/73 come from the machine"
    return 2
  fi
  local c
  c="$(describe_field_xy)" || { bad "the describe field (TextArea) is not in the tree"; return 1; }
  axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || { bad "the describe field did not tap"; return 1; }
  sleep 1.5
  if keyboard_shows; then ok "the software keyboard shows (the Q key is on screen)"; else bad "the software keyboard is not on screen (hardware keyboard connected? run-all.sh disconnects it with hwkbd_disconnect in lib.sh; a flow run alone does not)"; fi
  tap_paste_callout || {
    echo "  note: no Paste callout yet — tapping the field again"
    c="$(describe_field_xy)" && axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || true
    sleep 1.5
    tap_paste_callout || { bad "the Paste callout did not appear over the describe field"; return 1; }
  }
  local count="$(( ${#DESCRIBE_TEXT} ))/500"
  # The pasted text lands a moment after the callout tap (run of 2026-11-29: the picture
  # showed 49/500 while a dump taken one second after the tap still read 0/500): poll.
  if peek_text "$count" 6 || peek_text "Grilled salmon" 4; then
    ok "the describe field holds the pasted text (counter $count or the text in the tree)"
  else
    echo "  dump labels around the field (the picture is the judge of the paste):"
    ui_labels | cut -f1 | grep -E "/500|Grilled|What did" | sed 's/^/    label: /'
    jq -r '.. | objects | select(.type == "TextArea") | "    TextArea AXValue: \(.AXValue // "-")"' "$DUMP_FILE" 2>/dev/null | head -3
    bad "the describe counter does not read $count — the paste did not land"
    return 1
  fi
}

# ---- Phase A: light, the golden 200 — the whole loop --------------------------------------

step "setup: the workflow's seeded Today, light, contrast off"
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
app_open "Today" 150 --ccFixtureCapture --ccScanScenario 200
wait_for_text "Spaghetti Bolognese" 30 || bad "the workflow's demo persona is not on Today"

step "SC-01/SC-02: the viewfinder on the fixture capture (frame 01) and its four mode chips"
open_scan_flow || bad "the capture screen did not mount"
if ui_dump >/dev/null; then
  # ui_labels lines are "label<TAB>type<TAB>x<TAB>y<TAB>w<TAB>h": compare the label column
  # only. Run 46223236762: a whole-line `grep -qxF` never matches a tab-separated line, so
  # that run's four chip FAILs were this check's own bug — the screenshot shows the four
  # chips drawn (Food selected, Barcode, Label, Describe).
  for chip in Food Barcode Label Describe; do
    if ui_labels | cut -f1 | grep -qx -- "$chip"; then ok "mode chip '$chip' is in the tree"; else bad "mode chip '$chip' is not in the tree"; fi
  done
else
  bad "no dump on the capture screen"
fi
shot_u72e SC-01 u72e-viewfinder
shot_u72e SC-02 u72e-viewfinder-describe-chip

step "SC-04: the shutter on the fixture, straight to the review (Analyzing is Phase F, held by the delay)"
tap_shutter || bad "the shutter did not tap"
if ! wait_for_text "464 kcal" 15; then
  tap_shutter || true
  require_text "464 kcal" 25
fi

step "SC-04: the review in light (frame 03)"
shot_u72e SC-04 u72e-review-light

step "SC-06: the kcal rule — three plus taps: 320 g -> 350 g, 145 kcal/100 g -> 508"
tap_plus || bad "the first plus tap failed"
tap_plus || bad "the second plus tap failed"
tap_plus || bad "the third plus tap failed"
if ! wait_for_text "508 kcal" 10; then
  tap_plus || true
  require_text "508 kcal" 20
fi
shot_u72e SC-06 u72e-kcal-508
step "SC-06: back to 320 g so the saved frame reads the fixture's numbers"
tap_minus || true
tap_minus || true
tap_minus || true
require_text "464 kcal" 20

step "SC-06: Report a problem over the expanded item, and its saved state (frames 75, 77)"
tap_label_xy "Report a problem" || bad "Report a problem did not tap"
require_text "Save report" 15
sleep 1
shot_u72e SC-06 u72e-report-sheet
tap_label_xy "Save report" || bad "Save report did not tap"
require_text "Report saved on this device" 15
sleep 1
shot_u72e SC-06 u72e-report-saved
# U-95: the saved sheet's "Search for the right food" (Wrong food, the first reason) closes the report
# sheet and opens the food search in a second Modal in the same render. The title "Add to <meal>"
# proves the picker came up; the lowest "Close" is the picker's own X.
tap_label_xy "Search for the right food" || bad "Search for the right food did not tap"
if wait_for_text "Search foods" 15; then
  sleep 1
  shot_u72e SC-06 u95-fix-now-search
  tap_sheet_close || bad "the food search did not close"
  sleep 1
else
  bad "the food search did not open after the report sheet closed (two Modals)"
  tap_sheet_close || bad "the report sheet did not close"
fi
# Settle: wait until the sheet's saved text is gone from the tree, then one more second; ONE tap
# on the save; wait up to 60 s for "Saved to".
settle_deadline=$((SECONDS + 20))
while (( SECONDS < settle_deadline )); do
  ui_dump >/dev/null && ! grep -qF "Report saved on this device" "$DUMP_FILE" && break
  sleep 1
done
sleep 1

step "SC-07: save — the saved screen with Undo (frame 06)"
tap_save || bad "the save button did not tap"
if wait_for_text "Saved to" 60; then
  sleep 1
  shot_u72e SC-07 u72e-saved
else
  # A single tap after the settle did not save: a difference of the app, not of the flow. The
  # dump and the picture say what the screen showed; one diagnostic second tap tells whether the
  # button was only disabled for a moment (it never turns this FAIL into a pass).
  bad "the saved screen never appeared after ONE save tap (settled sheet)"
  ui_dump >/dev/null || true
  echo "  on screen when the save did not advance:"
  ui_labels | cut -f1 | head -25 | sed 's/^/    label: /'
  shot_u72e SC-07 u72e-save-stuck
  echo "  diagnostic second tap (not a pass):"
  tap_save || true
  if wait_for_text "Saved to" 25; then sleep 1; shot_u72e SC-07 u72e-saved; fi
fi

# ---- Phase B: dark, the unresolved item — the review that needs work -----------------------

step "SC-04: the review in dark with an item that needs review (frame 04)"
sim_appearance dark
sleep 2
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200-unresolved
open_scan_flow || bad "the capture screen did not mount (unresolved phase)"
tap_shutter || bad "the shutter did not tap (unresolved phase)"
if ! wait_for_text "Review needed" 15; then
  tap_shutter || true
  require_text "Review needed" 25
fi
sleep 1
shot_u72e SC-04 u72e-review-dark-unresolved

step "SC-06: the report sheet in dark (frame 76) — open, shoot, close"
tap_label_xy "Report a problem" || bad "Report a problem did not tap (unresolved phase)"
require_text "Save report" 15
sleep 1
shot_u72e SC-06 u72e-report-sheet-dark
tap_sheet_close || true
sleep 1.5

# ---- Phase C: ED-Safe — the review with the kcal framing hidden ----------------------------

step "SC-04: the review with ED-Safe on (frame 05)"
sim_appearance light
sleep 2
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200 --ccEDSafe
open_scan_flow || bad "the capture screen did not mount (ED-Safe phase)"
tap_shutter || bad "the shutter did not tap (ED-Safe phase)"
if ! wait_for_text "Numbers are hidden in ED-Safe mode" 15; then
  tap_shutter || true
  require_text "Numbers are hidden in ED-Safe mode" 25
fi
sleep 1
shot_u72e SC-04 u72e-review-ed-safe

# ---- Phase D: the Describe sheet — typing (light, dark) and estimating ----------------------

step "SC-05: Describe — paste a text so the keyboard shows (frames 72, 73)"
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200
open_scan_flow || bad "the capture screen did not mount (describe phase)"
tap_describe_chip || bad "the Describe chip did not tap"
require_text "$DESCRIBE_FIELD_LABEL" 15
paste_describe
paste_rc=$?
if [ "$paste_rc" -eq 0 ]; then
  sleep 1
  shot_u72e SC-05 u72e-describe-typing-light
  sim_appearance dark
  sleep 3
  shot_u72e SC-05 u72e-describe-typing-dark
  sim_appearance light
  sleep 2
elif [ "$paste_rc" -eq 2 ]; then
  # No pasteboard: the typing pictures are not taken here (the committed ones are the machine's).
  echo "  note: frames 72/73 not taken on this device; going on to the estimating frame 74 (the chips, no clipboard)"
else
  bad "the paste into the describe field failed"
fi

# ---- Phase E: High Contrast over the review (derived, next to 03) ---------------------------

step "SC-04: High Contrast, the review"
xcrun simctl ui "$UDID" increase_contrast enabled || bad "simctl ui increase_contrast enabled failed"
ok "increase_contrast: $(xcrun simctl ui "$UDID" increase_contrast)"
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200
open_scan_flow || bad "the capture screen did not mount (high contrast phase)"
tap_shutter || bad "the shutter did not tap (high contrast phase)"
require_text "464 kcal" 25
sleep 2
shot_u72e SC-04 u72e-review-high-contrast

# ---- Phase F: the screens the fixture answered before they could be shot (U-93) ------------
# --ccScanDelayMs holds the scan answer at the API seam (appEnvironmentDeps.ts), so the app stays on
# Analyzing / the estimating stage for the delay. 40 s covers the appearance switch and the shots.

step "SC-03: Analyzing in light (frame 02) and dark, held by --ccScanDelayMs 40000"
sim_appearance light
sleep 2
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200 --ccScanDelayMs 40000
open_scan_flow || bad "the capture screen did not mount (analyzing phase)"
# One tap on the shutter, then only reads: the tree is dumped every second and printed, and nothing is tapped
# on a screen nobody has read. The only second tap is the guarded one below: it happens only while the last
# dump still shows the viewfinder's own guidance text (the first tap was lost), never on any other screen.
sc03_t0=$SECONDS
tap_shutter || bad "the shutter did not tap (analyzing phase)"
sc03_light=0; sc03_dark=0; sc03_retried=0; sc03_first=""; sc03_first_t=""; sc03_review_t=""
while (( SECONDS - sc03_t0 < 55 )); do
  sc03_t=$(( SECONDS - sc03_t0 ))
  trace_dump "$sc03_t"
  if [ -z "$sc03_first" ] && [ "$TRACE_PHASE" != "viewfinder" ] && [ "$TRACE_PHASE" != "nodump" ]; then
    sc03_first="$TRACE_PHASE"; sc03_first_t="$sc03_t"
    echo "  first screen after the shutter: $sc03_first at +${sc03_first_t}s"
  fi
  if [ "$TRACE_PHASE" = "analyzing" ]; then
    if [ "$sc03_light" -eq 0 ]; then
      sleep 1
      shot_u72e SC-03 u72e-analyzing
      sc03_light=1
      sim_appearance dark
      sleep 3
      continue
    elif [ "$sc03_dark" -eq 0 ]; then
      shot_u72e SC-03 u72e-analyzing-dark
      sc03_dark=1
    fi
  elif [ "$TRACE_PHASE" = "review" ]; then
    sc03_review_t="$sc03_t"
    echo "  the review came at +${sc03_review_t}s (the answer left the seam)"
    break
  elif [ "$TRACE_PHASE" = "viewfinder" ] && [ "$sc03_retried" -eq 0 ] && (( sc03_t >= 6 )); then
    sc03_retried=1
    echo "  note: the viewfinder is still on screen after 6 s (the dump above shows its guidance text): tapping the shutter once more"
    tap_shutter || true
  fi
  sleep 1
done
sim_appearance light
sleep 2
if [ "$sc03_light" -eq 1 ] && [ "$sc03_dark" -eq 1 ]; then
  ok "Analyzing was on screen (first screen after the shutter: $sc03_first at +${sc03_first_t}s); light and dark taken"
  if [ -n "$sc03_review_t" ]; then ok "the held answer arrived at +${sc03_review_t}s after the shutter (delay 40 s)"; fi
else
  bad "SC-03 incomplete: first screen after the shutter was '${sc03_first:-none}'; light=$sc03_light dark=$sc03_dark (see the trace lines above)"
fi

step "SC-05: Describe estimating (frame 74), held by --ccScanDelayMs 40000"
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200 --ccScanDelayMs 40000
open_scan_flow || bad "the capture screen did not mount (estimating phase)"
tap_describe_chip || bad "the Describe chip did not tap"
require_text "$DESCRIBE_FIELD_LABEL" 15
# The three suggestion chips append words to the field (no clipboard needed: the GitHub runner has
# none), so the text is typed by the chip itself and Estimate is enabled.
tap_label_xy "+ Amount" || bad "the '+ Amount' chip did not tap"
sleep 1
tap_label_xy "+ Brand" || bad "the '+ Brand' chip did not tap"
sleep 1
shot_u72e SC-05 u72e-describe-chips
tap_label_xy "Estimate" || bad "Estimate did not tap"
if ! peek_text "Reading your description" 8; then
  tap_label_xy "Estimate" || true
  require_text "Reading your description" 15
fi
ok "the estimating stage is on screen"
sleep 1
shot_u72e SC-05 u72e-describe-estimating

step "put the Simulator back: terminate the app, light, contrast off"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
ok "increase_contrast after: $(xcrun simctl ui "$UDID" increase_contrast)"

finish
