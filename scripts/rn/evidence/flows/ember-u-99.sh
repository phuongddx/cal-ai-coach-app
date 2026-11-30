#!/usr/bin/env bash
# Flow ember-u-99 — the U-99 evidence (DB-05: the goal wheel under a real drag):
# the Edit goal sheet opens on the seeded persona (74 kg); the three visible wheel rows and
# the row height are read from THIS run's dump (never a coordinate of an earlier run), then
# up to three real drags through `axe drag` — the explicit-touch-move command, not the swipe
# the probe of 2026-11-29 tried (36/40/72/110 pt at 0.25/0.5/0.8/1.2 s, frames unchanged,
# findings U-87): (a) about 600 ms, (b) about 1200 ms, (c) a fling of about 150 ms — each
# from the selected row's centre to the row above's centre (one 36 pt snap interval, up).
# After every variant the dump is read again: the value line (the wheel-value Text, the
# first bare "<n> kg" label in tree order) and the three visible rows go into the
# transcript, and the first variant whose value line leaves the opening value wins.
# The save path: picture of the dragged sheet, Save goal, the Profile row reads the dragged
# value, picture, one plain relaunch, the row again — the same value after the relaunch is
# the proof the goal weight stored. When no variant moves the wheel the flow ends with one
# FAIL that prints the three variants, and DB-05 stays partial with the limit restated in
# findings/U-99.md. No app code in this unit: a wheel that ignores real touches on the
# Simulator is a finding for the owner.
#
# Screenshots: docs/rn-migration/evidence/DB-05/u99-goal-wheel-dragged.png,
#              docs/rn-migration/evidence/DB-05/u99-goal-weight-row-after-drag.png.
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots over 700 KB, so the
# flow resamples an oversized shot right after the capture (ember-u-87's helper).
shot_u99() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    ok "resampled $path (700 KB rule of side-by-side.mjs)"
  fi
}

# A tab switch with the flow-02 retry (a tap right after a launch can be lost on a loaded runner).
open_tab() { # <tab> <marker>
  local tab="$1" marker="$2"
  tap_label_xy "$tab" RadioButton || return 1
  sleep 1.5
  if _wait_title "$marker" 10; then return 0; fi
  echo "  note: '$marker' not on screen after the first tap — tapping '$tab' again"
  tap_label_xy "$tab" RadioButton || true
  expect_title "$marker" 10
}

# --- the wheel in the last dump -------------------------------------------------------------------

# Every bare "<n> kg" element of the dump as "label x y w h", sorted by y (tree order is
# lost here on purpose: the reads below reason about the viewport band).
kg_entries() {
  jq -r '.. | objects | select((.AXLabel // "") | test("^[0-9]+ kg$")) |
    "\(.AXLabel)\t\(.frame.x)\t\(.frame.y)\t\(.frame.width)\t\(.frame.height)"' "$DUMP_FILE" 2>/dev/null \
    | sort -t"$(printf '\t')" -k3,3n
}

# The wheel's value line: the first bare "<n> kg" label in TREE order — the wheel-value Text
# sits before the ScrollView rows in the tree (ember-u-87's wheel_value).
wheel_value_line() {
  ui_labels | awk -F'\t' '$1 ~ /^[0-9]+ kg$/ {print $1; exit}'
}

# The Profile row helper of ember-u-87: what the Goal weight row really holds, at FAIL.
goal_weight_row() { ui_labels 2>/dev/null | awk -F'\t' '$1 ~ /^Goal weight,/ {print "    row: " $0}' | head -3; }

# One drag variant: from the selected row's centre to the row above's centre. <dur> in
# seconds; the fling passes fewer steps so the same 36 pt travel carries velocity.
wheel_drag() { # <x> <y1> <y2> <dur> <steps>
  axe drag --start-x "$1" --start-y "$2" --end-x "$1" --end-y "$3" \
    --duration "$4" --steps "$5" --udid "$UDID" >/dev/null 2>&1 \
    && { echo "  drag: ($1, $2) -> ($1, $3) in $4 s, $5 steps"; return 0; } \
    || { bad "axe drag failed ($1, $2) -> ($1, $3) in $4 s"; return 1; }
}

