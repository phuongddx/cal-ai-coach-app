#!/usr/bin/env bash
# Flow ember-u-77ce — the evidence of the sign-in screens on the Simulator (parity AU-01, U-77ce).
#
# Rows (each next to its frame by scripts/rn/evidence/side-by-side.mjs, page
# docs/rn-migration/evidence/ember/U-77ce.md):
#   u77ce-entry-light.png / -dark              frames 61, 62   the entry step, signed out, a target held
#   u77ce-entry-high-contrast.png              derived, next to 61 (increase_contrast, the Simulator's setting)
#   u77ce-email-light.png / -dark              frames 108, 109 the e-mail step, an address pasted
#   u77ce-code-could-not-be-sent-light / -dark frames 110, 111 the send refusal
#   u77ce-code-entry-light.png / -dark         frames 112, 113 the six digits of the API log in the cells (key presses)
#   u77ce-wrong-code-light.png / -dark         frames 114, 115 a wrong code verified
#
# The e-mail code needs the local API of this unit's slot (scripts/rn/start-api.sh, OTP_SENDER=log):
# the env file the script wrote names the API log, and the six digits are read from it.
#
# Data: a fresh install, the demo persona (coachcal:///?seed=1, target 2150), then every sign-in
# screen under --ccRequireSignIn. The store keeps the target across the relaunches that reset the
# form state between the row groups.
#
# Text goes into the e-mail field through the system Paste callout (the stage-B finding: axe type
# drops characters into a controlled input; verified again here on FillField). The six cells take
# neither paste nor axe type: the hidden input of CodeField is opacity 0, iOS drops it from the
# accessibility tree and suppresses the system Paste callout for it (a design gap — the findings
# ask for a component fix, which is out of this unit's writable scope). The digits go in as
# hardware-keyboard HID keys, one at a time, and the flow checks that Verify turns enabled at six.
# The frames draw no keyboard, and the flow focuses a field only after connecting the Simulator's
# hardware keyboard (ConnectHardwareKeyboard, restored to its previous value at the end), so the
# software keyboard never rises over the dock.
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# The API slot of this unit: the env file start-api.sh wrote names the API log with the codes.
# shellcheck source=../../api-env-file.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../api-env-file.sh"
ENV_FILE_PATH="$(api_env_file)"
if [ -f "$ENV_FILE_PATH" ]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE_PATH"
fi
API_LOG_PATH="${API_LOG:-}"
[ -n "$API_LOG_PATH" ] || fatal "the API env file is missing ($ENV_FILE_PATH) — start the API with scripts/rn/start-api.sh first"

EMAIL_GOOD="${U77CE_EMAIL:-minh@example.com}"
# A double dot in the domain: the contract's e-mail check refuses the address before any HTTP
# request, which is the send-refusal state of frames 110 and 111 (the local API with OTP_SENDER=log
# refuses no well-formed address; see the row and the findings).
EMAIL_BAD="${U77CE_EMAIL_BAD:-minh@example..com}"

# The Simulator's software keyboard hides while a hardware keyboard is connected. The machine's
# Simulator ran with it disconnected; the frames draw no keyboard, so connect it for this flow and
# put the previous value back at the end.
KB_STATE="$(defaults read com.apple.iphonesimulator ConnectHardwareKeyboard 2>/dev/null || echo 1)"
connect_hardware_keyboard() {
  defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
}
restore_hardware_keyboard() {
  if [ "$KB_STATE" = "0" ]; then
    defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
  else
    defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
  fi
}
trap 'restore_hardware_keyboard' EXIT

# lib.sh's shot keeps the parity 2 MB rule; the side-by-side rows refuse shots over 700 KB, so the
# flow resamples an oversized shot right after the capture.
shot_u77ce() {
  local id="$1" name="$2" path size
  shot "$id" "$name" || return 1
  path="$EV_DIR/$1/$2.png"
  size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  if [ "$size" -gt 716800 ]; then
    sips --resampleWidth 900 "$path" >/dev/null 2>&1 || true
    size="$(stat -f%z "$path" 2>/dev/null || echo 0)"
  fi
  echo "  final size: $((size / 1024)) KB"
}

# element_center <label> [type] : "cx cy" of the first matching element of a fresh dump.
element_center() {
  ui_dump >/dev/null || return 1
  ui_labels | awk -F'\t' -v l="$1" -v ty="${2:-}" \
    '(ty == "" || $2 == ty) && $1 == l {printf "%d %d", $3 + $5 / 2, $4 + $6 / 2; found = 1; exit} END {if (!found) exit 1}'
}

