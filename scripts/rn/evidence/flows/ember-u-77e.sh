#!/usr/bin/env bash
# Flow ember-u-77e — the evidence of Profile, Settings, Billing and export on the Simulator
# (parity PR-01 to PR-03 and PL-14, unit U-77e). Captured on the machine under
# /tmp/coachcal-rn-sim.lock (brief U-72m, "The machine"); the first dispatch (46249679069)
# captured the no-data rows before its re-seed failed — this file carries the fix read from its
# artifact.
#
# Rows (each next to its frame by scripts/rn/evidence/side-by-side.mjs, page
# docs/rn-migration/evidence/ember/U-77e.md). Names: u77g-<frame>-<look>.png for the rows this
# recapture owns (PR-01, PR-03); the PR-02 and PL-14 shots keep their u77e- names — those rows
# stay as U-77e captured them, and run-all's rewrite of their files is restored before the commit.
#   PR-01  u77g-13-profile-light   u77g-81-profile-dark   u77g-profile-edsafe-light (derived, next to 13)
#          — recaptured on the U-77f fix (PR 104, 9c5af06): the stats render the seeded persona.
#   PR-02  u77e-14-settings-light  u77e-82-settings-dark  u77e-settings-high-contrast (derived, next to 14)
#          u77e-17-quota-light  u77e-56-quota-dark
#          u77e-78-paywall-loading-light (a race; derived with the reason when the state does not
#          outlast the first dump)  u77e-79-paywall-failed-light  u77e-80-paywall-failed-dark
#          u77e-19-cancel-flow-light  u77e-58-cancel-flow-dark
#   PR-03  u77g-68-target-edit-light  u77g-69-target-edit-dark  u77g-target-edit-edsafe-light
#          (derived, next to 68) — the U-77f fix unblocked the sheet: the route's
#          useSyncExternalStore stats snapshot hands the seeded target to ProfileView, so the
#          Goal weight row is enabled and opens it. A goal under the minimum stays derived: the
#          wheel's lowest item is 40, the engine's flat minimum (TargetEditSheet.tsx
#          GOAL_WEIGHT_ITEMS), so no caution card is reachable from the UI, and frame 71's
#          height-based floor is an engine follow-up.
#   PL-14  u77e-43-export-no-data-light  u77e-44-export-no-data-dark
#          u77e-45-export-share-cancelled-light  u77e-46-export-share-cancelled-dark
#          (write failed, 41/42: derived without a shot — no fixture and no Debug-console switch
#          forces a CSV write failure on the Simulator)
#
# The lessons of the day applied (evidence-w30): every tap reads its label, role and frame from
# the dump of the run (a Button, never a StaticText that carries the same words); the tab bar of
# iOS 26.5 minimizes when a page scrolls, so every tab opens by its link (coachcal://profile,
# coachcal://settings); the Export row's states are read from the dump, never from a clipboard
# (the runner has no pasteboard). The primary button of the cancel flow is never tapped (the
# brief forbids it); "Cancel subscription" and "Change plan" of Settings are never tapped either
# (they are disabled display-only buttons — the dump check asserts the disabled state).
#
# Data: the workflow seeds the demo persona before run-all. The flow wipes the store for the
# no-data export rows (43/44), re-seeds the persona and the meals for everything else, and ends
# on the seeded Today so the next flow starts clean.
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

skip() { echo "  skip: $1"; }

# --- helpers of this flow (the ones lib.sh lacks go into the findings, not into lib.sh) --------

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots over 700 KB, so
# the flow resamples an oversized shot right after the capture.
shot_u77e() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  while [ "$size" -gt 716800 ]; do
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || break
    size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
    [ "$size" -le 716800 ] && break
    sips --resampleWidth 700 "$path" >/dev/null 2>&1 || break
    size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
    break
  done
  echo "  final size: $((size / 1024)) KB"
}

# ensure_on_screen <text>: wait, then scroll down up to three times before failing (iOS drops a
# ScrollView element that is off-screen from the tree: scroll before you look for it).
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