# --- the flow ------------------------------------------------------------------------------------

sim_boot
sim_appearance light

step "DB-05: the Edit goal sheet on the seeded persona (74 kg)"
# A clean start: a previous session may have left the Edit goal sheet open over the tab bar.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sleep 1
app_open "Today" 120
open_tab "Profile" "PLAN" || bad "the Profile tab did not open"
if ! wait_for_text "Goal weight, 74 kg" 15; then
  bad "the Profile row does not read Goal weight, 74 kg — the seeded persona is not on this store"
  goal_weight_row
  finish
fi
ok "Profile before the edit: the Goal weight row reads 74 kg"
tap_label_xy "Goal weight, 74 kg" || { bad "the Goal weight row was not tappable"; finish; }
wait_for_text "Edit goal" 15 || { bad "the Edit goal sheet did not open"; finish; }
sleep 1.5

step "the wheel's rows and the row height, read from this run's dump"
ui_dump >/dev/null || { bad "ui_dump failed before the wheel reads"; finish; }
GV_BEFORE=74
GV_ABOVE=$((GV_BEFORE - 1))
VALUE_BEFORE="$(wheel_value_line || true)"
ok "the sheet's value line before any drag: ${VALUE_BEFORE:-not readable}"
if [ "$VALUE_BEFORE" != "$GV_BEFORE kg" ]; then
  bad "the value line does not read $GV_BEFORE kg (${VALUE_BEFORE:-none}) — the sheet did not open on the stored selection"
  finish
fi
# The value line's own frame: the first bare-kg label in tree order, read with its y.
VAL_Y="$(ui_labels | awk -F'\t' '$1 ~ /^[0-9]+ kg$/ {print $4; exit}')"
ok "the value line frame: y=${VAL_Y:-unreadable}"
# The selected row: the "$GV_BEFORE kg" element of a ROW — the wheel rows are narrow texts
# (about 42 pt in the dump of 2026-12-01) while the value line Text stretches the card
# (336 pt), so the width excludes the value line regardless of the tree order.
# IFS is tab-only around the split: the label itself carries a space ("74 kg"), so the
# default whitespace split shifts every field by one (the bug the 05:00 runs printed).
IFS=$'\t' read -r SEL_LABEL SEL_X SEL_Y SEL_W SEL_H <<<"$(kg_entries | awk -F'\t' -v v="$VALUE_BEFORE" \
  '$1 == v && $4 < 100 {print; exit}' | head -1)"
if [ -z "${SEL_LABEL:-}" ]; then
  bad "no $GV_BEFORE kg row under the value line in the tree"
  kg_entries | head -8 | sed 's/^/    /'
  finish
fi
# The row above: the "$GV_ABOVE kg" element one interval above the selected row (arithmetic
# on both sides: the gap is one 36 pt row, tolerated 20-60 for the fractional frames).
IFS=$'\t' read -r ABV_LABEL ABV_X ABV_Y ABV_W ABV_H <<<"$(kg_entries | awk -F'\t' -v l="$GV_ABOVE kg" -v sy="$SEL_Y" \
  '$1 == l && (sy - ($3 + 0)) > 20 && (sy - ($3 + 0)) < 60 {print; exit}' | head -1)"
if [ -z "${ABV_LABEL:-}" ]; then
  bad "no $GV_ABOVE kg row directly above the selected row in the tree"
  cp "$DUMP_FILE" "$TMP_DIR/ui-dump-at-reads.json" 2>/dev/null || true
  echo "    selected read: [$SEL_LABEL|$SEL_X|$SEL_Y|$SEL_W|$SEL_H]"
  kg_entries | awk -F'\t' '$1 == "73 kg" || $1 == "74 kg" {printf "    %s\t%s\t%s\t%s\t%s\n", $1, $2, $3, $4, $5}' | head -8
  finish
