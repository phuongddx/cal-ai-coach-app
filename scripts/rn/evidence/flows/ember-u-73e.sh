#!/usr/bin/env bash
# Flow ember-u-73e — the evidence of the nine onboarding steps on the Simulator (parity OB-01 to OB-10, unit U-73e).
#
# Three walks of the nine steps, each from a wiped store, "Get started" to the plan:
#   walk 1, light      rows 20 to 28   + High Contrast of step 1, the clamp on blur (250 -> 220, 9 -> 120),
#                                        the three paces of step 4, step 8 captured before the tap
#   walk 2, dark       rows 47 to 55   (appearance dark before the walk)
#   walk 3, light      launched with --ccFreshStart --ccEDSafe: step 7 with the toggle on, step 8 and
#                      the reveal with ED-Safe on; "Continue" at the end leaves the app past onboarding
#                      with the persona of the walk. It recaptures no plain picture (run 46220838364
#                      overwrote walk 1's light pictures) and adds only the three ed-safe-on pictures.
#
# The clamp proof's blur (corrected after runs 46220838364 and 46233344688): the app clamps in the
# onBlur of the field (BodyMetricsScreen.tsx heightBlur), and onBlur fires only when focus leaves the
# field. Tapping the Female chip moves no focus (a Pressable never takes it from a TextInput on iOS:
# the picture of run 46233344688 shows the height field still ringed in orange and holding 250), and
# the Simulator draws no software keyboard under a hardware keyboard, so there is no return key. The
# flow moves focus the way a user does: it taps the next field, "Current weight". After the proof the
# height goes back to 165, the default, so all three walks carry the same persona and steps 8/9 show
# the same numbers in light and dark.
#
# Pictures: one folder, docs/rn-migration/evidence/OB-01/, a name that carries the parity row of the screen:
#   OB-02 step 1 · OB-04 step 2 · OB-06 step 3 · OB-07 step 4 · OB-05 step 5 · OB-10 step 6 · OB-03 step 7
#   OB-08 step 8 · OB-09 step 9 (OB-01 is the flow: the nine pictures in order).
#   e.g. OB-02-step1-light.png, OB-09-step9-dark.png, OB-09-step9-ed-safe-on.png
#
# What the harness cannot do (findings U-74 section 12, U-77ce): `axe tap --id` never matches (tap by label, or by the
# centre of the frame in a fresh dump); `axe type` drops characters into a controlled input. The numeric fields take the
# digits as hardware-keyboard HID keys (the way U-77ce filled the code cells), verified by the field's value in the dump;
# the paste route (axe clipboard copy + the Paste callout) is the fallback. Dumps stay at least a second apart.
#
# Nothing is read from a fixed number of seconds alone: every step waits for the title of the next screen. The
# accessibility labels of every screen go into the transcript, so a run that fails says what the tree held.
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# The parity row of each step's screen (index = step number).
ROWID=(x OB-02 OB-04 OB-06 OB-07 OB-05 OB-10 OB-03 OB-08 OB-09)
EVID_FOLDER="OB-01"

# --- the tree -----------------------------------------------------------------------------------

# "label<TAB>type<TAB>x<TAB>y<TAB>w<TAB>h<TAB>value" of every typed element of the last dump (label may be empty).
ui_nodes() {
  jq -r '.. | objects | select(.type != null and .frame != null) |
    "\(.AXLabel // "")\t\(.type)\t\(.frame.x)\t\(.frame.y)\t\(.frame.width)\t\(.frame.height)\t\(.AXValue // "")"' "$DUMP_FILE"
}

# Fresh dump (up to 3 tries), quiet.
fresh_dump() {
  local i
  for i in 1 2 3; do
    ui_dump >/dev/null && return 0
    sleep 1
  done
  return 1
}

# The labels of the screen, into the transcript (diagnosis for the next run).
log_tree() {
  fresh_dump || { echo "  (no dump for the tree log: $1)"; return 1; }
  echo "  tree of $1:"
  ui_nodes | awk -F'\t' '$1 != "" || $2 == "Switch" || $2 == "TextField" {
    l = $1; if (length(l) > 90) l = substr(l, 1, 90) "…"
    printf "    [%s] \"%s\" x=%d y=%d w=%d h=%d value=%s\n", $2, l, $3, $4, $5, $6, $7 }'
}

