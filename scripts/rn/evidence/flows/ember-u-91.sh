#!/usr/bin/env bash
# Flow ember-u-91 — the real HealthKit permission ask, then the console's Health line (parity PL-13; unit U-91).
#
# A fresh start walks onboarding to step 7, taps "Connect Apple Health" (the real JIT ask of
# PrivacyHealthScreen through HealthKitService.requestAuthorizationIfNeeded — steps only, asked
# only while undetermined), waits for the system HealthKit sheet, allows it (labels read from a
# live dump), advances past "Skip for now" to step 8, then opens coachcal://debug and reads the
# console's Health line (spike:health:state): authorized and a step count. The line also shows
# the stored burn-add-back flag the profile route binds (U-91's readBurnAddBack binding).
#
# Pictures: docs/rn-migration/evidence/PL-13/u-91-step7-before-ask.png, u-91-healthkit-sheet.png,
# u-91-step8-after-allow.png, u-91-debug-health-line.png.
#
# The system sheet is springboard UI; axe sees and taps it (the dev-client dialog of lib.sh's
# dismiss_open_dialog is the precedent). If the sheet cannot be driven, its picture is still
# taken and the limit is named — the run ends at the failed expectations quoted.
#
# Nothing is read from a fixed number of seconds alone: every step waits for the next screen's
# title or label. The accessibility labels of every screen go into the transcript.
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

EVID_FOLDER="PL-13"

# --- the tree (the 73e helpers, narrowed) -------------------------------------------------------

ui_nodes() {
  jq -r '.. | objects | select(.type != null and .frame != null) |
    "\(.AXLabel // "")\t\(.type)\t\(.frame.x)\t\(.frame.y)\t\(.frame.width)\t\(.frame.height)\t\(.AXValue // "")"' "$DUMP_FILE"
}

fresh_dump() {
  local i
  for i in 1 2 3; do
    ui_dump >/dev/null && return 0
    sleep 1
  done
  return 1
}

log_tree() {
  fresh_dump || { echo "  (no dump for the tree log: $1)"; return 1; }
  echo "  tree of $1:"
  ui_nodes | awk -F'\t' '$1 != "" || $2 == "Switch" {
    l = $1; if (length(l) > 90) l = substr(l, 1, 90) "…"
    printf "    [%s] \"%s\" x=%d y=%d w=%d h=%d value=%s\n", $2, l, $3, $4, $5, $6, $7 }'
}

# The bottom-most element matching the label regex (the connect BUTTON sits under the row that
# shares its label), "cx cy"; exit 1 when none matches.
center_re() {
  ui_nodes | awk -F'\t' -v re="$1" '
    $1 ~ re { if (!found || $4 + 0 >= by) { by = $4 + 0; cx = int($3 + $5 / 2); cy = int($4 + $6 / 2); found = 1 } }
    END { if (!found) exit 1; printf "%d %d\n", cx, cy }'
}

tap_re() {
  local c
  fresh_dump || { bad "ui_dump failed before tapping /$1/"; return 1; }
  c="$(center_re "$1")" || { bad "no element matches /$1/"; return 1; }
  if axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1; then
    ok "tap /$1/ at (${c% *}, ${c#* })"
    return 0
  fi
  bad "tap /$1/ at (${c% *}, ${c#* }) failed"
  return 1
}

has_text() {
  local text="$1" deadline="$((SECONDS + ${2:-8}))"
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- "$text" "$DUMP_FILE"; then return 0; fi
    sleep 1
  done
  return 1
}

advance() {
  local button="$1" next="$2"
  tap_re "^${button}\$" || return 1
  if has_text "$next" 8; then ok "the screen '$next' is up"; sleep 2; return 0; fi
  echo "  '$next' did not come — one retap of '$button'"
  tap_re "^${button}\$" || return 1
  wait_for_text "$next" 15 || return 1
  sleep 2
}

# --- the flow ------------------------------------------------------------------------------------

step "setup: the Simulator in light"
sim_boot
sim_appearance light

step "a fresh start lands on onboarding step 1"
app_open "Track calories with a photo" 120 --ccFreshStart
wait_for_text "Get started" 20 || true
sleep 2
log_tree "step 1"

step "step 1 to 7 (Get started, then Continue over the five fields)"
advance "Get started" "What's your goal?"
advance "Continue" "About you"
advance "Continue" "Your target"
advance "Continue" "Lifestyle"
advance "Continue" "Your projection"
advance "Continue" "Privacy & Health"
log_tree "step 7 before the ask"
sleep 1.5
shot "$EVID_FOLDER" "u-91-step7-before-ask"

step "the real JIT ask: Connect Apple Health brings the system HealthKit sheet"
tap_re "^Connect Apple Health\$" || true
if has_text "Don't Allow" 20; then
  ok "the system HealthKit sheet is up"
else
  bad "the system HealthKit sheet did not come after the connect tap"
fi
log_tree "the system sheet (labels read from the live dump)"
sleep 1.5
shot "$EVID_FOLDER" "u-91-healthkit-sheet"

step "allow the ask (never the Don't Allow button)"
if tap_re "^Allow All\$"; then
  :
elif tap_re "^Allow\$"; then
  :
else
  bad "the sheet's Allow button did not match a label of the live dump"
fi
if has_text "Privacy & Health" 15; then
  ok "the sheet closed, the app is back on step 7"
else
  bad "the app did not come back after the allow tap"
fi

step "step 7 to 8 (Skip for now)"
advance "Skip for now" "Creating your plan"
log_tree "step 8 after the granted ask"
sleep 1.5
shot "$EVID_FOLDER" "u-91-step8-after-allow"

step "the console's Health line reads authorized and a step count"
link "coachcal://debug" "Debug console" 25
if has_text "burn add-back" 20; then
  line="$(ui_nodes | awk -F'\t' '$1 ~ /burn add-back/ { print $1; exit }')"
  echo "  Health line: $line"
  case "$line" in
    "authorized · steps "*) ok "the Health line reads authorized with a step count" ;;
    *) bad "the Health line is not 'authorized · steps <n>': [$line]" ;;
  esac
else
  bad "the console's Health line did not come up"
fi
sleep 1.5
shot "$EVID_FOLDER" "u-91-debug-health-line"

step "put the Simulator back: light"
sim_appearance light

finish