fi
ok "wheel rows from the dump (label x y w h):"
kg_entries | awk -F'\t' -v sy="$SEL_Y" '($3 >= sy - 60) && ($3 <= sy + 60) {printf "    %s\t%s\t%s\t%s\t%s\n", $1, $2, $3, $4, $5}'
ok "selected row: $SEL_LABEL at y=$SEL_Y h=$SEL_H; row above: $ABV_LABEL at y=$ABV_Y h=$ABV_H; value line at y=$VAL_Y"
ROW_H="$SEL_H"
SEL_CX="$(awk -v x="$SEL_X" -v w="$SEL_W" 'BEGIN {printf "%d", x + w / 2}')"
SEL_CY="$(awk -v y="$SEL_Y" -v h="$SEL_H" 'BEGIN {printf "%d", y + h / 2}')"
ABV_CY="$(awk -v y="$ABV_Y" -v h="$ABV_H" 'BEGIN {printf "%d", y + h / 2}')"
ok "drag plan: ($SEL_CX, $SEL_CY) -> ($SEL_CX, $ABV_CY), one row of the snap interval"

step "the drag variants (axe drag, selected row centre -> row above centre)"
GV_AFTER=""
attempt() { # <name> <dur> <steps>
  local name="$1" dur="$2" steps="$3" value rows
  echo "--- variant $name: ${dur} s ---"
  wheel_drag "$SEL_CX" "$SEL_CY" "$ABV_CY" "$dur" "$steps" || return 1
  sleep 2   # the snap animation and the momentum end must settle before the read
  ui_dump >/dev/null || { bad "ui_dump failed after variant $name"; return 1; }
  value="$(wheel_value_line || true)"
  rows="$(kg_entries | awk -F'\t' -v sy="$SEL_Y" '($3 >= sy - 60) && ($3 <= sy + 60) {printf "%s@%s ", $1, int($3)}')"
  echo "  after $name: value line ${value:-not readable}; rows in the band: ${rows:-none}"
  if [ -n "$value" ] && [ "$value" != "$VALUE_BEFORE" ]; then
    GV_AFTER="${value%% kg}"
    ok "variant $name moved the wheel: $VALUE_BEFORE -> $value"
    return 0
  fi
  echo "  variant $name left the value line at $VALUE_BEFORE"
  return 1
}
if attempt "a-slow-600ms" 0.6 60; then :
elif attempt "b-slower-1200ms" 1.2 60; then :
elif attempt "c-fling-150ms" 0.15 20; then :
else
  bad "no drag variant moved the goal wheel — (a) 600 ms, (b) 1200 ms, (c) 150 ms fling, all from ($SEL_CX, $SEL_CY) to ($SEL_CX, $ABV_CY); the value line kept $VALUE_BEFORE and the row frames of every dump are in this transcript"
  finish
fi

step "DB-05: the dragged sheet, Save goal, the Profile row, the relaunch"
ok "the wheel landed on $GV_AFTER kg (was $GV_BEFORE kg)"
sleep 1
shot_u99 DB-05 u99-goal-wheel-dragged
tap_label_xy "Save goal" Button || { bad "no Button labeled 'Save goal' in the tree"; finish; }
sleep 2
if wait_for_text "Goal weight, $GV_AFTER kg" 45; then
  ok "DB-05 after the save: the Profile row reads Goal weight, $GV_AFTER kg (the dragged value)"
else
  bad "the Profile row does not read Goal weight, $GV_AFTER kg after the save"
  goal_weight_row
fi
sleep 1
shot_u99 DB-05 u99-goal-weight-row-after-drag
app_relaunch "Today" 60
open_tab "Profile" "PLAN" || bad "the Profile tab did not open after the relaunch"
if wait_for_text "Goal weight, $GV_AFTER kg" 45; then
  ok "DB-05 after the relaunch: Profile still reads Goal weight, $GV_AFTER kg — the dragged value stored"
else
  bad "the dragged goal weight did not survive the relaunch"
  goal_weight_row
fi

finish
