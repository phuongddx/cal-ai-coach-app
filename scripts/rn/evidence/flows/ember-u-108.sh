#!/usr/bin/env bash
# Flow ember-u-108 — the U-108 evidence: the quota pill of the viewfinder (frame 01, SC-02) and the
# quota line of the Describe dock (frame 72, SC-05), drawn from GET /v1/entitlement.
#
# State: the demo persona of the workflow, re-seeded by this flow (a run past midnight finds Today
# empty — the seeded meals carry the seed day's date, hit by the U-110 run of 2026-12-02 — so the
# flow wipes and seeds the way 01-first-launch's part 2 and U-110 do: --ccFreshStart, then the seed
# deep link, then Today holds today's meals). The camera of the Simulator shows no picture, so every
# phase runs on the fixture capture: --ccFixtureCapture
# with --ccScanScenario 200-unresolved (the review never advances; the viewfinder stays shootable).
# The entitlement read is answered by the fixture table (--ccEntitlementScenario, U-108):
#   free          = 1 of 3 used  -> pill "2 of 3 free scans left this week", Describe line
#                    "Lunch · uses 1 of your 2 free scans left this week" (the dock's slot is Lunch;
#                    the frame names Breakfast, the numbers are the frame's own 1 and 2)
#   premium       = an active entitlement -> no pill, no line
#   error         = a failed read -> no pill, no line
#   free-exhausted= 3 of 3 used  -> pill "0 of 3 free scans left this week"
#
# Rows (pictures under docs/rn-migration/evidence/SC-02/ and SC-05/):
#   (a) u108-viewfinder-pill-light    frame 01  the viewfinder with the pill, light
#   (b) u108-viewfinder-pill-dark     frame 01  the same, dark
#   (c) u108-describe-line            frame 72  the Describe dock with the line
#   (d) u108-premium-no-pill          (no frame) the viewfinder without the pill on premium
#   (e) u108-error-no-pill            (no frame) the viewfinder without the pill on a failed read
#   (f) u108-exhausted-pill           (no frame) the pill reading "0 of 3 ..."
#
# Harness notes (findings U-72e §12): glass surfaces ignore `axe tap --label`, so chips tap through
# tap_label_xy; the first tap after a launch can be lost (open_scan_flow retries); the Describe chip
# opens the sheet whose field is found by type (its label is the placeholder sentence twice).
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

PILL_FREE="2 of 3 free scans left this week"
PILL_EXHAUSTED="0 of 3 free scans left this week"
LINE_LUNCH="Lunch · uses 1 of your 2 free scans left this week"
DESCRIBE_FIELD_LABEL="What did you eat? Describe the dish, portions, and anything hidden in it."

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots over 700 KB.
shot_u108() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    ok "resampled $path (700 KB rule of side-by-side.mjs)"
  fi
}

# Poll the dump for a text without FAIL bookkeeping: a phase the fixture can resolve before it
# renders (analyzing, estimating) is a derived row, not a failed expectation. Dumps stay a second
# apart. Copied from ember-u-72e.sh.
peek_text() {
  local text="$1" deadline=$((SECONDS + ${2:-5}))
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- "$text" "$DUMP_FILE"; then return 0; fi
    sleep 1
  done
  return 1
}

# The bounds of the screen from the dump itself (the capture screen exposes no identifier; the
# largest right/bottom over the framed elements). Copied from ember-u-72e.sh.
screen_size() {
  ui_dump >/dev/null || return 1
  mkdir -p "$EV_DIR/SC-01"
  cp "$DUMP_FILE" "$EV_DIR/SC-01/ui-dump.json" 2>/dev/null || true
  ui_labels | awk -F'\t' '{r = $3 + $5; b = $4 + $6; if (r > mw) mw = r; if (b > mb) mb = b} END {if (mw > 0 && mb > 0) print mw, mb; else exit 1}'
}

# The Describe chip: label, then the fourth of the four chips inside the "Scan mode" segment (evenly
# spaced: centers at 1/8, 3/8, 5/8, 7/8 of its width), then the screen fraction measured off the
# fixture viewfinder screenshot (0.809 width, 0.833 height). Copied from ember-u-72e.sh.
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