# tap_paste_callout: the system "Paste" bubble over the focused field (it carries no testID and its
# label tap does not register); tap it by the coordinates of a fresh dump. 1 when it is not there.
tap_paste_callout() {
  local c
  ui_dump >/dev/null || return 1
  c="$(ui_labels | awk -F'\t' '$1 == "Paste" && $2 == "GenericElement" {printf "%d %d", $3 + $5 / 2, $4 + $6 / 2; found = 1; exit} END {if (!found) exit 1}')" || return 1
  axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || return 1
  sleep 1.5
  return 0
}

# paste_into <focus-target-type-regex> <focus-label> <text> <value-expected>: focus the field, raise
# the Paste callout (a focus on an empty field offers Paste; a long-press offers it on a filled one),
# tap it, and wait for the value. Falls back to a long-press before it gives up.
paste_into() {
  local ty="$1" label="$2" text="$3" expected="$4" c
  printf '%s' "$text" | axe clipboard copy --stdin --udid "$UDID" || { bad "clipboard copy failed"; return 1; }
  c="$(element_center "$label" "$ty")" || { bad "no element '$label' to paste into"; return 1; }
  axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || { bad "the tap on '$label' failed"; return 1; }
  sleep 1.5
  tap_paste_callout || {
    axe tap -x "${c% *}" -y "${c#* }" --hold 1 --udid "$UDID" >/dev/null 2>&1 || { bad "the long-press on '$label' failed"; return 1; }
    sleep 1.5
    tap_paste_callout || { bad "the Paste callout did not appear for '$label'"; return 1; }
  }
  wait_for_text "$expected" 10
}

# type_digits <code>: the six cells take the code as hardware-keyboard HID keys (HID 30..38 are the
# digits 1..9, 39 is 0; the axe type string route drops characters against the controlled input).
# Verified by the app itself: Verify turns enabled exactly at six digits.
type_digits() {
  local code="$1" i d key
  for ((i = 0; i < ${#code}; i++)); do
    d="${code:$i:1}"
    case "$d" in
      0) key=39 ;;
      1) key=30 ;;
      2) key=31 ;;
      3) key=32 ;;
      4) key=33 ;;
      5) key=34 ;;
      6) key=35 ;;
      7) key=36 ;;
      8) key=37 ;;
      9) key=38 ;;
      *) bad "not a digit: $d"; return 1 ;;
    esac
    axe key "$key" --udid "$UDID" >/dev/null 2>&1 || { bad "axe key for digit $d failed"; return 1; }
    sleep 0.4
  done
  sleep 1
  if ui_dump >/dev/null && jq -e '.. | objects | select(.AXUniqueId? == "auth.verifyCode") | select(.enabled == true)' "$DUMP_FILE" >/dev/null 2>&1; then
    ok "six digits in, Verify enabled"
    return 0
  fi
  bad "Verify did not turn enabled after six digits"
  return 1
}

# open_email_step <address>: from the entry step, open the e-mail step (one retap: the tap right
# after an appearance or contrast change can be eaten) and leave the address pasted in the field.
open_email_step() {
  local address="$1"
  tap_label "Continue with email" || return 1
  if ! wait_for_text "We'll email you a 6-digit code" 6; then
    local c
    c="$(element_center "Continue with email")" || return 1
    axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || true
    wait_for_text "We'll email you a 6-digit code" 10 || { bad "the e-mail step did not open"; return 1; }
  fi
  paste_into "TextField" "Email" "$address" "$address"
}

step "setup: a fresh install, the demo persona (target 2150), light"
connect_hardware_keyboard
sim_boot
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
app_install_fresh
app_open "Track calories with a photo" 150
app_open "Today" 120 --ccSeedNoTargets
link "coachcal:///?seed=1" "Today" 25
wait_for_text "calories remaining" 30 || bad "the persona's target is not on Today"

step "the entry step, signed out (--ccRequireSignIn), light (frame 61)"
app_open "Sign in to keep your diary safe" 120 --ccRequireSignIn
sleep 3
if ui_dump >/dev/null; then
  if ui_labels | awk -F'\t' '$1 == "Sign in with Apple"' | grep -q .; then
    ok "the Apple button is drawn (the availability check asks for the capability, not for an account)"
  else
    ok "the Apple button is not drawn"
  fi
  if ui_labels | awk -F'\t' '$1 == "Continue with email"' | grep -q .; then
    ok "'Continue with email' is on screen"
  else
    bad "'Continue with email' is not on screen"
  fi
else
  bad "ui_dump failed on the entry step"
fi
shot_u77ce AU-01 u77ce-entry-light

step "the entry step in dark (frame 62)"
sim_appearance dark
sleep 3
shot_u77ce AU-01 u77ce-entry-dark
sim_appearance light
sleep 2

