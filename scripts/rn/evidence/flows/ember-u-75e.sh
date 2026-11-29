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
# Harness notes (findings U-74 §12, U-77ce, and run 46221639378): tab bar taps
# go through tap_label_xy (glass bar ignores --label); the tab switch gets the
# settle + re-dump + geometry fallback below, because the shell hides its bar
# while a ScrollView is scrolled (the tree then holds no tab RadioButtons) and
# the first tap after an appearance switch can be eaten; the weight log sheet
# is captured LAST in the plain phase, because dismissing its RN Modal removes
# the shell bar for the rest of the process (progress-dark of run 46221639378
# draws no bar at the top of the page); the High Contrast phase relaunches the
# app through terminate + app_open — a bare app_relaunch never re-entered the
# JS app on the runner; dumps stay ≥ 1 s apart.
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

# Switch to a tab and wait for what only that tab shows. Two limits of the runner
# (run 46233257938, read from the pictures): the tab bar of iOS 26.5 minimizes
# while the page is scrolled — the tree then holds no RadioButton for the other
# tabs — and a tap at a geometry copied from a frame lands on the empty bar beside
# the Scan button. So: back to the top first, then the tab by its label and role
# (the frame is read from the dump of the run), and the last resort is the route
# of the tab (`coachcal://<tab>`), never a coordinate.
goto_tab() { # <tab> <marker> <route>
  local tab="$1" marker="$2" route="${3:-}" attempt
  scroll_to_top
  for attempt in 1 2; do
    # The tab bar of iOS 26.5 can stay minimized after the page is back at the
    # top (run on the machine, ED-Safe phase): the tree then holds no RadioButton
    # for the tab. That is a limit of the bar, not a failed expectation: go on
    # to the route without a FAIL.
    if ui_dump >/dev/null && ui_labels | awk -F'\t' -v l="$tab" '$2 == "RadioButton" && $1 == l {f = 1} END {exit !f}'; then
      if tap_label_xy "$tab" RadioButton; then
        sleep 1.5
        if _wait_title "$marker" 10; then
          return 0
        fi
      fi
      echo "  note: '$tab' did not stick (attempt $attempt) — scrolling to the top and retrying"
      scroll_to_top
    else
      echo "  note: the tab bar holds no RadioButton '$tab' (it is minimized): using the route"
      break
    fi
  done
  if [ -n "$route" ]; then
    echo "  note: opening the tab by its route: coachcal://$route"
    xcrun simctl openurl "$UDID" "coachcal://$route" >/dev/null 2>&1 || true
    dismiss_open_dialog || true
    sleep 1.5
    if _wait_title "$marker" 15; then
      return 0
    fi
  fi
  expect_title "$marker" 10
}

# True when a label of the last dump matches (case-insensitive, extended regex).
# (read into a variable first: under pipefail a `grep -q` that exits early would turn the pipe into a false miss)
has_label_ci() { local out; out="$(ui_labels | awk -F'\t' '{print $1}')"; grep -qiE -- "$1" <<<"$out"; }

# The weekly energy card, found by what the tree exposes (run 46233257938: the
# card WAS on the scrolled page and the dump had no label "Weekly energy"):
# the header figure "avg N kcal", the seven bar labels "M: 520 kcal" /
# "T: not logged" (WeeklyEnergyView.tsx: the accessibilityLabel of a column),
# or the header text in any case. One matcher for the light check (must find
# the card) and for the ED-Safe checks (must not find it): a check that passes
# because the card is absent for any other reason proves nothing.
energy_card_signals() {
  local bars avg head
  bars="$(ui_labels | awk -F'\t' '$1 ~ /^[A-Za-z?]: (not logged|[0-9]+ kcal)$/ {n++} END {print n+0}')"
  avg="$(ui_labels | awk -F'\t' 'tolower($1) ~ /^avg [0-9,]+ kcal$/ {print $1; exit}')"
  head="$(ui_labels | awk -F'\t' 'tolower($1) == "weekly energy" {print $1; exit}')"
  ENERGY_SIGNALS="bar labels=$bars, avg text='${avg}', header='${head}'"
  [ "$bars" -ge 1 ] || [ -n "$avg" ] || [ -n "$head" ]
}