# disabled_in_tree <label>: ok when a dump element with exactly this label reports enabled=false
# (SecondaryButton sets accessibilityState.disabled). Must fail when the button is enabled.
disabled_in_tree() {
  local label="$1"
  ui_dump >/dev/null || { bad "ui_dump failed before checking '$label'"; return 1; }
  if jq -e --arg l "$label" '.. | objects | select((.AXLabel? == $l) and (.enabled == false))' \
    "$DUMP_FILE" >/dev/null 2>&1; then
    ok "'$label' is in the tree as disabled"
    return 0
  fi
  bad "'$label' is not in the tree as disabled"
  return 1
}

# The shutter: label tap first, then the midpoint of its two labelled neighbours on the controls
# row (the capture controls were missing from axe's tree in past runs), then the screen fraction.
screen_size() { # prints "W H" — the largest right/bottom over the labeled elements of the dump
  ui_dump >/dev/null || return 1
  cp "$DUMP_FILE" "$EV_DIR/PR-02/ui-dump-quota.json" 2>/dev/null || true
  ui_labels | awk -F'\t' '{r = $3 + $5; b = $4 + $6; if (r > mw) mw = r; if (b > mb) mb = b} END {if (mw > 0 && mb > 0) print mw, mb; else exit 1}'
}

tap_shutter() {
  tap_label "Take photo" && return 0
  tap_label_xy "Take photo" && return 0
  ui_dump >/dev/null || return 1
  local lib flip lcx fcx cy
  lib="$(ui_labels | awk -F'\t' '$1 == "Choose from library" {print; exit}')"
  flip="$(ui_labels | awk -F'\t' '$1 == "Switch camera" {print; exit}')"
  [ -n "$flip" ] || flip="$(ui_labels | awk -F'\t' '$1 == "Flip camera" {print; exit}')"
  if [ -n "$lib" ] && [ -n "$flip" ]; then
    lcx="$(awk -F'\t' -v l="$lib" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    fcx="$(awk -F'\t' -v l="$flip" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    cy="$(awk -F'\t' -v l="$flip" 'BEGIN {split(l, a, "\t"); printf "%d", a[4] + a[6] / 2}')"
    tap_xy "$(( (lcx + fcx) / 2 ))" "$cy" && return 0
  fi
  local bounds w h
  bounds="$(screen_size)" || { bad "neither the shutter label nor the capture controls are in the tree"; return 1; }
  w="${bounds% *}"; h="${bounds#* }"
  tap_xy "$(( w / 2 ))" "$(( h * 925 / 1000 ))"
}

# A row tap: the label first, then the same label narrowed to a Button (the accessibilityRole of
# every Pressable row of these screens — a Button, never a StaticText with the same words).
tap_row() {
  tap_label "$1" && return 0
  tap_label_xy "$1" "Button" && return 0
  tap_label_xy "$1"
}

# tap_row_labeled <prefix>: the first dump element whose label STARTS WITH the prefix, tapped at
# its center. SettingsRow composes the accessible label of a row with a value as "Label, value"
# (settingsA11yLabel in apps/mobile/src/design/components/SettingsRow.tsx), so "Goal weight" is
# never an exact label on the profile — the machine run of 2026-11-29 19:00 proved it (the text
# was in the tree, no element carried it exactly).
tap_row_labeled() {
  local prefix="$1" line x y w h cx cy
  ui_dump >/dev/null || { bad "ui_dump failed before tapping '$prefix'"; return 1; }
  line="$(ui_labels | awk -F'\t' -v p="$prefix" 'index($1, p) == 1 {print; exit}')"
  if [ -z "$line" ]; then
    bad "no element with a label starting '$prefix' in the tree"
    return 1
  fi
  x="$(cut -f3 <<<"$line")"; y="$(cut -f4 <<<"$line")"
  w="$(cut -f5 <<<"$line")"; h="$(cut -f6 <<<"$line")"
  cx="$(awk -v x="$x" -v w="$w" 'BEGIN {printf "%d", x + w / 2}')"
  cy="$(awk -v y="$y" -v h="$h" 'BEGIN {printf "%d", y + h / 2}')"
  echo "  tap label-starting '$prefix' at ($cx, $cy) — full label: $(cut -f1 <<<"$line")"
  tap_xy "$cx" "$cy"
}

# enabled_prefix_in_tree <prefix>: ok when NO dump element whose label starts with the prefix
# reports enabled=false (the composed row label — see tap_row_labeled). The U-77f proof of the
# profile: before the fix the Goal weight row reported disabled; after it, none does.
enabled_prefix_in_tree() {
  local prefix="$1"
  ui_dump >/dev/null || { bad "ui_dump failed before checking '$prefix'"; return 1; }
  if jq -e --arg p "$prefix" '.. | objects | select(((.AXLabel? // "") | startswith($p)) and (.enabled == false))' \
    "$DUMP_FILE" >/dev/null 2>&1; then
    bad "an element labeled '${prefix}…' still reports disabled"
    return 1
  fi
  ok "no element labeled '${prefix}…' reports disabled"
}

# --- 0. the device ------------------------------------------------------------------------------

sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true

# --- 1. the export with no data (PL-14, frames 43, 44): a wiped store ---------------------------

step "wipe the store (--ccFreshStart --ccSeedNoTargets: the tabs without a target, no meals)"
app_open "Today" 150 --ccFreshStart --ccSeedNoTargets
link "coachcal://settings" "" 20
wait_for_text "Plans are not available in this build." 30 || bad "settings did not open"
# The no-data note shows on open (loadExport marks exportEmpty; the export row stays disabled).
ensure_on_screen "Nothing logged yet"
sleep 1
shot_u77e PL-14 "u77e-43-export-no-data-light" || true
sim_appearance dark; sleep 3
shot_u77e PL-14 "u77e-44-export-no-data-dark" || true
sim_appearance light; sleep 2

# --- 2. re-seed the persona and the meals (the wipe emptied the diary) ---------------------------
# The recipe of flow 03 (its runs end 0 failed): the debug link opens the Debug console, the
# action gets two seconds, then a plain navigation to Today — never a dev-client reload. The
# evidence of run 46249679069: the seed action answered ok ("Seeded A and C") while the wait for
# "Overnight oats" failed — the meals can sit below the fold, so scroll before calling them
# missing.

step "re-seed the demo persona and the meals"
link "coachcal:///?seed=1" "" 25 || true
wait_for_text "Spaghetti Bolognese" 30 || bad "the demo persona did not seed"
link "coachcal://debug?action=seed" "Debug console" 25 || true
sleep 2   # let the action finish
link "coachcal:///" "Today" 20 || true
ensure_on_screen "Chicken rice bowl" || bad "the seeded Chicken rice bowl is not on Today"
ensure_on_screen "Overnight oats" || bad "the seeded Overnight oats is not on Today"

# --- 3. the quota sheet (PR-02, frames 17, 56): the scan route's 402 fixture ----------------------
# Run 46249679069: a relaunch carrying --ccFixtureCapture --ccScanScenario 402 hung the gate (the
# bundle served and the binding started, but no first render followed, both attempts). The route
# itself takes scenario and capture query parameters under __DEV__
# (apps/mobile/src/app/scan/index.tsx), so the deep link opens the scan flow on the 402 fixture
# without touching the launch.

step "the quota sheet via the scan route deep link with the 402 fixture"
link "coachcal://scan?scenario=402" "" 25 || true
wait_for_text "Fit the whole plate in the frame" 30 || true
tap_shutter || true
if ! wait_for_text "used this week" 15; then
  tap_shutter || true
  require_text "used this week" 20
fi
sleep 1
shot_u77e PR-02 "u77e-17-quota-light" || true
sim_appearance dark; sleep 3
shot_u77e PR-02 "u77e-56-quota-dark" || true
sim_appearance light; sleep 2
tap_row "Close" || true   # the route's close hands the dismiss back (router.back)

# --- 4. the profile (PR-01, frames 13, 81; ED-Safe derived) ---------------------------------------

step "the profile in light and dark"
link "coachcal://profile" "" 20
wait_for_text "Goal weight" 30 || bad "the profile did not open"
sleep 2
shot_u77e PR-01 "u77g-13-profile-light" || true
sim_appearance dark; sleep 3
shot_u77e PR-01 "u77g-81-profile-dark" || true
sim_appearance light; sleep 2

step "the profile with ED-Safe on (derived, next to 13): the daily target collapses, the weight stays"
app_open "Today" 120 --ccEDSafe
link "coachcal://profile" "" 20
wait_for_text "Goal weight" 30 || bad "the profile did not open under ED-Safe"
sleep 2
if ui_dump >/dev/null; then
  if grep -qF "kcal / day" "$DUMP_FILE"; then
    bad "the kcal/day stat is on the profile under ED-Safe"
  else
    ok "the kcal/day stat is collapsed under ED-Safe"
  fi
  if grep -qF "kg now" "$DUMP_FILE"; then
    ok "the weight stat stays under ED-Safe"
  else
    bad "the weight stat is missing under ED-Safe"
  fi
else
  bad "ui_dump failed on the ED-Safe profile"
fi
shot_u77e PR-01 "u77g-profile-edsafe-light" || true
app_relaunch "Today" 90   # clears --ccEDSafe

# --- 5. the settings (PR-02, frames 14, 82; High Contrast derived) --------------------------------

step "settings in light and dark; the billing buttons are disabled (part of 14)"
link "coachcal://settings" "" 20
wait_for_text "Plans are not available in this build." 30 || bad "settings did not open"
sleep 2
disabled_in_tree "Change plan" || true
disabled_in_tree "Cancel subscription" || true
shot_u77e PR-02 "u77e-14-settings-light" || true
sim_appearance dark; sleep 3
shot_u77e PR-02 "u77e-82-settings-dark" || true
sim_appearance light; sleep 2

step "High Contrast of settings (derived, next to 14): the Simulator's increase_contrast"
xcrun simctl ui "$UDID" increase_contrast enabled || bad "increase_contrast enabled failed"
sleep 3
shot_u77e PR-02 "u77e-settings-high-contrast" || true
xcrun simctl ui "$UDID" increase_contrast disabled || bad "increase_contrast disabled failed"
sleep 3

# --- 6. the export share dismissed (PL-14, frames 45, 46): the seeded diary, a cancelled sheet ----

step "tap the export row, dismiss the system share sheet"
ensure_on_screen "Export diary as CSV"
sleep 1
tap_row "Export diary as CSV" || { sleep 5; tap_row "Export diary as CSV" || bad "the export row did not take the tap"; }
sleep 4   # the sheet presentation
# The machine run of 19:08: the sheet presented the file ("CoachCal Data, Text Document · 11 KB",
# Copy / Save to Files) and draws NO Cancel — the iOS 26 activity view has none and its remote
# tree never answers a Cancel label. A tap outside the sheet dismisses it as a cancelled share;
# a drag down along the sheet is the fallback.
ui_dump >/dev/null && cp "$DUMP_FILE" "$EV_DIR/PL-14/ui-dump-share-sheet.json" 2>/dev/null || true
tap_xy 200 200 || true
sleep 1.5
if ! wait_for_text "Not shared" 10; then
  axe swipe --start-x 200 --start-y 650 --end-x 200 --end-y 950 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 1.5
  tap_xy 200 150 || true
  sleep 1.5
  wait_for_text "Not shared" 15 || bad "the cancelled-share row did not appear after the dismissal"
fi
sleep 1
shot_u77e PL-14 "u77e-45-export-share-cancelled-light" || true
sim_appearance dark; sleep 3
shot_u77e PL-14 "u77e-46-export-share-cancelled-dark" || true
sim_appearance light; sleep 2
tap_row "Done" || true   # clear the cancelled row for the phases below

# --- 7. the paywall (PR-02, frames 78, 79, 80): the shell with no price ---------------------------

step "the paywall: the loading state (a race), then the failed state"
xcrun simctl openurl "$UDID" "coachcal://plans" >/dev/null 2>&1 || true
if ui_dump >/dev/null && grep -qF "Loading prices" "$DUMP_FILE"; then
  ok "the loading state outlasted the first dump"
  shot_u77e PR-02 "u77e-78-paywall-loading-light" || true
else
  skip "frame 78: the loading state did not outlast the first dump (the route's loader rejects on the first tick; derived row)"
fi
wait_for_text "Prices didn't load" 30 || bad "the paywall never reached the failed state"
sleep 2
if ui_dump >/dev/null; then
  if grep -qF "Restore" "$DUMP_FILE"; then
    bad "'Restore' is drawn with no store connected"
  else
    ok "no Restore is drawn"
  fi
  if grep -qF "Try again" "$DUMP_FILE"; then
    ok "'Try again' is on the failed card"
  else
    bad "'Try again' is missing on the failed card"
  fi
else
  bad "ui_dump failed on the failed paywall"
fi
shot_u77e PR-02 "u77e-79-paywall-failed-light" || true
sim_appearance dark; sleep 3
shot_u77e PR-02 "u77e-80-paywall-failed-dark" || true
sim_appearance light; sleep 2
tap_row "Close" || true

# --- 8. the cancel flow (PR-02, frames 19, 58): the copy only --------------------------------------

step "the cancel flow: the copy before the tap; the primary is never tapped"
link "coachcal://cancel-flow" "" 20 || true
wait_for_text "Here's what happens if you cancel" 30 || bad "the cancel flow did not open"
sleep 2
if ui_dump >/dev/null; then
  if grep -qF "Keep Plus" "$DUMP_FILE"; then
    ok "'Keep Plus' is on the dock"
  else
    bad "'Keep Plus' is missing on the dock"
  fi
else
  bad "ui_dump failed on the cancel flow"
fi
shot_u77e PR-02 "u77e-19-cancel-flow-light" || true
sim_appearance dark; sleep 3
shot_u77e PR-02 "u77e-58-cancel-flow-dark" || true
sim_appearance light; sleep 2
tap_row "Back" || true   # the header's back; never the destructive primary

# --- 9. the edit goal sheet (PR-03, frames 68, 69, 70): the U-77f fix unblocked it --------------
# The machine run of U-77e (2026-11-29 19:06) proved the Goal weight row disabled: the route's
# compiler-cached `model.stats` read froze on EMPTY_STATS (the U-74 defect class). U-77f (PR 104,
# 346d44d) subscribed the route to the replaced snapshot with useSyncExternalStore — the seeded
# target reaches ProfileView, the row is enabled and the sheet opens. A goal under the minimum
# stays derived: the wheel's lowest item is 40, the engine's flat minimum
# (TargetEditSheet.tsx GOAL_WEIGHT_ITEMS), so goalClamped never fires from the UI, and frame 71's
# height-based floor is an engine follow-up.

step "the edit goal sheet in light and dark: the enabled Goal weight row opens it"
link "coachcal://profile" "" 20
wait_for_text "Goal weight" 30 || bad "the profile did not open"
sleep 2
enabled_prefix_in_tree "Goal weight" || true
tap_row_labeled "Goal weight" || { sleep 3; tap_row_labeled "Goal weight" || bad "the Goal weight row did not take the tap"; }
wait_for_text "Edit goal" 30 || bad "the edit goal sheet did not open"
sleep 2
shot_u77e PR-03 "u77g-68-target-edit-light" || true
sim_appearance dark; sleep 3
shot_u77e PR-03 "u77g-69-target-edit-dark" || true
sim_appearance light; sleep 2
tap_row "Close" || true

step "the edit goal sheet under ED-Safe (frame 70, derived next to 68): kcal collapses, weight and save stay"
app_open "Today" 120 --ccEDSafe
link "coachcal://profile" "" 20
wait_for_text "Goal weight" 30 || bad "the profile did not open under ED-Safe"
sleep 2
tap_row_labeled "Goal weight" || { sleep 3; tap_row_labeled "Goal weight" || bad "the Goal weight row did not take the tap under ED-Safe"; }
wait_for_text "Edit goal" 30 || bad "the edit goal sheet did not open under ED-Safe"
sleep 2
if ui_dump >/dev/null; then
  if grep -qF "Increase daily target" "$DUMP_FILE"; then
    bad "the kcal stepper is on the sheet under ED-Safe"
  else
    ok "the kcal section is collapsed under ED-Safe"
  fi
  if grep -qF "Save goal" "$DUMP_FILE"; then
    ok "'Save goal' stays under ED-Safe"
  else
    bad "'Save goal' is missing under ED-Safe"
  fi
else
  bad "ui_dump failed on the ED-Safe sheet"
fi
shot_u77e PR-03 "u77g-target-edit-edsafe-light" || true
app_relaunch "Today" 90   # clears --ccEDSafe

skip "a goal under the minimum (next to 71): the wheel's lowest item is 40, the engine's flat minimum (TargetEditSheet.tsx GOAL_WEIGHT_ITEMS), so no caution card is reachable from the UI; the frame's height-based floor is not built"

# --- 10. put the Simulator back ----------------------------------------------------------------

step "put the Simulator back: light, contrast off, the app on the seeded Today"
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
app_relaunch "Today" 90

finish
