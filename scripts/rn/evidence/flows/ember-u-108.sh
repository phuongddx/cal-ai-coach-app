#!/usr/bin/env bash
# Flow ember-u-108 — the U-108 evidence: the quota pill of the viewfinder (frame 01, SC-02) and the
# quota line of the Describe dock (frame 72, SC-05), drawn from GET /v1/entitlement.
#
# State: the seeded Today of the workflow (this flow never wipes and never installs). The camera of
# the Simulator shows no picture, so every phase runs on the fixture capture: --ccFixtureCapture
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

step "setup: the workflow's seeded Today, light, contrast off"
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true

step "(a) SC-02: the viewfinder with the quota pill, light (frame 01, --ccEntitlementScenario free)"
open_viewfinder free || bad "the capture screen did not mount (free phase)"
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