# Quote the labels of the last dump into the transcript (label, type, y), so the
# reader of the transcript sees what the matcher saw.
quote_dump() { # <how many lines>
  echo "  dump (label | type | y), first ${1:-60}:"
  ui_labels | awk -F'\t' -v n="${1:-60}" 'NR <= n {printf "    %s | %s | y=%s\n", substr($1, 1, 90), $2, $4}'
}

# The Coach page is ready when its header "Insights" is in the tree (CoachView.tsx:81
# draws it in capitals from the title "Insights"). The insights list is async: wait for
# the label, in any case. A page with no insights has no header: say so, no FAIL.
coach_ready() {
  local i
  for i in 1 2 3 4 5 6 7 8; do
    if ui_dump >/dev/null && has_label_ci '^Insights$'; then
      ok "the Coach page shows its Insights header"
      return 0
    fi
    sleep 1.5
  done
  echo "  note: no 'Insights' label in the tree of the Coach page"
  quote_dump 60
  return 1
}

# Scroll the tab's ScrollView back to the top and let the shell bring its bar
# back (the bar returns after the scroll settles — range-week of run
# 46221639378 drew it one shot after range-month).
scroll_to_top() {
  axe swipe --start-x 200 --start-y 300 --end-x 200 --end-y 750 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 2
  axe swipe --start-x 200 --start-y 300 --end-x 200 --end-y 750 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 2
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
goto_tab "Progress" "Progress" progress || true
sleep 2
shot_u75e PG-01 u75e-progress-light

step "PG-01/PG-03/PG-04: the page below the fold — weekly energy and badges"
axe swipe --start-x 200 --start-y 700 --end-x 200 --end-y 250 --udid "$UDID" >/dev/null 2>&1 || true
sleep 2
card_seen=1
for i in 1 2 3; do
  if ui_dump >/dev/null && energy_card_signals; then card_seen=0; break; fi
  sleep 2
done
if [ "$card_seen" -eq 0 ]; then
  ok "the weekly energy card is on the scrolled page ($ENERGY_SIGNALS)"
else
  bad "the weekly energy card is not on the scrolled page ($ENERGY_SIGNALS)"
  quote_dump 80
fi
# The reference for the ED-Safe checks below: the cards under the weekly energy
# card (the streak or the Badges header) are on this same page.
if has_label_ci '^(Badges|Day 1 streak started!|Personal best: [0-9]+ days)$'; then
  ok "the cards under the weekly energy card are on the scrolled page"
else
  echo "  note: neither the streak card nor the Badges header is in the dump of the scrolled page"
fi
shot_u75e PG-01 u75e-progress-light-scrolled
scroll_to_top

# ---- PG-02: the range selector drives the weight trend only ---------------------------------------------
step "PG-02: the range selector (Week, Month, 3M, Year)"
# U-88 (PR 94): the seeded weigh-ins lie one to seven weeks back, so the Week range
# holds one point (today's) and the copy reads "holding steady" with the empty
# trend text, not "in 7 days": the tapped range is proven by that copy.
tap_range "Week" "holding steady" || true
shot_u75e PG-02 u75e-range-week
tap_range "Month" "in 30 days" || true
shot_u75e PG-02 u75e-range-month
tap_range "3M" "in 90 days" || true
shot_u75e PG-02 u75e-range-3m
tap_range "Year" "in 365 days" || true
shot_u75e PG-02 u75e-range-year
tap_range "Month" "in 30 days" || true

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
goto_tab "Coach" "Coach" coach || true
sleep 2
coach_ready || true
shot_u75e CH-01 u75e-coach-light

step "CH-01: the Coach tab in dark"
sim_appearance dark
sleep 3
shot_u75e CH-01 u75e-coach-dark
sim_appearance light
sleep 2

step "CH-01: See the days — the local day list of an insight"
# The insight cards sit below the hero card; scroll until an action is in the tree
# (CoachView.tsx:117 draws it for an insight that holds days only). When the seeded
# persona gives no such insight on the runner, the row says so: not a FAIL.
sees_days=1
for i in 1 2 3; do
  if ui_dump >/dev/null && has_label_ci '^See the days$'; then
    sees_days=0
    break
  fi
  axe swipe --start-x 200 --start-y 650 --end-x 200 --end-y 350 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 2
done
if [ "$sees_days" -eq 0 ]; then
  tap_label_xy "See the days" || bad "the See the days action did not tap"
  sleep 1.5
  if ui_dump >/dev/null && has_label_ci '^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [A-Z][a-z][a-z] [0-9]+$'; then
    ok "the day list is open under the insight"
  else
    bad "no day rows appeared under the insight"
    quote_dump 60
  fi
  shot_u75e CH-01 u75e-coach-see-days
  # Toggle the list closed again so the later shots draw the plain tab.
  tap_label_xy "See the days" || true
  sleep 1.5
else
  echo "  note: no insight with days in the tree on this runner — CH-01 'See the days' is not captured (not a flow failure; the row says so)"
  ui_dump >/dev/null && quote_dump 80
fi

# ---- PG-02: the weight log sheet (last in the plain phase: dismissing its RN
# Modal removes the shell bar for the rest of the process — run 46221639378,
# u75e-progress-dark draws no bar at the top after it).
step "PG-02: the weight log sheet over the Log weight chip"
goto_tab "Progress" "Progress" progress || true
sleep 2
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

# ---- PG-01/CH-01: ED-Safe (a launch with --ccEDSafe; the data stays) --------------------------------------
step "PG-01: Progress with ED-Safe on — the weekly energy card is not drawn"
app_open "Today" 90 --ccEDSafe
goto_tab "Progress" "Progress" progress || true
sleep 2
if ui_dump >/dev/null && energy_card_signals; then
  bad "ED-Safe still shows the weekly energy card ($ENERGY_SIGNALS)"
else
  ok "ED-Safe hides the weekly energy card at the top of the page ($ENERGY_SIGNALS)"
fi
if ui_dump >/dev/null && grep -qF "Weight trend" "$DUMP_FILE"; then
  ok "ED-Safe keeps the weight trend card (kg framing is not calorie framing)"
else
  bad "the weight trend card is missing under ED-Safe"
fi
shot_u75e PG-01 u75e-progress-ed-safe
axe swipe --start-x 200 --start-y 700 --end-x 200 --end-y 250 --udid "$UDID" >/dev/null 2>&1 || true
sleep 2
# The same matcher that found the card in light. It passes only when the page
# below the fold is really in the dump: the cards under the weekly energy card
# (the streak or the Badges header) are the reference.
if ui_dump >/dev/null; then
  if energy_card_signals; then
    bad "ED-Safe shows the weekly energy card below the fold ($ENERGY_SIGNALS)"
  elif has_label_ci '^(Badges|Day 1 streak started!|Personal best: [0-9]+ days)$'; then
    ok "the whole ED-Safe page draws no weekly energy card; the cards under it are on the page ($ENERGY_SIGNALS)"
  else
    bad "the ED-Safe scrolled dump holds neither the weekly energy card nor the cards under it: the check proves nothing"
    quote_dump 80
  fi
else
  bad "no dump of the ED-Safe scrolled page"
fi
shot_u75e PG-01 u75e-progress-ed-safe-scrolled
scroll_to_top

step "CH-01: Coach with ED-Safe on"
goto_tab "Coach" "Coach" coach || true
sleep 2
coach_ready || true
shot_u75e CH-01 u75e-coach-ed-safe

# ---- PG-01: High Contrast (the Simulator's own setting, captured on a fresh app) ---------------------------
step "PG-01: High Contrast, Progress"
xcrun simctl ui "$UDID" increase_contrast enabled || bad "simctl ui increase_contrast enabled failed"
ok "increase_contrast: $(xcrun simctl ui "$UDID" increase_contrast)"
# A bare app_relaunch never re-entered the JS app on the runner (run
# 46221639378: no 'Today' within 90 s): terminate, then the dev client URL.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sleep 1
app_open "Today" 120
goto_tab "Progress" "Progress" progress || true
sleep 3
shot_u75e PG-01 u75e-progress-high-contrast

step "put the Simulator back: terminate the app, light, contrast off"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
ok "increase_contrast after: $(xcrun simctl ui "$UDID" increase_contrast)"

finish