# The camera FAB of Today; the first tap after a launch can be lost, so the guidance text is the
# retry's judge. Copied from ember-u-72e.sh.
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

# The pill text is (or is not) in the tree; a dump that fails at all is a FAIL.
pill_state() {  # pill_state present|absent
  ui_dump >/dev/null || { bad "no ui dump on the viewfinder"; return 1; }
  if grep -qF -- "$PILL_FREE" "$DUMP_FILE" || grep -qF -- "$PILL_EXHAUSTED" "$DUMP_FILE"; then
    if [ "$1" = "present" ]; then ok "the pill is in the tree"; else bad "the pill is in the tree but must not be"; fi
  else
    if [ "$1" = "absent" ]; then ok "no pill in the tree"; else bad "the pill text is not in the tree"; fi
  fi
}

open_viewfinder() {  # open_viewfinder <entitlement scenario>
  app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200-unresolved --ccEntitlementScenario "$1"
  open_scan_flow
}

# ---- (a) the viewfinder with the pill, light (frame 01) ------------------------------------

step "setup: a fresh persona (today-dated meals), light, contrast off"
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
# The demo persona seeds once and its meals date at the seed moment: a run past midnight finds Today
# empty (the U-110 run of 2026-12-02 hit exactly that). Re-seed the way 01-first-launch's part 2
# and U-110 do: the wiped launch, the shell, the seed deep link — then Today holds today's meals.
app_open "Track calories with a photo" 150 --ccFreshStart || bad "the wiped launch did not reach the gate"
app_open "Today" 120 --ccSeedNoTargets
link "coachcal:///?seed=1" "Today" 25
wait_for_text "Spaghetti Bolognese" 30 || bad "the demo persona was not re-seeded"

step "(a) SC-02: the viewfinder with the quota pill, light (frame 01, --ccEntitlementScenario free)"
open_viewfinder free || bad "the capture screen did not mount (free phase)"
ui_dump >/dev/null && { echo "  labels on the viewfinder:"; ui_labels | cut -f1 | sed 's/^/    /' | head -40; }
require_text "$PILL_FREE" 15
pill_state present
sleep 1
shot_u108 SC-02 u108-viewfinder-pill-light

# ---- (b) the same in dark -------------------------------------------------------------------

step "(b) SC-02: the viewfinder with the pill, dark"
sim_appearance dark
sleep 3
pill_state present
sleep 1
shot_u108 SC-02 u108-viewfinder-pill-dark
sim_appearance light
sleep 2

# ---- (c) the Describe dock with the line (frame 72) -----------------------------------------

step "(c) SC-05: the Describe dock with the quota line (frame 72, the slot is Lunch)"
tap_describe_chip || bad "the Describe chip did not tap"
require_text "$DESCRIBE_FIELD_LABEL" 15
require_text "$LINE_LUNCH" 15
sleep 1
shot_u108 SC-05 u108-describe-line

# ---- (d) premium: the viewfinder without the pill -------------------------------------------

step "(d) SC-02: premium draws no pill"
open_viewfinder premium || bad "the capture screen did not mount (premium phase)"
sleep 2
pill_state absent
sleep 1
shot_u108 SC-02 u108-premium-no-pill

# ---- (e) a failed read: the viewfinder without the pill -------------------------------------

step "(e) SC-02: a failed read draws no pill"
open_viewfinder error || bad "the capture screen did not mount (error phase)"
sleep 2
pill_state absent
sleep 1
shot_u108 SC-02 u108-error-no-pill

# ---- (f) free-exhausted: the pill reads "0 of 3 ..." ----------------------------------------

step "(f) SC-02: the exhausted pill reads 0 of 3"
open_viewfinder free-exhausted || bad "the capture screen did not mount (exhausted phase)"
require_text "$PILL_EXHAUSTED" 15
pill_state present
sleep 1
shot_u108 SC-02 u108-exhausted-pill

step "put the Simulator back: terminate the app, light, contrast off"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
ok "increase_contrast after: $(xcrun simctl ui "$UDID" increase_contrast)"

finish
