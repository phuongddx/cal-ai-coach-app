#!/usr/bin/env bash
# Flow ember-u-96 — the U-96 evidence, one machine session, three gaps:
#   OB-01  the root gate re-checked on the machine: a fresh install opened plain lands on
#          onboarding step 1 and a plain relaunch stays there (no target); after
#          --ccSeedNoTargets plus the seed link (a target exists) a plain relaunch lands on
#          Today. Pictures OB-01/u96-gate-relaunch-fresh.png and -seeded.png. The four gate
#          lines of rootGate.ts and the rule each exercises are named in findings/U-96.md.
#   PL-08  Profile, Settings and Billing with ED-Safe on (launch --ccEDSafe after the seed):
#          pictures PL-08/u96-profile-edsafe.png, -settings-edsafe.png, -billing-edsafe.png;
#          every dump must hold no kcal string (the control dump on the plain profile first
#          proves the assertion can fail: the kcal stat is there without ED-Safe).
#   PG-02  the weight log sheet on the seeded persona with the wheel standing on the current
#          weight (82.4 kg: the row 82.3 kg above it, 82.5 kg below it, the value line
#          82.4 kg) — the recapture the U-89 fix (PR 97) waited for. Picture
#          PG-02/u96-weight-log-wheel.png. If the wheel is not on 82.4 kg that is a defect of
#          the U-89 fix: the flow records the dump and fails the expectation — no redesign.
#
# Data: a fresh install (OB-01 needs the empty store), the seed the way flow 01 does it
# (--ccSeedNoTargets, coachcal:///?seed=1, then coachcal://debug?action=seed), everything
# after runs on that seeded persona. Captured under /tmp/coachcal-rn-sim.lock (brief U-72m).
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots over 700 KB,
# so an oversized shot is resampled right after the capture.
shot_u96() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    ok "resampled $path (700 KB rule of side-by-side.mjs)"
  fi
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

# no kcal string in the dump: ED-safe hides the calorie framing whole (EdSafeCollapse renders
# null), and none of the three screens carries a kcal word outside a collapsed branch. The
# words "calorie counts"/"calories" of the wellbeing copy are prose, not a kcal figure, and
# stay allowed — the check is on the unit "kcal" in any case.
no_kcal_in_dump() { # <name>
  local name="$1"
  ui_dump >/dev/null || { bad "ui_dump failed on $name"; return 1; }
  cp "$DUMP_FILE" "$EV_DIR/PL-08/ui-dump-$name.json" 2>/dev/null || true
  if grep -qi "kcal" "$DUMP_FILE"; then
    bad "$name holds a kcal string under ED-Safe"
    return 1
  fi
  ok "$name holds no kcal string under ED-Safe"
}

# The gate chose onboarding on a fresh install: the step-1 title is up (already waited), the
# Debug console is not (the U-81 defect class) and the tab bar is not in the tree.
gate_shows_onboarding() {
  ui_dump >/dev/null || { bad "ui_dump failed on the fresh gate dump"; return 1; }
  cp "$DUMP_FILE" "$EV_DIR/OB-01/ui-dump-gate-fresh.json" 2>/dev/null || true
  if grep -qF "Debug console" "$DUMP_FILE"; then
    bad "the Debug console is on screen of a fresh install"
  else
    ok "no Debug console on a fresh install"
  fi
  if ui_labels | awk -F'\t' '$2 == "RadioButton" {f = 1} END {exit !f}'; then
    bad "the tab bar is in the tree of the fresh install (the gate did not choose onboarding)"
  else
    ok "no tab bar in the tree: the gate chose onboarding"
  fi
}

# The gate chose the shell after the seeded relaunch: a tab RadioButton is in the tree.
gate_shows_shell() {
  ui_dump >/dev/null || { bad "ui_dump failed on the seeded gate dump"; return 1; }
  cp "$DUMP_FILE" "$EV_DIR/OB-01/ui-dump-gate-seeded.json" 2>/dev/null || true
  if ui_labels | awk -F'\t' '$2 == "RadioButton" && $1 == "Today" {f = 1} END {exit !f}'; then
    ok "the tab bar is in the tree: the gate chose the shell"
  else
    bad "no tab RadioButton 'Today' after the seeded relaunch (the gate did not choose the shell)"
  fi
}

# The wheel stands on the current weight: the dump holds the rows 82.3 / 82.4 / 82.5 kg with
# 82.4 between the other two (the selected row is the middle of the three visible rows), and
# the value line reads 82.4 kg.
wheel_at_current() {
  ui_dump >/dev/null || { bad "ui_dump failed before the wheel check"; return 1; }
  cp "$DUMP_FILE" "$EV_DIR/PG-02/ui-dump-weight-log-sheet.json" 2>/dev/null || true
  echo "  wheel rows in the dump (label | y):"
  ui_labels | awk -F'\t' '$1 ~ /^[0-9]+\.[0-9] kg$/ {printf "    %s | y=%s\n", $1, $4}'
  read -r up sel dn <<<"$(ui_labels | awk -F'\t' '
    $1 == "82.3 kg" {up = $4}
    $1 == "82.5 kg" {dn = $4}
    $1 == "82.4 kg" {sel = $4}
    END {printf "%d %d %d", up + 0, sel + 0, dn + 0}')"
  if [ "$up" -gt 0 ] && [ "$sel" -gt "$up" ] && [ "$dn" -gt "$sel" ]; then
    ok "the wheel stands on 82.4 kg (82.3 at y=$up above, 82.4 at y=$sel, 82.5 at y=$dn below)"
    return 0
  fi
  bad "the wheel is not on 82.4 kg (82.3 y=$up, 82.4 y=$sel, 82.5 y=$dn) — a defect of the U-89 fix"
  return 1
}

