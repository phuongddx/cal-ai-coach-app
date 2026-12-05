#!/usr/bin/env bash
# Flow ember-u-110 — the U-110 evidence (parity row SC-04, unit U-110): the row
# "Search for this item" on a Review-needed item opens the food search in
# replace mode, the picker asks the server (POST /v1/foods/search) and shows
# the grounded food above the local rows, and picking a row replaces the
# item's nutrition while keeping the grams (the kcal is recomputed).
#
# State: the seeded Today of the workflow (this flow never wipes and never
# installs). Every scan runs on the fixture: --ccFixtureCapture with
# --ccScanScenario 200-unresolved (the one item "chicken-rice" at 320 g and
# 145 kcal per 100 g, unresolved — the review shows "Review needed", the Low
# pill and the new row; the item line reads "464 kcal"). The food search is a
# fixture too under the same scenario (FixtureFoodSearchApi): "chicken"
# grounds 165 kcal/31 g protein per 100 g from fdc, "rice" a second row, the
# seeded label "chicken-rice" is a typed miss (no server row on open).
#
# Typing: the picker opens with the item's label as the first query, so the
# field is not empty when the flow types "chicken". The seeded text is
# selected with the field's own menu (long-press, "Select All") and typed
# over; the server row's label "Add food, chicken from FoodData Central" is
# the judge of the typed query (the AXValue of the field is quoted too).
#
# Rows (pictures under docs/rn-migration/evidence/SC-04/):
#   SC-04  u110-review-light         frame 04  the review with the row (light)
#   SC-04  u110-review-dark          frame 04  the review with the row (dark)
#   SC-04  u110-picker-open          —         the picker on the seeded label (no server row)
#   SC-04  u110-picker-fatsecret     —         the fatsecret row with "Powered by fatsecret"
#   SC-04  u110-picker-server-row    —         the grounded row above the local rows
#   SC-04  u110-review-resolved      —         after the pick: resolved, 320 g kept, 464 -> 528
#
# Walks: (1) open the row's picker and close it — the item untouched (same
# label and figure, 464 kcal); (2) the pick; (3) open "Add a missing item"
# and close it — the picked item untouched (same id and figure, 528 kcal).
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