# center_re <label regex> [type]: "cx cy" of the matching element with the largest y (the bottom-most: a pinned CTA
# sits under any text that shares its words). Exit 1 when none matches.
center_re() {
  ui_nodes | awk -F'\t' -v re="$1" -v ty="${2:-}" '
    (ty == "" || $2 == ty) && $1 ~ re { if (!found || $4 + 0 >= by) { by = $4 + 0; cx = int($3 + $5 / 2); cy = int($4 + $6 / 2); found = 1 } }
    END { if (!found) exit 1; printf "%d %d\n", cx, cy }'
}

# tap_re <label regex> [type]: tap the centre of the element of a fresh dump (a tap with y under about 62 is eaten by
# the status bar: the centre of every element tapped here sits lower).
tap_re() {
  local c
  fresh_dump || { bad "ui_dump failed before tapping /$1/"; return 1; }
  c="$(center_re "$1" "${2:-}")" || { bad "no element matches /$1/${2:+ ($2)}"; return 1; }
  if axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1; then
    ok "tap /$1/ at (${c% *}, ${c#* })"
    return 0
  fi
  bad "tap /$1/ at (${c% *}, ${c#* }) failed"
  return 1
}

# has_text <text> <seconds>: quiet wait (no FAIL on timeout).
has_text() {
  local text="$1" deadline="$((SECONDS + ${2:-8}))"
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- "$text" "$DUMP_FILE"; then return 0; fi
    sleep 1
  done
  return 1
}

# advance <button label> <title of the next screen>: tap the button, wait for the next title; one retap when it
# did not come (a tap right after a transition can be eaten); the second wait is the one that FAILs.
advance() {
  local button="$1" next="$2"
  tap_re "^${button}\$" || return 1
  if has_text "$next" 8; then ok "the screen '$next' is up"; sleep 2; return 0; fi
  echo "  '$next' did not come — one retap of '$button'"
  tap_re "^${button}\$" || return 1
  wait_for_text "$next" 15 || return 1
  sleep 2
}

# --- the pictures -----------------------------------------------------------------------------------

# One shot of a row: folder OB-01, a name that carries the row. The rows page refuses a picture over 700 KB, so an
# oversized one is resampled right after the capture (lib.sh keeps only the 2 MB rule of the parity files).
shot_ob() {
  local name="$1" path size
  shot "$EVID_FOLDER" "$name" || return 1
  path="$EV_DIR/$EVID_FOLDER/$name.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  fi
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 700 "$path" >/dev/null 2>&1 || true
    size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  fi
  echo "  final size: $((size / 1024)) KB ($name)"
}

# step_shot <step number> <suffix>: the picture of the screen of a step, once its animation has settled.
step_shot() {
  sleep 1.5
  shot_ob "${ROWID[$1]}-step$1-$2"
}

# --- fields -----------------------------------------------------------------------------------------

# field_value <label regex>: the value of the text field in a fresh dump.
field_value() {
  fresh_dump || return 1
  ui_nodes | awk -F'\t' -v re="$1" '$2 == "TextField" && $1 ~ re { print $7; exit }'
}

# hid_key <digit>: the HID usage of a digit key (30..38 are 1..9, 39 is 0).
hid_key() {
  case "$1" in
    0) echo 39 ;; 1) echo 30 ;; 2) echo 31 ;; 3) echo 32 ;; 4) echo 33 ;;
    5) echo 34 ;; 6) echo 35 ;; 7) echo 36 ;; 8) echo 37 ;; 9) echo 38 ;;
    *) return 1 ;;
  esac
}

# clear_focused: forward-delete and backspace enough times to empty a field of up to seven characters, wherever the
# caret stands (HID 76 is forward delete, 42 is backspace).
clear_focused() {
  local i
  for i in 1 2 3 4 5 6 7; do axe key 76 --udid "$UDID" >/dev/null 2>&1 || true; sleep 0.1; done
  for i in 1 2 3 4 5 6 7; do axe key 42 --udid "$UDID" >/dev/null 2>&1 || true; sleep 0.1; done
}