# --- 0. the device -------------------------------------------------------------------------------

sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true

# --- 1. OB-01 part a: a fresh install opened plain lands on onboarding, a plain relaunch stays ---

app_install_fresh
app_open "Track calories with a photo" 180   # the first launch builds the Metro bundle
wait_for_text "Get started" 15 || true
gate_shows_onboarding || true
shot_u96 OB-01 u96-gate-first-launch-fresh || true

step "OB-01: the plain relaunch of the fresh install stays on onboarding (no target)"
app_relaunch "Track calories with a photo" 120
gate_shows_onboarding || true
shot_u96 OB-01 u96-gate-relaunch-fresh || true

# --- 2. OB-01 part b: --ccSeedNoTargets (the shell without a target), the seed, then Today -------

step "OB-01: launch --ccSeedNoTargets: the shell without a target (onboarding pending)"
app_open "Today" 120 --ccSeedNoTargets
link "coachcal:///?seed=1" "Today" 25
wait_for_text "Spaghetti Bolognese" 30 || bad "the demo persona was not seeded"
link "coachcal://debug?action=seed" "Debug console" 25 || true
sleep 2   # let the action finish
link "coachcal:///" "Today" 20 || true
ensure_on_screen "Chicken rice bowl" || bad "the seeded Chicken rice bowl is not on Today"

step "OB-01: the plain relaunch with a stored target lands on Today"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sleep 1
app_open "Today" 90
gate_shows_shell || true
shot_u96 OB-01 u96-gate-relaunch-seeded || true

# --- 3. the control: the plain profile holds the kcal stat (the assertion can fail) ---------------

step "control: the profile without ED-Safe shows the kcal framing"
link "coachcal://profile" "" 20
wait_for_text "Goal weight" 30 || bad "the profile did not open"
sleep 2
ui_dump >/dev/null || { bad "ui_dump failed on the plain profile"; }
if [ -s "$DUMP_FILE" ] && grep -qi "kcal" "$DUMP_FILE"; then
  ok "control: the plain profile holds the kcal stat"
else
  bad "control failed: the plain profile holds no kcal string — the ED-Safe checks would prove nothing"
fi
link "coachcal:///" "Today" 20 || true

# --- 4. PL-08: Profile, Settings, Billing with ED-Safe on — no kcal in any dump -------------------

step "PL-08: launch --ccEDSafe over the seeded persona"
app_open "Today" 120 --ccEDSafe

step "PL-08: the profile under ED-Safe"
link "coachcal://profile" "" 20
wait_for_text "Goal weight" 30 || bad "the profile did not open under ED-Safe"
sleep 2
if ui_dump >/dev/null && grep -qF "kg now" "$DUMP_FILE"; then
  ok "the weight stat stays under ED-Safe (the screen is really the profile)"
else
  bad "the weight stat is missing under ED-Safe (the profile may not have rendered)"
fi
no_kcal_in_dump profile || true
shot_u96 PL-08 u96-profile-edsafe || true

step "PL-08: the settings under ED-Safe"
link "coachcal://settings" "" 20
wait_for_text "Plans are not available in this build." 30 || bad "settings did not open under ED-Safe"
sleep 2
no_kcal_in_dump settings || true
shot_u96 PL-08 u96-settings-edsafe || true

step "PL-08: billing (the plans paywall) under ED-Safe"
link "coachcal://plans" "" 20 || true
wait_for_text "Prices didn't load" 30 || bad "the paywall never reached the failed state under ED-Safe"
sleep 2
no_kcal_in_dump billing || true
shot_u96 PL-08 u96-billing-edsafe || true
tap_row "Close" || true

step "PL-08: relaunch plain to clear --ccEDSafe"
app_relaunch "Today" 90

# --- 5. PG-02: the weight log wheel on the current weight -----------------------------------------

step "PG-02: open the weight log sheet on the seeded persona"
link "coachcal://progress" "" 20 || true
wait_for_text "Weight trend" 30 || bad "the Progress tab did not open"
sleep 2
tap_label_xy "Log weight" || tap_label "Log weight" || bad "the Log weight chip did not tap"
sheet_open=1
for i in 1 2 3 4 5 6 7 8 9 10; do
  if ui_dump >/dev/null && grep -qF "Close" "$DUMP_FILE"; then sheet_open=0; break; fi
  sleep 1
done
if [ "$sheet_open" -eq 0 ]; then
  sleep 1.5   # the wheel scrolls to its selection once the content has a size (U-89)
  wheel_at_current || true
  shot_u96 PG-02 u96-weight-log-wheel || true
  tap_label_xy "Close" || tap_label "Close" || true
  sleep 1.5
  if ui_dump >/dev/null && grep -qF "Close" "$DUMP_FILE"; then
    bad "the weight log sheet did not close"
  else
    ok "the weight log sheet closed"
  fi
else
  bad "the weight log sheet did not present (no Close button in the tree)"
  ui_dump >/dev/null && cp "$DUMP_FILE" "$EV_DIR/PG-02/ui-dump-weight-log-sheet.json" 2>/dev/null || true
  shot_u96 PG-02 u96-weight-log-wheel || true
fi

# --- 6. put the Simulator back --------------------------------------------------------------------

step "put the Simulator back: light, contrast off, the app terminated"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true

finish