step "High Contrast of the entry step (the Simulator's increase_contrast setting, next to 61)"
xcrun simctl ui "$UDID" increase_contrast enabled || bad "simctl ui increase_contrast enabled failed"
sleep 3
shot_u77ce AU-01 u77ce-entry-high-contrast
xcrun simctl ui "$UDID" increase_contrast disabled || bad "simctl ui increase_contrast disabled failed"
sleep 3

step "the e-mail step, an address pasted (frames 108, 109)"
if open_email_step "$EMAIL_GOOD"; then
  sleep 1
  shot_u77ce AU-01 u77ce-email-light
  sim_appearance dark
  sleep 3
  shot_u77ce AU-01 u77ce-email-dark
  sim_appearance light
  sleep 2
else
  bad "rows 108/109 skipped: the e-mail step or the paste failed"
fi

step "the code could not be sent (frames 110, 111): an address the contract refuses"
app_open "Sign in to keep your diary safe" 90 --ccRequireSignIn
sleep 2
if open_email_step "$EMAIL_BAD" && tap_label "Send code"; then
  if wait_for_text "We couldn't send the code" 20; then
    ok "the send-refusal line is on screen"
  else
    bad "the send-refusal line is not on screen"
  fi
  sleep 1
  shot_u77ce AU-01 u77ce-code-could-not-be-sent-light
  sim_appearance dark
  sleep 3
  shot_u77ce AU-01 u77ce-code-could-not-be-sent-dark
  sim_appearance light
  sleep 2
else
  bad "rows 110/111 skipped: the e-mail step or the paste failed"
fi

step "a real code, then a wrong one (frames 114, 115)"
app_open "Sign in to keep your diary safe" 90 --ccRequireSignIn
sleep 2
if open_email_step "$EMAIL_GOOD" && tap_label "Send code" && wait_for_text "Enter the code" 20; then
  CODE_A="$(grep -F "[otp] code for $EMAIL_GOOD" "$API_LOG_PATH" | tail -1 | awk -F': ' '{print $NF}')"
  echo "  code A from the API log: ${CODE_A:-none}"
  WRONG="${U77CE_WRONG_CODE:-000000}"
  [ "$WRONG" = "$CODE_A" ] && WRONG="111111"
  sleep 1
  # The row's how says "type a code that is not the one sent": the digits go in as HID keys.
  if type_digits "$WRONG"; then
    ok "the wrong code is in the cells"
  else
    bad "the wrong code did not go into the cells"
  fi
  tap_label "Verify"
  if wait_for_text "That code is wrong or has expired" 20; then
    ok "the wrong-code line is on screen"
  else
    bad "the wrong-code line is not on screen"
  fi
  sleep 1
  shot_u77ce AU-01 u77ce-wrong-code-light
  sim_appearance dark
  sleep 3
  shot_u77ce AU-01 u77ce-wrong-code-dark
  sim_appearance light
  sleep 2
else
  bad "rows 114/115 skipped: the code step did not open"
fi

step "the six digits of the API log into the cells (frames 112, 113)"
if tap_label "Back" && wait_for_text "We'll email you a 6-digit code" 15; then
  ok "back on the e-mail step, the address kept"
  tap_label "Send code"
  if wait_for_text "Enter the code" 20; then
    CODE_B="$(grep -F "[otp] code for $EMAIL_GOOD" "$API_LOG_PATH" | tail -1 | awk -F': ' '{print $NF}')"
    echo "  code B from the API log: ${CODE_B:-none}"
    [ -n "$CODE_B" ] || bad "no code in the API log"
    # The brief pastes the six digits of the API log; pasting is impossible into these cells (the
    # hidden input is opacity 0: no accessibility element, no system Paste callout — the findings
    # ask for a component fix). The log's digits go in as HID keys instead; the row says so.
    if type_digits "$CODE_B"; then
      ok "the six digits of the API log are in the cells"
    else
      bad "the six digits did not go into the cells"
    fi
    sleep 1
    shot_u77ce AU-01 u77ce-code-entry-light
    sim_appearance dark
    sleep 3
    shot_u77ce AU-01 u77ce-code-entry-dark
    sim_appearance light
    sleep 1
  else
    bad "rows 112/113 skipped: the code step did not reopen"
  fi
else
  bad "rows 112/113 skipped: the Back tap did not reach the e-mail step"
fi

step "put the Simulator back: terminate the app, light, contrast off, keyboard setting back"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light
xcrun simctl ui "$UDID" increase_contrast disabled >/dev/null 2>&1 || true
restore_hardware_keyboard
trap - EXIT

finish
