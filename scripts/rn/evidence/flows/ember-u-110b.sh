#!/usr/bin/env bash
# Flow ember-u-110b — the U-110 amendment-2 evidence: the official fatsecret
# Web Badge (unmodified, byte-identical from the policy page) on every surface
# that shows fatsecret-grounded nutrition, plus the signed-out place.
#
# Phases:
#   A  the review card with the badge (light and dark) — scenario
#      200-fatsecret (the held-out fixture whose one item "greek-yogurt" at
#      200 g / 122 kcal carries source 'fatsecret')
#   B  the picker's server row with the badge — scenario 200-unresolved (the
#      seeded review), the row "Search for this item", the fixture food search
#      answering 'yogurt' with a fatsecret ground (as ember-u-110)
#   C  Settings, signed out (the demo persona): the badge row at the bottom of
#      the screen, always drawn — the policy's "at least one place accessible
#      without a user logging in"
#
# Rows (pictures, u110b-*):
#   SC-04  u110b-review-badge-light   the badge on the review card (light)
#   SC-04  u110b-review-badge-dark    the badge on the review card (dark —
#                                     the white variant)
#   SC-04  u110b-picker-badge         the badge under the picker's server row
#   PR-02  u110b-settings-badge       the badge row at the bottom of Settings
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# The AXValue of the search field; empty when it holds the placeholder.
query_value() {
  ui_dump >/dev/null || return 1
  local v
  v="$(jq -r '.. | objects | select(.AXLabel? == "Search foods") | (.AXValue // "")' "$DUMP_FILE" 2>/dev/null | head -1)"
  [ "$v" = "Search foods" ] && v=""
  printf '%s' "$v"
}

# The cursor lands where the field is tapped: the FAR RIGHT EDGE pins it to
# the end of the text, so the held backspace eats the tail.
tap_field_end() {
  local c
  ui_dump >/dev/null || return 1
  c="$(jq -r '[.. | objects | select(.AXLabel? == "Search foods") | .frame][0] | "\(.x + .width - 8) \(.y + .height / 2)"' "$DUMP_FILE" 2>/dev/null)" || return 1
  tap_xy "${c% *}" "${c#* }"
}

# Empty the field with a held backspace (HID keycode 42), then type the query.
type_query() {
  local text="$1" value i
  tap_field_end || { bad "the search field frame is not in the tree"; return 1; }
  sleep 1
  value="$(query_value)"
  if [ -n "$value" ]; then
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
  else
    bad "the field holds '${value:-<unreadable>}' instead of '$text'"
    return 1
  fi
}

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

shoot_to_review() {
  tap_label "Take photo" || tap_label_xy "Take photo" || return 1
  if ! wait_for_text "${1:-122 kcal}" 15; then
    tap_label "Take photo" || tap_label_xy "Take photo" || true
    wait_for_text "${1:-122 kcal}" 25 || return 1
  fi
}

# The badge attribution is in the tree when its identifier is.
expect_badge_in_tree() {
  if ui_dump >/dev/null && grep -qF "fatsecretAttribution" "$DUMP_FILE"; then
    ok "the fatsecret badge attribution is in the tree"
  else
    bad "the fatsecret badge attribution is not in the tree"
  fi
}

# Scroll a ScrollView towards its bottom for the screenshot (the tree holds
# off-screen elements; the picture needs them on screen).
scroll_to_bottom() {
  local i
  for i in 1 2 3 4; do
    axe swipe -x 200 -y 640 --to-x 200 --to-y 160 --udid "$UDID" >/dev/null 2>&1 || true
    sleep 1
  done
  ui_dump >/dev/null || true
}

# ---- Phase A: the review card with the badge (light, then dark) ------------

step "setup: the seeded Today, light, the fatsecret scenario"
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
app_open "Today" 150 --ccFixtureCapture --ccScanScenario 200-fatsecret

step "SC-04: the review card with the badge (light)"
open_scan_flow || bad "the capture screen did not mount (light phase)"
shoot_to_review "122 kcal" || bad "the shutter did not reach the review (light phase)"
sleep 1
if ui_dump >/dev/null && grep -qF "greek-yogurt" "$DUMP_FILE"; then
  ok "the fatsecret item is on the review"
else
  bad "the fatsecret item is not on the review"
fi
expect_badge_in_tree
shot SC-04 u110b-review-badge-light
step "SC-04: the same card in dark (the white badge variant)"
sim_appearance dark
sleep 3
expect_badge_in_tree
shot SC-04 u110b-review-badge-dark

# ---- Phase B: the picker's server row with the badge -----------------------

step "SC-04: the picker's server row with the badge"
sim_appearance light
sleep 2
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200-unresolved
open_scan_flow || bad "the capture screen did not mount (picker phase)"
shoot_to_review "Review needed" || bad "the shutter did not reach the review (picker phase)"
sleep 1
tap_label "Search for this item" || bad "Search for this item did not tap"
require_text "Search foods" 15
sleep 1
type_query "yogurt" || bad "typing yogurt failed"
if wait_for_text "Add food, yogurt from FatSecret" 15; then
  expect_badge_in_tree
  sleep 1
  shot SC-04 u110b-picker-badge
else
  bad "the fatsecret row never appeared for yogurt"
  ui_labels | cut -f1 | head -20 | sed 's/^/    label: /'
fi
# Close the picker without a pick.
ui_dump >/dev/null || true
if axe tap --id search.back --udid "$UDID" >/dev/null 2>&1; then
  ok "tap --id search.back"
else
  bad "the picker did not close"
fi

# ---- Phase C: Settings, signed out, the badge row at the bottom ------------

step "PR-02: Settings, signed out, the badge row at the bottom"
link "coachcal://settings" "" 20
require_text "Subscription" 25
sleep 2
if ui_dump >/dev/null && grep -qF "Nutrition information provided by fatsecret Platform API" "$DUMP_FILE"; then
  ok "the attribution label is in the Settings tree"
else
  bad "the attribution label is not in the Settings tree"
  ui_labels | cut -f1 | head -25 | sed 's/^/    label: /'
fi
scroll_to_bottom
if ui_dump >/dev/null && grep -qF "fatsecretAttribution" "$DUMP_FILE"; then
  ok "the fatsecret badge attribution is in the Settings tree"
else
  bad "the fatsecret badge attribution is not in the Settings tree"
fi
sleep 1
shot PR-02 u110b-settings-badge

step "put the Simulator back: terminate the app, light, contrast off"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
ok "increase_contrast after: $(xcrun simctl ui "$UDID" increase_contrast)"

finish