# tap_paste_callout: the system "Paste" bubble over the focused field: a GenericElement the label tap does not reach,
# tapped by the coordinates of a fresh dump (findings U-77ce). 1 when it is not there.
tap_paste_callout() {
  local c
  fresh_dump || return 1
  c="$(ui_labels | awk -F'\t' '$1 == "Paste" && $2 == "GenericElement" { printf "%d %d", $3 + $5 / 2, $4 + $6 / 2; found = 1; exit } END { if (!found) exit 1 }')" || return 1
  axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || return 1
  sleep 1.5
}

# set_field <field label regex> <digits>: put the digits into a typed field, verified by the field's value.
# Route 1: HID keys after a tap and a clear. Route 2 (when the value is wrong): clear, then paste.
set_field() {
  local re="$1" digits="$2" c i key got
  fresh_dump || { bad "no dump before filling /$re/"; return 1; }
  c="$(center_re "$re" TextField)" || { bad "no text field matches /$re/"; return 1; }
  axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || { bad "the tap on the field /$re/ failed"; return 1; }
  sleep 1.5
  clear_focused
  for ((i = 0; i < ${#digits}; i++)); do
    key="$(hid_key "${digits:$i:1}")" || { bad "not a digit: ${digits:$i:1}"; return 1; }
    axe key "$key" --udid "$UDID" >/dev/null 2>&1 || { bad "axe key failed for ${digits:$i:1}"; return 1; }
    sleep 0.4
  done
  sleep 1
  got="$(field_value "$re")"
  if [ "$got" = "$digits" ]; then ok "field /$re/ holds $digits (HID keys)"; return 0; fi
  echo "  HID keys left [$got] in /$re/, wanted [$digits] — the paste route"
  clear_focused
  printf '%s' "$digits" | axe clipboard copy --stdin --udid "$UDID" || { bad "clipboard copy failed"; return 1; }
  fresh_dump && c="$(center_re "$re" TextField)" || { bad "the field /$re/ left the tree"; return 1; }
  axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || true
  sleep 1.5
  tap_paste_callout || {
    axe tap -x "${c% *}" -y "${c#* }" --hold 1 --udid "$UDID" >/dev/null 2>&1 || true
    sleep 1.5
    tap_paste_callout || { bad "the Paste callout did not appear for /$re/"; return 1; }
  }
  got="$(field_value "$re")"
  if [ "$got" = "$digits" ]; then ok "field /$re/ holds $digits (paste)"; return 0; fi
  bad "field /$re/ holds [$got], wanted [$digits]"
  return 1
}

# blur_by_moving_focus <text field label regex>: leave the focused field by tapping another text field, which
# takes the focus and so fires the onBlur of the first. A tap on a chip or on a Text moves no focus (run
# 46233344688: the height field kept its focus ring and its 250 after a tap on the Female chip).
blur_by_moving_focus() {
  tap_re "$1" TextField || return 1
  sleep 1.5
}

# scroll_to_diet_chips: the diet chips sit under the pinned "Continue" until the content is scrolled (U-73g, row
# OB-05: the picture of run 46253806874 showed only the "Diet style (optional)" label). Swipe the content up (the
# swipe starts above the CTA, so it never lands on it) until the bottom of the "Keto" chip sits above the top of the
# CTA in a fresh dump; up to 6 swipes. 1 when the chips never cleared the CTA.
scroll_to_diet_chips() {
  local i keto cta ky kh cy
  for i in 1 2 3 4 5 6; do
    fresh_dump || return 1
    keto="$(ui_nodes | awk -F'\t' '$2 == "Button" && $1 == "Keto" { print $4 " " $6; exit }')"
    cta="$(ui_nodes | awk -F'\t' '$2 == "Button" && $1 == "Continue" { print $4; exit }')"
    if [ -n "$keto" ] && [ -n "$cta" ]; then
      ky="${keto% *}"; kh="${keto#* }"; cy="$cta"
      if awk -v b="$((${ky%.*} + ${kh%.*}))" -v c="${cy%.*}" 'BEGIN { exit !(b + 0 <= c + 0) }'; then
        ok "the diet chips are above the CTA (Keto bottom $((${ky%.*} + ${kh%.*})), CTA top ${cy%.*}) after $((i - 1)) swipe(s)"
        return 0
      fi
    fi
    axe swipe --start-x 200 --start-y 640 --end-x 200 --end-y 340 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || bad "swipe $i toward the diet chips failed"
    sleep 1.5
  done
  bad "the diet chips never cleared the CTA after 6 swipes"
  return 1
}

# --- one walk ---------------------------------------------------------------------------------------------

# walk <light|dark|edsafe>
walk() {
  local mode="$1" suffix="light" v
  [ "$mode" = "dark" ] && suffix="dark"
  # Walk 3 (edsafe) recaptures no plain picture: the light pictures of steps 1 to 7 are walk 1's
  # (run 46220838364 overwrote them). It adds only the three ed-safe-on pictures of steps 7, 8, 9.
  local plain="$suffix"
  [ "$mode" = "edsafe" ] && plain=""

  step "walk $mode: a wiped store, the first screen"
  if [ "$mode" = "edsafe" ]; then
    # ED-Safe from the launch (the brief's sanctioned route): the switch of step 7 carries the
    # design flag, so it shows on, and steps 8/9 draw their ED-safe variants. The in-screen
    # switch carries the accessibility label "ED-Safe mode" since the fix of run 46220838364.
    app_open "Track calories with a photo" 120 --ccFreshStart --ccEDSafe
  else
    app_open "Track calories with a photo" 120 --ccFreshStart
  fi
  wait_for_text "Get started" 20 || true
  sleep 2
  log_tree "step 1 ($mode)"
  [ -n "$plain" ] && step_shot 1 "$plain"

  if [ "$mode" = "light" ]; then
    step "High Contrast of step 1 (the Simulator's increase_contrast setting, next to frame 20)"
    xcrun simctl ui "$UDID" increase_contrast enabled || bad "simctl ui increase_contrast enabled failed"
    sleep 3
    shot_ob "OB-02-step1-high-contrast"
    xcrun simctl ui "$UDID" increase_contrast disabled || bad "simctl ui increase_contrast disabled failed"
    sleep 3
  fi

  step "walk $mode, step 1 to 2 (Get started)"
  advance "Get started" "What's your goal?"
  log_tree "step 2 ($mode)"
  [ -n "$plain" ] && step_shot 2 "$plain"

  step "walk $mode, step 2 to 3"
  advance "Continue" "About you"
  log_tree "step 3 ($mode)"
  [ -n "$plain" ] && step_shot 3 "$plain"

  if [ "$mode" = "light" ]; then
    step "the clamp on blur (proof, row OB-06): 250 becomes 220, 9 becomes 120"
    if set_field '^Height' 250; then
      shot_ob "OB-06-step3-clamp-250-typed"
      blur_by_moving_focus '^Current weight'
      v="$(field_value '^Height')"
      expect "the height field after 250 and a blur" 220 "$v"
      shot_ob "OB-06-step3-clamp-250-to-220"
    fi
    if set_field '^Height' 9; then
      blur_by_moving_focus '^Current weight'
      v="$(field_value '^Height')"
      expect "the height field after 9 and a blur" 120 "$v"
      shot_ob "OB-06-step3-clamp-9-to-120"
    fi
    # Back to the default profile for the rest of the walk (the default height is 165): all three
    # walks then carry the same persona, and steps 8/9 show the same numbers in light and dark.
    set_field '^Height' 165 && blur_by_moving_focus '^Current weight'
    expect "the height field put back" 165 "$(field_value '^Height')"
  fi

  step "walk $mode, step 3 to 4"
  advance "Continue" "Your target"
  log_tree "step 4 ($mode)"
  [ -n "$plain" ] && step_shot 4 "$plain"

  if [ "$mode" = "light" ]; then
    step "the pace of step 4 (row OB-07): Relaxed and Faster, then Steady again"
    if tap_re '^Relaxed'; then
      sleep 2
      log_tree "step 4, Relaxed"
      shot_ob "OB-07-step4-pace-relaxed"
    fi
    if tap_re '^Faster'; then
      sleep 2
      log_tree "step 4, Faster"
      shot_ob "OB-07-step4-pace-faster"
    fi
    tap_re '^Steady' || true
    sleep 2
    if fresh_dump && ui_labels | awk -F'\t' '$1 ~ /kg\/wk$/ { print "  pace readout after Steady: " $1 }' | grep -q .; then
      ui_labels | awk -F'\t' '$1 ~ /kg\/wk$/ { print "  pace readout after Steady: " $1 }'
    fi
  fi

  step "walk $mode, step 4 to 5"
  advance "Continue" "Lifestyle"
  log_tree "step 5 ($mode)"
  [ -n "$plain" ] && step_shot 5 "$plain"
  if [ -n "$plain" ]; then
    # Row OB-05 (U-73g): scroll until the diet chips are in view, then shoot them.
    if scroll_to_diet_chips; then
      log_tree "step 5, scrolled to the diet chips ($mode)"
      shot_ob "OB-05-step5-diet-chips-$plain"
    fi
  fi

  step "walk $mode, step 5 to 6"
  advance "Continue" "Your projection"
  log_tree "step 6 ($mode)"
  [ -n "$plain" ] && step_shot 6 "$plain"

  step "walk $mode, step 6 to 7"
  advance "Continue" "Privacy & Health"
  log_tree "step 7 ($mode)"
  [ -n "$plain" ] && step_shot 7 "$plain"

  if [ "$mode" = "edsafe" ]; then
    step "ED-Safe is on from the launch: step 7 with the toggle on (row: step 7 with the toggle on)"
    log_tree "step 7 with the toggle on"
    shot_ob "OB-03-step7-ed-safe-on"
  fi

  step "walk $mode, step 7 to 8 (Skip for now)"
  advance "Skip for now" "Creating your plan"
  log_tree "step 8 ($mode)"
  if [ "$mode" = "edsafe" ]; then
    # The formula card collapses under ED-safe mode (EdSafeCollapse) and the ED-safe note renders
    # in its place: the tree must hold no kcal and the note's body.
    if fresh_dump && grep -qi 'kcal' "$DUMP_FILE"; then
      bad "the plan screen still shows a kcal number with ED-Safe on"
    else
      ok "the plan screen hides the calorie numbers (ED-Safe on)"
    fi
    wait_for_text "Balancing your meals" 8 || bad "the ED-safe note 'Balancing your meals' is not on the plan screen"
  fi
  # Step 8 has no timer: it waits for "See your plan" — captured as it is, before the tap.
  step_shot 8 "$([ "$mode" = "edsafe" ] && echo ed-safe-on || echo "$suffix")"

  step "walk $mode, step 8 to 9 (See your plan)"
  advance "See your plan" "Your daily target"
  log_tree "step 9 ($mode)"
  if [ "$mode" = "edsafe" ]; then
    # The hero card and the weekly range line collapse under ED-safe mode: no calories in the tree.
    if fresh_dump && grep -Eqi 'calories|kcal' "$DUMP_FILE"; then
      bad "the reveal still shows calories with ED-Safe on"
    else
      ok "the reveal hides the calorie numbers (ED-Safe on)"
    fi
  fi
  step_shot 9 "$([ "$mode" = "edsafe" ] && echo ed-safe-on || echo "$suffix")"
}

# --- the flow -------------------------------------------------------------------------------------------

step "setup: the Simulator in light, no High Contrast"
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true

walk light

step "walk 2 is dark: appearance dark before the walk (the store is wiped again by the walk)"
sim_appearance dark
sleep 3
walk dark

step "walk 3 is light, with the ED-Safe toggle of step 7"
sim_appearance light
sleep 3
walk edsafe

step "the end of walk 3: Continue leaves onboarding for Today with the persona of the walk"
if tap_re '^Continue$'; then
  if wait_for_text "Today" 25; then
    ok "the app is past onboarding (Today is on screen)"
  else
    bad "Today did not come after the last Continue"
  fi
fi
log_tree "the screen after onboarding"

step "put the Simulator back: light, High Contrast off"
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true

finish
