#!/usr/bin/env bash
# Flow ember-u-75e — the U-75e evidence: Progress and Coach on the Ember design
# (parity rows PG-01…PG-04 and CH-01, unit U-75e).
#
# State: the seeded Today of the workflow — the demo persona is already on the
# store (the seed phase polls for "Spaghetti Bolognese" before run-all), so this
# flow never wipes and never installs: it opens the app on the existing data.
# The figures the screenshots draw are the seed's, not the frames' (the seed
# writes the weight logs 82.4 − 0.35·i kg at i·7-day offsets, so five of the
# eight logs sit in the future and the trend reads them; the row text says so).
#
# Rows (each written next to its frame by scripts/rn/evidence/side-by-side.mjs):
#   PG-01  u75e-progress-light            frame 11  the Progress tab, light
#   PG-01  u75e-progress-light-scrolled   derived   weekly energy + badges below the fold (PG-03/PG-04 in light)
#   PG-01  u75e-progress-dark             next to 11  appearance dark
#   PG-01  u75e-progress-ed-safe          next to 11  launched with --ccEDSafe: the weekly energy card is not drawn
#   PG-01  u75e-progress-ed-safe-scrolled derived   the whole page under ED-Safe: the card is absent everywhere, badges stay
#   PG-01  u75e-progress-high-contrast    next to 11  the Simulator's increase_contrast enabled (tokens apply, layout identical)
#   PG-02  u75e-range-week/-month/-3m/-year next to 11  the range segment drives the weight trend only
#   PG-02  u75e-weight-log-sheet          next to 68 (derived)  the "Log weight" chip opens the wheel sheet
#   CH-01  u75e-coach-light               frame 12  the Coach tab, light
#   CH-01  u75e-coach-dark                next to 12  appearance dark
#   CH-01  u75e-coach-ed-safe             next to 12  --ccEDSafe
#   CH-01  u75e-coach-see-days            next to 12  "See the days" opens the local day list of an insight
#
# Harness notes (findings U-74 §12, U-77ce): tab bar taps go through
# tap_label_xy (glass bar ignores --label); the tab switch gets the double-tap
# retry of flow 02; dumps stay ≥ 1 s apart; the first tap after an appearance
# or contrast switch can be eaten, so every switch is followed by a sleep and
# the tabs carry the retry; High Contrast is captured after a relaunch (the
# helper of ember-u-74e).
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots
# over 700 KB, so an oversized shot is resampled right after the capture.
shot_u75e() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    ok "resampled $path (700 KB rule of side-by-side.mjs)"
  fi
}

# Switch to a tab and wait for what only that tab shows (flow 02's markers and
# its double-tap retry: a tap right after a launch can be lost).
goto_tab() { # <tab> <marker>
  local tab="$1" marker="$2"
  tap_label_xy "$tab" RadioButton || return 1
  sleep 1.5
  if _wait_title "$marker" 10; then
    return 0
  fi
  echo "  note: '$marker' not on screen after the first tap — tapping '$tab' again"
  tap_label_xy "$tab" RadioButton || true
  expect_title "$marker" 10
}

# A range tap is proven by the direction row's window text (trendCopy), which
# only the tapped range renders. The options are unique on the tab ("Week",
# "Month", "3M", "Year"), so the tap needs no accessibility type.
tap_range() { # <label> <window text>
  tap_label_xy "$1" || return 1
  sleep 1
  wait_for_text "$2" 10
}

step "setup: the workflow's seeded Today, light, contrast off"
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
app_open "Today" 150
# The state this unit draws: the demo persona the workflow seeded (do not wipe).
wait_for_text "Spaghetti Bolognese" 30 || bad "the workflow's demo persona is not on Today"

# ---- PG-01: Progress in light --------------------------------------------------------------------------
step "PG-01: the Progress tab, light (frame 11)"
goto_tab "Progress" "Progress" || true
sleep 2
shot_u75e PG-01 u75e-progress-light

step "PG-01/PG-03/PG-04: the page below the fold — weekly energy and badges"
axe swipe --start-x 200 --start-y 700 --end-x 200 --end-y 250 --udid "$UDID" >/dev/null 2>&1 || true
sleep 2
if ui_dump >/dev/null && grep -qF "Weekly energy" "$DUMP_FILE"; then
  ok "the weekly energy card is on the scrolled page"
else
  bad "the weekly energy card is not on the scrolled page"
fi
shot_u75e PG-01 u75e-progress-light-scrolled
axe swipe --start-x 200 --start-y 250 --end-x 200 --end-y 800 --udid "$UDID" >/dev/null 2>&1 || true
sleep 1

# ---- PG-02: the range selector drives the weight trend only ---------------------------------------------
step "PG-02: the range selector (Week, Month, 3M, Year)"
tap_range "Week" "in 7 days" || true
shot_u75e PG-02 u75e-range-week
tap_range "Month" "in 30 days" || true
shot_u75e PG-02 u75e-range-month
tap_range "3M" "in 90 days" || true
shot_u75e PG-02 u75e-range-3m
tap_range "Year" "in 365 days" || true
shot_u75e PG-02 u75e-range-year
tap_range "Month" "in 30 days" || true