SERVER_ROW_LABEL="Add food, chicken from FoodData Central"

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots
# over 700 KB, so an oversized shot is resampled right after the capture.
shot_u110() {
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
# resolve before it renders is a derived row, not a failed expectation.
peek_text() {
  local text="$1" deadline=$((SECONDS + ${2:-5}))
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- "$text" "$DUMP_FILE"; then return 0; fi
    sleep 1
  done
  return 1
}

# The AXValue of the search field (its AXLabel is the placeholder "Search
# foods"): what the picker actually holds as the query. An EMPTY field
# reports the placeholder as its AXValue, so the placeholder normalizes to "".
query_value() {
  ui_dump >/dev/null || return 1
  local v
  v="$(jq -r '.. | objects | select(.AXLabel? == "Search foods") | (.AXValue // "")' "$DUMP_FILE" 2>/dev/null | head -1)"
  [ "$v" = "Search foods" ] && v=""
  printf '%s' "$v"
}

# The shutter of the viewfinder: label, then the frame of the label (the
# helpers of ember-u-72e; the fixture capture answers at once).
tap_shutter() {
  tap_label "Take photo" && return 0
  tap_label_xy "Take photo" || return 1
}

# The camera FAB of Today; the first tap after a launch can be lost, so the
# guidance text is the retry's judge.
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

# Shutter, then wait for the review's unresolved item (the fixture answers at
# once once the tap lands); one shutter retry covers a lost tap.
shoot_to_review() {
  tap_shutter || return 1
  if ! wait_for_text "Review needed" 15; then
    tap_shutter || true
    wait_for_text "Review needed" 25 || return 1
  fi
}

# Two "Close" buttons can be in the tree while the picker is open: the review
# header's X (under the modal, y ~ 26) and the picker's own X. The picker's X
# carries the identifier search.back, so tap it by id; the lowest Close by
# frame is the fallback.
tap_picker_close() {
  if axe tap --id search.back --udid "$UDID" >/dev/null 2>&1; then
    ok "tap --id search.back"
    return 0
  fi
  ui_dump >/dev/null || return 1
  local c
  c="$(jq -r '[.. | objects | select(.AXLabel == "Close") | .frame] | sort_by(.y) | last | "\(.x + .width / 2) \(.y + .height / 2)"' "$DUMP_FILE" 2>/dev/null)" || { bad "no Close button in the tree"; return 1; }
  echo "  tap the picker's Close at (${c% *}, ${c#* })"
  tap_xy "${c% *}" "${c#* }"
}

# The picker is gone when its search field is out of the tree.
wait_picker_gone() {
  local deadline=$((SECONDS + 15))
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && ! grep -qF "Search foods" "$DUMP_FILE"; then
      ok "the picker is closed"
      return 0
    fi
    sleep 1
  done
  bad "the picker never closed"
  return 1
}

# The menu item of the field's text menu (Select All) is matched twice in the
# tree — the element and its text — so a --label tap is ambiguous. Find its
# frame in the dump and tap the center (the tap_label_xy route).
tap_menu_item() {
  local label="$1" c
  ui_dump >/dev/null || return 1
  c="$(jq -r "[.. | objects | select(.AXLabel == \"$label\") | .frame][0] | \"\(.x + .width / 2) \(.y + .height / 2)\"" "$DUMP_FILE" 2>/dev/null)" || return 1
  { [ -n "$c" ] && [ "$c" != "null" ]; } || return 1
  tap_xy "${c% *}" "${c#* }"
}

# The cursor lands where the field is tapped: the FAR RIGHT EDGE pins it to
# the end of the text (iOS clamps a past-the-end tap), so the delete key
# always eats the last character. Never re-tap the center mid-sweep — that
# moves the cursor into the word and cuts it in half.
tap_field_end() {
  local c
  ui_dump >/dev/null || return 1
  c="$(jq -r '[.. | objects | select(.AXLabel? == "Search foods") | .frame][0] | "\(.x + .width - 8) \(.y + .height / 2)"' "$DUMP_FILE" 2>/dev/null)" || return 1
  tap_xy "${c% *}" "${c#* }"
}

# The seeded label (or the previous query) is emptied with a HELD BACKSPACE
# (`axe key 42`, HID keycode, --duration): the field is tapped at its far
# right edge so the caret sits at the end, and the held key eats the tail
# continuously (~6 characters a second) until the AXValue reads empty. No
# text menu, no selection, no on-screen key activation — deterministic.
clear_field() {
  local value i
  tap_field_end || { bad "the search field frame is not in the tree"; return 1; }
  sleep 1
  value="$(query_value)"
  [ -n "$value" ] || return 0
  echo "  clearing '$value' with a held backspace"
  for i in 1 2 3; do
    axe key 42 --duration 5 --udid "$UDID" >/dev/null 2>&1 || { bad "the backspace hold failed"; return 1; }
    sleep 1
    value="$(query_value)"
    [ -z "$value" ] && break
  done
  if [ -n "$value" ]; then
    bad "the field did not empty (holds: $value)"
    return 1
  fi
  ok "the field is empty"
}

# Empty the field and type the query over it; the field's AXValue must read
# the query exactly. The delete sweep is the first route; when it fails, the
# field is blurred and re-focused (the Select All menu answers there) and the
# whole thing is retried — the AXValue is the judge of every attempt.
type_query() {
  local text="$1" value attempt c
  for attempt in 1 2 3; do
    tap_field_end || { bad "the search field frame is not in the tree"; return 1; }
    sleep 1
    if ! clear_field; then
      echo "  note: attempt $attempt — the sweep failed, taking the Select All route"
      c="$(ui_dump >/dev/null && jq -r '[.. | objects | select(.AXLabel == "Add to Lunch") | .frame][0] | "\(.x + .width / 2) \(.y + .height / 2)"' "$DUMP_FILE" 2>/dev/null)" || c=""
      if [ -n "$c" ]; then
        tap_xy "${c% *}" "${c#* }" || true
        sleep 1
      fi
      tap_field_end || true
      sleep 1
      c="$(ui_dump >/dev/null && jq -r '[.. | objects | select(.AXLabel? == "Search foods") | .frame][0] | "\(.x + 30) \(.y + .height / 2)"' "$DUMP_FILE" 2>/dev/null)" || c=""
      if [ -n "$c" ]; then
        axe tap -x "${c% *}" -y "${c#* }" --hold 1 --udid "$UDID" >/dev/null 2>&1 || true
        sleep 1
        tap_menu_item "Select All" || echo "  note: no Select All menu on attempt $attempt"
        sleep 0.5
      fi
    fi
    if printf '%s' "$text" | axe type --stdin --udid "$UDID" >/dev/null 2>&1; then
      ok "typed: $text"
    else
      bad "axe type failed for $text"
      return 1
    fi
    value="$(query_value)"
    if [ "$value" = "$text" ]; then
      echo "  the field holds: $value"
      return 0
    fi
    echo "  note: attempt $attempt left the field holding '${value:-<unreadable>}' — clearing and typing again"
  done
  bad "the field never held '$text'"
  return 1
}

# The grams of the open item: the editor's accessibility value reads "320
# grams"; a collapsed item's pill reads "320 g".
expect_grams() {
  if ui_dump >/dev/null && (grep -qF "320 g" "$DUMP_FILE" || grep -qF "320 grams" "$DUMP_FILE"); then
    ok "$1"
  else
    bad "$1"
  fi
}

# The one review needed before every walk: the unresolved item, its Low pill,
# the "Review needed" caption and the new row.
expect_review_row() {
  require_text "Review needed" 25
  if ui_dump >/dev/null && grep -qF "Search for this item" "$DUMP_FILE"; then
    ok "the 'Search for this item' row is in the tree"
  else
    bad "the 'Search for this item' row is not in the tree"
  fi
  if ui_labels | cut -f1 | grep -qx "Confidence Low"; then
    ok "the Low pill is in the tree"
  else
    bad "the Low pill is not in the tree"
  fi
}

# ---- Phase A: light — the review with the row (frame 04) -------------------

step "setup: a fresh persona (today-dated meals), light, contrast off"
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
# The demo persona seeds once and its meals date at the seed moment, so a run
# past midnight finds Today empty (the U-110 run of 2026-12-02 hit exactly
# that). The flow re-seeds the way 01-first-launch's part 2 does: wipe, the
# shell launch, the seed deep link — then Today holds today's meals.
app_open "Track calories with a photo" 150 --ccFreshStart || bad "the wiped launch did not reach the gate"
app_open "Today" 120 --ccSeedNoTargets
link "coachcal:///?seed=1" "Today" 25
wait_for_text "Spaghetti Bolognese" 30 || bad "the demo persona was not re-seeded"
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200-unresolved

step "SC-04: the review with the unresolved item, its Low pill and the new row (light, frame 04)"
open_scan_flow || bad "the capture screen did not mount (light phase)"
shoot_to_review || bad "the shutter did not reach the review (light phase)"
sleep 1
expect_review_row
shot_u110 SC-04 u110-review-light

# ---- Phase B: dark — the same review (frame 04) ----------------------------

step "SC-04: the review with the row in dark (frame 04)"
sim_appearance dark
sleep 2
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200-unresolved
open_scan_flow || bad "the capture screen did not mount (dark phase)"
shoot_to_review || bad "the shutter did not reach the review (dark phase)"
sleep 1
expect_review_row
shot_u110 SC-04 u110-review-dark

# ---- Phase C: light — the walks and the pick -------------------------------

step "the walks: the picker on the seeded label, closed without a pick (the item untouched)"
sim_appearance light
sleep 2
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200-unresolved
open_scan_flow || bad "the capture screen did not mount (walks phase)"
shoot_to_review || bad "the shutter did not reach the review (walks phase)"
sleep 1
expect_review_row

# Walk 1: open the row's picker and close it — the unresolved item untouched.
tap_label "Search for this item" || bad "Search for this item did not tap"
require_text "Search foods" 15
sleep 1
value="$(query_value)"
if [ "$value" = "chicken-rice" ]; then
  ok "the picker opens on the item's label (field AXValue: $value)"
else
  bad "the seeded query is not the item's label (field AXValue: ${value:-<unreadable>})"
fi
if grep -qF "$SERVER_ROW_LABEL" "$DUMP_FILE"; then
  bad "the server row answered the seeded label 'chicken-rice' (the fixture table must miss it)"
else
  ok "no server row for the seeded label (the typed miss)"
fi
shot_u110 SC-04 u110-picker-open
tap_picker_close || bad "the picker did not close"
wait_picker_gone || true
sleep 1
if ui_dump >/dev/null && grep -qF "464 kcal" "$DUMP_FILE" && grep -qF "chicken-rice" "$DUMP_FILE" && grep -qF "Review needed" "$DUMP_FILE"; then
  ok "walk 1: closing without a pick left the item untouched (chicken-rice, 464 kcal, Review needed)"
  expect_grams "walk 1: the grams are untouched (320 in the tree)"
else
  bad "walk 1: the item changed after a close without a pick"
  ui_labels | cut -f1 | head -20 | sed 's/^/    label: /'
fi

# Walk 2: the FatSecret attribution case — a separate picker open so no query
# is ever typed over another typed query (the one transition the harness's
# keyboard routes do not survive: the delete key and the Select All menu are
# only dependable on a freshly opened picker). Closed without a pick.
tap_label "Search for this item" || bad "Search for this item did not tap (walk 2)"
require_text "Search foods" 15
sleep 1
type_query "yogurt" || bad "typing yogurt failed"
if wait_for_text "Add food, yogurt from FatSecret" 15; then
  if ui_dump >/dev/null && grep -qF "Powered by fatsecret" "$DUMP_FILE"; then
    ok "the attribution line 'Powered by fatsecret' is in the tree"
  else
    bad "the attribution line is not in the tree for the fatsecret row"
  fi
  sleep 1
  shot_u110 SC-04 u110-picker-fatsecret
else
  bad "the fatsecret row never appeared for yogurt"
  ui_labels | cut -f1 | head -20 | sed 's/^/    label: /'
fi
tap_picker_close || bad "the picker did not close (walk 2)"
wait_picker_gone || true
sleep 1
if ui_dump >/dev/null && grep -qF "464 kcal" "$DUMP_FILE" && grep -qF "chicken-rice" "$DUMP_FILE"; then
  ok "walk 2 closed without a pick: the item is untouched (chicken-rice, 464 kcal)"
else
  bad "walk 2: the item changed after a close without a pick"
fi

# Walk 2b: a fresh picker (the seeded label again), the pick query.
tap_label "Search for this item" || bad "Search for this item did not tap (walk 2b)"
require_text "Search foods" 15
sleep 1
type_query "chicken" || bad "typing chicken failed"
if wait_for_text "$SERVER_ROW_LABEL" 15; then
  sleep 1
  shot_u110 SC-04 u110-picker-server-row
else
  bad "the grounded server row never appeared above the local rows"
  ui_labels | cut -f1 | head -20 | sed 's/^/    label: /'
  shot_u110 SC-04 u110-picker-no-server-row
fi

step "the pick: the server row replaces the nutrition, the grams stay, the kcal is recomputed"
# A tap can be lost on a freshly rendered list (the harness's lost-first-tap):
# the retry tap below is the recovery, require_text is the judge.
tap_label "$SERVER_ROW_LABEL" || true
if ! peek_text "528 kcal" 15; then
  tap_label_xy "$SERVER_ROW_LABEL" || true
  require_text "528 kcal" 20
fi
sleep 1
expect_grams "the pick kept the grams (320 in the tree)"
if ui_dump >/dev/null && grep -qF "Review needed" "$DUMP_FILE"; then
  bad "the item still reads Review needed after the pick"
else
  ok "the pick resolved the item (no 'Review needed' in the tree)"
fi
if ui_dump >/dev/null && grep -qF "chicken-rice" "$DUMP_FILE"; then
  bad "the old label is still in the tree after the pick"
else
  ok "the old label is gone from the tree"
fi
shot_u110 SC-04 u110-review-resolved
echo "  figures: before the pick the item read '464 kcal' at 320 g (dump of walk 1), after the pick '528 kcal' at 320 g"

# Walk 3: open "Add a missing item" and close it — the picked item untouched.
step "walk 3: the ghost row's picker closed without a pick leaves the picked item untouched"
tap_label "Add a missing item" || bad "Add a missing item did not tap"
require_text "Search foods" 15
sleep 1
tap_picker_close || bad "the picker did not close (walk 3)"
wait_picker_gone || true
sleep 1
if ui_dump >/dev/null && grep -qF "528 kcal" "$DUMP_FILE" && grep -qF "chicken" "$DUMP_FILE" && ! grep -qF "Chicken Breast" "$DUMP_FILE"; then
  ok "walk 3: the picked item is untouched (chicken, 528 kcal, one item)"
else
  bad "walk 3: the picked item changed after a close without a pick"
  ui_labels | cut -f1 | head -20 | sed 's/^/    label: /'
fi

step "put the Simulator back: terminate the app, light, contrast off"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
ok "increase_contrast after: $(xcrun simctl ui "$UDID" increase_contrast)"

finish
