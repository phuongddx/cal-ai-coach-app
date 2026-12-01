#!/usr/bin/env bash
# Flow ember-u-100 — the write-failed state of the CSV export on the Simulator (parity PL-14, unit U-100).
#
# The Debug launch argument --ccFailCsvWrite (apps/mobile/src/debug/launchArgs.ts) makes the export tap's file
# write fail with the typed CsvExportWriteError; Settings then draws the write-failed row of round 3 (frames
# 41 and 42): "Couldn't create the file." with the reason, "Error EXP-WRITE" and "Try again". The write that
# prepares the export on open is not failed, so the Export row is enabled and can be tapped.
#
# Rows. Names: u100-<state>-<look>.png under evidence/PL-14/
#   PL-14  u100-write-failed-light  u100-write-failed-dark
#
# Data: the demo persona and its meals (a diary with rows: with none the row is disabled, the no-data state).
# The flow seeds them the way flow 77e does, then launches with the switch. A control closes the flow: a plain
# relaunch (no switch), the same tap writes the file and presents the share sheet, so the switch is the only
# difference. Captured under /tmp/coachcal-rn-sim.lock (standing order 24).
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots over 700 KB.
shot_u100() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    ok "resampled $path (700 KB rule of side-by-side.mjs)"
  fi
}

# ensure_on_screen <text>: wait, then scroll down up to three times (an off-screen ScrollView element is not in the tree).
ensure_on_screen() {
  local text="$1" i
  wait_for_text "$text" 8 && return 0
  for i in 1 2 3; do
    axe gesture scroll-down --udid "$UDID" >/dev/null 2>&1 || true
    sleep 1.5
    wait_for_text "$text" 8 && return 0
  done
  bad "text never came on screen: $text"
  return 1
}

tap_row() {
  tap_label "$1" && return 0
  tap_label_xy "$1" "Button" && return 0
  tap_label_xy "$1"
}

# in_dump <text> <what>: ok when the text is in the dump of the screen now.
in_dump() {
  ui_dump >/dev/null || { bad "ui_dump failed before checking '$2'"; return 1; }
  if grep -qF "$1" "$DUMP_FILE"; then ok "$2"; else bad "$2 — '$1' is not in the tree"; return 1; fi
}

# --- 0. the device ------------------------------------------------------------------------------

sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true

# --- 1. the data: the demo persona and its meals (flow 77e, step 2) -----------------------------

step "wipe, then seed the demo persona and the meals (the export row needs a diary with rows)"
app_open "Today" 150 --ccFreshStart --ccSeedNoTargets
link "coachcal:///?seed=1" "" 25 || true
wait_for_text "Spaghetti Bolognese" 30 || bad "the demo persona did not seed"
link "coachcal://debug?action=seed" "Debug console" 25 || true
sleep 2
link "coachcal:///" "Today" 20 || true
ensure_on_screen "Chicken rice bowl" || bad "the seeded Chicken rice bowl is not on Today"

# --- 2. the switch: the export tap fails to write (PL-14, frames 41, 42) -------------------------

step "launch with --ccFailCsvWrite, open Settings, tap the export row"
app_open "Today" 120 --ccFailCsvWrite
link "coachcal://settings" "" 20
wait_for_text "Plans are not available in this build." 30 || bad "settings did not open"
ensure_on_screen "Export diary as CSV"
sleep 2   # loadExport prepares the file on open; the row is enabled after it
if ui_dump >/dev/null; then
  if grep -qF "Couldn't create the file" "$DUMP_FILE"; then bad "the write-failed row is up before the tap"; else ok "no write-failed row before the tap"; fi
fi
tap_row "Export diary as CSV" || { sleep 5; tap_row "Export diary as CSV" || bad "the export row did not take the tap"; }
wait_for_text "Couldn't create the file" 20 || bad "the write-failed row did not appear after the tap"
sleep 1
in_dump "The file could not be written." "the row carries the typed error's reason" || true
in_dump "Error EXP-WRITE" "the row carries the frame's error code" || true
in_dump "Try again" "the row offers Try again" || true
if ui_dump >/dev/null && grep -qF "Not shared" "$DUMP_FILE"; then bad "the cancelled-share row is up beside the failed row"; else ok "no share sheet was presented (no cancelled row)"; fi
shot_u100 PL-14 "u100-write-failed-light" || true
sim_appearance dark; sleep 3
shot_u100 PL-14 "u100-write-failed-dark" || true
sim_appearance light; sleep 2

step "Try again goes through the same write and fails the same way (the switch holds)"
tap_row "Try again" || bad "Try again did not take the tap"
sleep 2
in_dump "Couldn't create the file" "the write-failed row is still up after Try again" || true

# --- 3. the control: a plain relaunch, the same tap writes and shares ----------------------------

step "control: relaunch without the switch, the same tap presents the share sheet and the row stays clear"
app_relaunch "Today" 90
link "coachcal://settings" "" 20
wait_for_text "Plans are not available in this build." 30 || bad "settings did not open (control)"
ensure_on_screen "Export diary as CSV"
sleep 2
tap_row "Export diary as CSV" || { sleep 5; tap_row "Export diary as CSV" || bad "the export row did not take the tap (control)"; }
sleep 4   # the sheet presentation
if ui_dump >/dev/null && grep -qF "Couldn't create the file" "$DUMP_FILE"; then bad "the write failed without the switch"; else ok "no write-failed row without the switch"; fi
tap_xy 200 200 || true   # a tap outside the sheet dismisses it as a cancelled share (flow 77e)
sleep 1.5
wait_for_text "Not shared" 15 || bad "the control share did not reach the cancelled row: the file was not written"
tap_row "Done" || true

# --- 4. put the Simulator back ------------------------------------------------------------------

step "put the Simulator back: light, contrast off, the app on the seeded Today"
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
app_relaunch "Today" 90

finish