# ---- PG-02: the weight log sheet -------------------------------------------------------------------------
step "PG-02: the weight log sheet over the Log weight chip"
tap_label_xy "Log weight" || bad "the Log weight chip did not tap"
sheet_open=1
for i in 1 2 3 4 5 6 7 8 9 10; do
  if ui_dump >/dev/null && grep -qF "Close" "$DUMP_FILE"; then sheet_open=0; break; fi
  sleep 1
done
if [ "$sheet_open" -eq 0 ]; then
  sleep 1
  shot_u75e PG-02 u75e-weight-log-sheet
  tap_label_xy "Close" || tap_label "Close" || true
  sleep 1.5
  if ui_dump >/dev/null && grep -qF "Close" "$DUMP_FILE"; then
    bad "the weight log sheet did not close"
  else
    ok "the weight log sheet closed"
  fi
else
  bad "the weight log sheet did not present (no Close button in the tree)"
  shot_u75e PG-02 u75e-weight-log-sheet
fi

# ---- PG-01: Progress in dark -----------------------------------------------------------------------------
step "PG-01: the Progress tab in dark"
sim_appearance dark
sleep 3
wait_for_text "in 30 days" 15 || true
shot_u75e PG-01 u75e-progress-dark
sim_appearance light
sleep 2

# ---- CH-01: Coach in light and dark ----------------------------------------------------------------------
step "CH-01: the Coach tab, light (frame 12)"
goto_tab "Coach" "INSIGHTS" || true
sleep 2
shot_u75e CH-01 u75e-coach-light

step "CH-01: the Coach tab in dark"
sim_appearance dark
sleep 3
shot_u75e CH-01 u75e-coach-dark
sim_appearance light
sleep 2

step "CH-01: See the days — the local day list of an insight"
# The insight cards sit below the hero card; scroll until an action is in the
# tree, then tap the first one (the seeded streak insight holds the days).
sees_days=1
for i in 1 2 3; do
  if ui_dump >/dev/null && ui_labels | grep -qF "See the days"; then
    sees_days=0
    break
  fi
  axe swipe --start-x 200 --start-y 650 --end-x 200 --end-y 350 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 2
done
if [ "$sees_days" -eq 0 ]; then
  tap_label_xy "See the days" || bad "the See the days action did not tap"
  sleep 1.5
  if ui_dump >/dev/null && ui_labels | grep -qE '^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [A-Z][a-z][a-z] [0-9]+$'; then
    ok "the day list is open under the insight"
  else
    bad "no day rows appeared under the insight"
  fi
  shot_u75e CH-01 u75e-coach-see-days
  # Toggle the list closed again so the later shots draw the plain tab.
  tap_label_xy "See the days" || true
  sleep 1.5
  axe swipe --start-x 200 --start-y 300 --end-x 200 --end-y 700 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 1
else
  bad "no 'See the days' action in the tree"
fi

# ---- PG-01/CH-01: ED-Safe (a launch with --ccEDSafe; the data stays) --------------------------------------
step "PG-01: Progress with ED-Safe on — the weekly energy card is not drawn"
app_open "Today" 90 --ccEDSafe
goto_tab "Progress" "Progress" || true
sleep 2
if ui_dump >/dev/null && grep -qF "Weekly energy" "$DUMP_FILE"; then
  bad "ED-Safe still shows the weekly energy card"
else
  ok "ED-Safe hides the weekly energy card"
fi
if ui_dump >/dev/null && grep -qF "Weight trend" "$DUMP_FILE"; then
  ok "ED-Safe keeps the weight trend card (kg framing is not calorie framing)"
else
  bad "the weight trend card is missing under ED-Safe"
fi
shot_u75e PG-01 u75e-progress-ed-safe
axe swipe --start-x 200 --start-y 700 --end-x 200 --end-y 250 --udid "$UDID" >/dev/null 2>&1 || true
sleep 2
if ui_dump >/dev/null && grep -qF "Weekly energy" "$DUMP_FILE"; then
  bad "ED-Safe shows the weekly energy card below the fold"
else
  ok "the whole ED-Safe page draws no weekly energy card"
fi
shot_u75e PG-01 u75e-progress-ed-safe-scrolled

step "CH-01: Coach with ED-Safe on"
goto_tab "Coach" "INSIGHTS" || true
sleep 2
shot_u75e CH-01 u75e-coach-ed-safe

# ---- PG-01: High Contrast (the Simulator's own setting, captured after a relaunch) -------------------------
step "PG-01: High Contrast, Progress"
xcrun simctl ui "$UDID" increase_contrast enabled || bad "simctl ui increase_contrast enabled failed"
ok "increase_contrast: $(xcrun simctl ui "$UDID" increase_contrast)"
app_relaunch "Today" 90
goto_tab "Progress" "Progress" || true
sleep 3
shot_u75e PG-01 u75e-progress-high-contrast

step "put the Simulator back: terminate the app, light, contrast off"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
ok "increase_contrast after: $(xcrun simctl ui "$UDID" increase_contrast)"

finish
