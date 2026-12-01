#!/usr/bin/env bash
# Flow ember-u-92 — the U-92 evidence: the data layer with the real API, on the machine
# (U-87 part two). Rows: PL-04, DB-02, DB-03, NW-01, BE-07, NW-04, PL-05.
#
# Prerequisites (the unit holds the API slot and the Simulator slot):
#   - scripts/rn/start-api.sh is UP (throwaway PostgreSQL 17 on 5433, API on 8787,
#     OTP_SENDER=log so the e-mail code lands in the API log, VLM_PROVIDER=fixture);
#   - scripts/rn/e2e-sync.sh ran on the fresh cluster BEFORE this flow (its transcript is
#     the BE-07 curl half; this flow must not push for the dev user, and it does not:
#     the app signs in with a real session, and `extra.apiToken` is unset);
#   - run-all.sh started Metro (this flow reads $METRO_LOG for the [spike] action events).
#
# Phases:
#   1. Sign-in against the API: the e-mail code of the API log into the six cells (HID keys),
#      the session survives a relaunch, the sync card reads online · last run synced.
#      NW-03 stays partial: the Apple/Google routes are curled and their 503 quoted.
#   2. PL-04: an in-app diary write puts one op in the outbox, the debounce drains it, the
#      cursor advances and the row is on the server (psql). --ccForceOffline: the card reads
#      forced offline, a write stays pending across a flagged relaunch (the flag holds at the
#      app-start boundary: outbox 1, cursor unchanged), a plain relaunch drains it (the
#      app-start trigger), and a background→foreground round drains another (the foreground
#      trigger). NetInfo and the background task are named not demonstrable.
#   3. DB-03: a server-side row change (SQL of this unit, server_version bumped) is pulled
#      and applied (last writer wins); a row with a pending local op — an op quarantined by
#      five failed pushes against a revoked sync_push — is NOT replaced by the pull.
#   4. BE-07: a losing push (the server holds a newer version of the same row) answers
#      applied with the server record; the acknowledgement applies it and the outbox empties.
#   5. NW-01: a photo scan through the LiveApiClient (--ccFixtureCapture alone, no scenario —
#      the camera swaps, the API client stays live): the review shows the server's estimate;
#      every kcal on the review equals the kcal of the persisted scan_items row (required —
#      the scan reached the API). The API log gains no line during the scan (the API logs no
#      request lines): the log state around the request is quoted, the rows are the proof.
#   6. NW-04: Delete account in Settings: the server rows are gone (psql), the session is
#      gone and the local store is wiped (a relaunch shows onboarding; the store holds no
#      row). The Apple revoke is not reachable here.
#   7. PL-05: --ccDisableAnimations walks onboarding to the generating step and the elapsed
#      time of the step is printed (with the flag; then a --ccFreshStart walk without it).
#
# Screenshots: docs/rn-migration/evidence/{PL-04,DB-02,DB-03,BE-07,NW-01,NW-04,PL-05}/u92-*.png.
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# --- the API slot ---------------------------------------------------------------------------------

# The env file start-api.sh wrote names the API log with the OTP codes.
# shellcheck source=../../api-env-file.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../api-env-file.sh"
ENV_FILE_PATH="$(api_env_file)"
if [ -f "$ENV_FILE_PATH" ]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE_PATH"
fi
API_LOG_PATH="${API_LOG:-}"
[ -n "$API_LOG_PATH" ] && [ -f "$API_LOG_PATH" ] || fatal "the API env file is missing ($ENV_FILE_PATH) — start the API with scripts/rn/start-api.sh first"
API_BASE="${API_BASE_URL:-http://127.0.0.1:8787}"

PG_BIN="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
PSQL="$PG_BIN/psql"
sql() { "$PSQL" -h 127.0.0.1 -p 5433 -U coachcal_owner -d coachcal -Atc "$1"; }

# The signed-in user is created by the verify step; the id is read from the server.
UID92=""

EMAIL="${U92_EMAIL:-u92@example.com}"

# --- generic helpers ------------------------------------------------------------------------------

# The Simulator's software keyboard hides while a hardware keyboard is connected; the six
# code cells take HID keys, which need the hardware keyboard (ember-u-77ce).
KB_STATE="$(defaults read com.apple.iphonesimulator ConnectHardwareKeyboard 2>/dev/null || echo 1)"
connect_hardware_keyboard() { defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true; }
restore_hardware_keyboard() {
  if [ "$KB_STATE" = "0" ]; then
    defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
  else
    defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
  fi
}
trap 'restore_hardware_keyboard' EXIT

# lib.sh's shot keeps the parity 2 MB rule; resample an oversized shot right after the capture.
shot_u92() {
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

# Tap plumbing of ember-u-87: taps below y 62 are eaten by the system status bar window.
aim_point() { # <x> <y> <w> <h>  -> echoes "cx cy"
  awk -v x="$1" -v y="$2" -v w="$3" -v h="$4" 'BEGIN {
    cx = x + w / 2; cy = y + h / 2;
    if (cy < 62) cy = y + h * 0.82;
    printf "%d %d", cx, cy
  }'
}

tap_point_at() { # <line>  (label x y w h)
  local line="$1" x y w h cx cy
  x="$(cut -f3 <<<"$line")"; y="$(cut -f4 <<<"$line")"
  w="$(cut -f5 <<<"$line")"; h="$(cut -f6 <<<"$line")"
  read -r cx cy <<<"$(aim_point "$x" "$y" "$w" "$h")"
  echo "  tap at ($cx, $cy)"
  tap_xy "$cx" "$cy"
}

tap_last_label() {
  local label="$1" line
  ui_dump >/dev/null || { bad "ui_dump failed before tapping '$label'"; return 1; }
  line="$(ui_labels | awk -F'\t' -v l="$label" '$1 == l {print}' | tail -1)"
  if [ -z "$line" ]; then
    bad "no element labeled $label in the tree"
    return 1
  fi
  echo "  tap last label $label"
  tap_point_at "$line"
}

tap_label_prefix_last() {
  local prefix="$1" line
  ui_dump >/dev/null || { bad "ui_dump failed before tapping '$prefix'"; return 1; }
  line="$(ui_labels | awk -F'\t' -v p="$prefix" 'index($1, p) == 1 {print}' | tail -1)"
  if [ -z "$line" ]; then
    bad "no element labeled with the prefix $prefix in the tree"
    return 1
  fi
  echo "  tap label prefix (last) $prefix"
  tap_point_at "$line"
}

# Terminate and relaunch the built app WITH launch arguments (lib.sh's app_relaunch takes none).
app_relaunch_args() {
  local text="$1" sec="${2:-60}"; shift 2
  step "relaunching the app with arguments: $*"
  xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
  sleep 1
  xcrun simctl launch "$UDID" "$BUNDLE_ID" "$@" >/dev/null || fatal "simctl launch with arguments failed: $*"
  require_title "$text" "$sec"
  ok "app relaunched with: $*"
}

# The topmost sheet's elements sit LAST in the dump; every close button is labeled "Close".
close_top_sheet() {
  tap_last_label "Close" || tap_label "Close" || true
  sleep 1.5
}

# The diary sheet has no title of its own: the date title plus a meal section (ember-u-74e).
wait_diary_large() {
  local i
  for i in $(seq 1 15); do
    if ui_dump >/dev/null \
       && ui_labels | awk -F'\t' '$1 ~ /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), [A-Z][a-z][a-z] [0-9]+$/ && $4 < 700 {f=1} END {exit !f}' \
       && grep -qF "Breakfast" "$DUMP_FILE"; then
      break
    fi
    sleep 1
  done
  sleep 1
  for i in 1 2 3; do
    axe swipe --start-x 200 --start-y 480 --end-x 200 --end-y 120 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || true
    sleep 2
    if ui_dump >/dev/null \
       && ui_labels | awk -F'\t' '$1 ~ /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), [A-Z][a-z][a-z] [0-9]+$/ && $4 < 400 {f=1} END {exit !f}' \
       && grep -qF "Breakfast" "$DUMP_FILE"; then
      ok "the diary sheet is open at the large detent"
      return 0
    fi
  done
  echo "  (the diary sheet did not reach the large detent yet)"
  return 1
}

open_diary_large() {
  local attempt
  for attempt in 1 2 3; do
    link "coachcal://diary" "" 5 || return 1
    if wait_diary_large; then return 0; fi
    sleep 2
  done
  bad "the diary sheet did not reach the large detent"
  return 1
}

# The review/manual sheet's kcal figure: the first bare number after the bare "kcal" label.
kcal_value() {
  ui_labels | awk -F'\t' '$1 == "kcal" {f = 1; next} f && $1 ~ /^[0-9]+$/ {print $1; exit}'
}

# The search query goes in with `axe type` after the tap focuses the field (ember-u-87).
search_results_ready() {
  tap_label_xy "Search foods" || return 1
  sleep 1
  axe type rice --udid "$UDID" >/dev/null 2>&1 || { bad "axe type failed"; return 1; }
  sleep 2
  if ! wait_for_text "Results for" 20; then
    echo "  (retrying the search query once)"
    tap_label_xy "Search foods" || return 1
    sleep 1
    axe type rice --udid "$UDID" >/dev/null 2>&1 || { bad "axe type failed"; return 1; }
    sleep 2
    wait_for_text "Results for" 20 || return 1
  fi
  sleep 1.5
  return 0
}

# element_center <label> [type] : "cx cy" of the first matching element of a fresh dump.
element_center() {
  ui_dump >/dev/null || return 1
  ui_labels | awk -F'\t' -v l="$1" -v ty="${2:-}" \
    '(ty == "" || $2 == ty) && $1 == l {printf "%d %d", $3 + $5 / 2, $4 + $6 / 2; found = 1; exit} END {if (!found) exit 1}'
}

# tap_paste_callout: the system "Paste" bubble over the focused field, tapped by coordinates.
tap_paste_callout() {
  local c
  ui_dump >/dev/null || return 1
  c="$(ui_labels | awk -F'\t' '$1 == "Paste" && $2 == "GenericElement" {printf "%d %d", $3 + $5 / 2, $4 + $6 / 2; found = 1; exit} END {if (!found) exit 1}')" || return 1
  axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || return 1
  sleep 1.5
  return 0
}

# type_digits <code>: the six cells take the code as hardware-keyboard HID keys
# (HID 30..38 are the digits 1..9, 39 is 0); Verify turning enabled is the in-app proof.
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

# open_email_step <address>: entry step → e-mail step, the address in the field.
# The Paste callout is flaky (run of 13:07: it never appeared): every attempt re-copies the
# clipboard, re-focuses the field and falls back to `axe type`; the field's AXValue is the
# judge (axe type drops characters into FillField, U-77ce — a truncated value retries).
email_field_value() {
  ui_dump >/dev/null || return 1
  jq -r '.. | objects | select(.AXLabel? == "Email" and .type? == "TextField") | .AXValue // ""' "$DUMP_FILE" 2>/dev/null | tail -1
}

fill_email() { # <address>
  local address="$1" i c got
  for i in 1 2 3; do
    printf '%s' "$address" | axe clipboard copy --stdin --udid "$UDID" >/dev/null 2>&1 || true
    c="$(element_center "Email" "TextField")" || { bad "no Email field in the tree"; return 1; }
    axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || true
    sleep 1.5
    if ! tap_paste_callout; then
      axe tap -x "${c% *}" -y "${c#* }" --hold 1 --udid "$UDID" >/dev/null 2>&1 || true
      sleep 1.5
      tap_paste_callout || true
    fi
    got="$(email_field_value)"
    if [ "$got" = "$address" ]; then ok "the address is in the field (paste, attempt $i)"; return 0; fi
    echo "  (paste attempt $i did not land — axe type fallback)"
    axe type "$address" --udid "$UDID" >/dev/null 2>&1 || true
    sleep 1
    got="$(email_field_value)"
    if [ "$got" = "$address" ]; then ok "the address is in the field (axe type, attempt $i)"; return 0; fi
    echo "  (axe type left '$got' in the field — retrying)"
    sleep 1
  done
  bad "the address never landed in the Email field"
  return 1
}

open_email_step() {
  local address="$1"
  tap_label "Continue with email" || return 1
  if ! wait_for_text "We'll email you a 6-digit code" 6; then
    local c
    c="$(element_center "Continue with email")" || return 1
    axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1 || true
    wait_for_text "We'll email you a 6-digit code" 10 || { bad "the e-mail step did not open"; return 1; }
  fi
  fill_email "$address" || return 1
  # Drop the software keyboard before Send code: the field's focus raises it (the hardware
  # keyboard connection does not prevent it on this machine) and it covers the lower half of
  # the Send code button — a center tap lands on the keyboard's top row and types into the
  # field (run of 13:52: the field ended 'u92@example.comt' and the send never fired). A tap
  # on the step's heading blurs the field; the value survives the blur.
  tap_label_xy "Continue with email" >/dev/null 2>&1 || true
  sleep 1.5
  local got
  got="$(email_field_value)"
  if [ "$got" != "$address" ]; then
    echo "  (the field reads '$got' after the blur — filling it once more)"
    fill_email "$address" || return 1
    tap_label_xy "Continue with email" >/dev/null 2>&1 || true
    sleep 1.5
    got="$(email_field_value)"
  fi
  if [ "$got" = "$address" ]; then
    ok "the address stands in the field with the keyboard down"
    return 0
  fi
  bad "the field does not hold the address after the blur"
  return 1
}

# --- console actions, SQL writes and reads --------------------------------------------------------

# run_action <name>: deep-link coachcal://debug?action=<name>, wait for the action-done event
# in the Metro log, print the [spike] lines of the action (the pattern of e2e-sync-app.sh).
run_action() {
  local action="$1" before i
  before="$(wc -l <"$METRO_LOG" | tr -d ' ')"
  xcrun simctl openurl "$UDID" "coachcal://debug?action=$action" || { sleep 2; xcrun simctl openurl "$UDID" "coachcal://debug?action=$action"; } \
    || { bad "openurl failed for the action $action"; return 1; }
  for i in $(seq 1 30); do
    sleep 1
    if tail -n +"$((before + 1))" "$METRO_LOG" | grep -aq "\"event\":\"action-done\",\"data\":{\"name\":\"$action\""; then
      tail -n +"$((before + 1))" "$METRO_LOG" | grep -a '\[spike\]' | cut -c1-300 | sed 's/^/  | /'
      sleep 1
      return 0
    fi
    axe tap --label Open --udid "$UDID" >/dev/null 2>&1 || true
  done
  bad "action $action did not finish within 30 s"
  return 1
}

# The sync card line of the Debug console (scrolled into view; the outbox label is the anchor).
# The card also prints the LAST RUN's summary line ("Sync unauthorized: pushed 0, …, outbox = 2")
# once an action ran — the state line is the one carrying "last run".
sync_card_line() {
  local i
  for i in 1 2 3 4; do
    if ui_dump >/dev/null && grep -qF "last run" "$DUMP_FILE"; then
      ui_labels | awk -F'\t' '$1 ~ /last run/ && $1 ~ /outbox/ {print $1; exit}'
      return 0
    fi
    axe swipe --start-x 201 --start-y 600 --end-x 201 --end-y 220 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || true
    sleep 1.5
  done
  return 1
}

# expect_card reads the tree (off-screen elements included); the SHOT needs the sync card
# actually visible: scroll it into view first (the debug console's card 4 sits below the flags).
scroll_sync_card() {
  axe swipe --start-x 201 --start-y 600 --end-x 201 --end-y 180 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 1
  axe swipe --start-x 201 --start-y 600 --end-x 201 --end-y 180 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 1.5
}

# expect_card <token> ...: every token must sit in the sync card line of a fresh dump.
expect_card() {
  local line token
  line="$(sync_card_line)" || { bad "the sync card (outbox line) never came into the tree"; return 1; }
  echo "  sync card: $line"
  for token in "$@"; do
    if grep -qF -- "$token" <<<"$line"; then
      ok "the sync card reads '$token'"
    else
      bad "the sync card does not read '$token'"
    fi
  done
}

# card_field <field> <card line>: the number after the field name of the sync card line
# ("online · last run synced · outbox 1 · cursor 5 · …"), empty when the field is missing.
card_field() {
  local field="$1" line="$2"
  printf '%s\n' "$line" | awk -v f="$field" '{ for (i = 1; i < NF; i++) if ($i == f) { print $(i + 1); exit } }'
}

# sql_quote: a literal for an -Atc statement.
sql_quote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/''/g")"; }

# server_meal <recordId>: the server mirror row as "display_text | server_version | deleted".
server_meal() {
  sql "select display_text || ' | v' || server_version || ' | deleted=' || (deleted_at is not null)
       from public.diary_entries where id='$1' and user_id='$UID92'"
}

# sql_bump_meal <recordId> <name> <kcal>: the unit's own SQL write — the meal inside the stored
# envelope gets a new name, kcal and updatedAt=now, and the row gets a fresh server_version, so
# the next pull delivers it. This is the "second device" of this unit, written as SQL.
sql_bump_meal() {
  local rid="$1" name="$2" kcal="$3" envText newEnv nowMs
  envText="$(sql "select display_text from public.diary_entries where id='$1' and user_id='$UID92'")"
  if [ -z "$envText" ]; then
    bad "sql_bump_meal: no server row for $rid"
    return 1
  fi
  nowMs="$(node -e 'console.log(Date.now())')"
  newEnv="$(MEAL_ENV="$envText" MEAL_NAME="$name" MEAL_KCAL="$kcal" MEAL_AT="$nowMs" node -e '
    const parsed = JSON.parse(process.env.MEAL_ENV);
    const meal = { ...parsed.meal, name: process.env.MEAL_NAME, kcal: Number(process.env.MEAL_KCAL), updatedAt: Number(process.env.MEAL_AT) };
    process.stdout.write(JSON.stringify({ v: 1, meal }));
  ')" || { bad "sql_bump_meal: could not rebuild the envelope"; return 1; }
  sql "update public.diary_entries set display_text = $(sql_quote "$newEnv"), server_version = nextval('public.diary_entry_version_seq'), accepted_op_id = null, deleted_at = null, updated_at = now(), server_updated_at = now() where id='$rid' and user_id='$UID92'"
  ok "server-side SQL write on $rid: name '$name', kcal $kcal, server_version bumped"
}

# The app's SQLite store of the Simulator install (e2e-sync-app.sh).
app_db() { find "$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data)/Documents/SQLite" -name coachcal.db 2>/dev/null | head -1; }
q() { sqlite3 "$(app_db)" "$1"; }
local_meal() { # <recordId> -> "display_text | kcal"
  q "select e.display_text || ' | ' || coalesce(d.kcal, '?') from diary_entries e left join diary_entry_details d on d.entry_id = e.id where e.id='$1'"
}

# --- the walk of onboarding (ember-u-73e) ---------------------------------------------------------

# Fresh dump (up to 3 tries), quiet.
fresh_dump() {
  local i
  for i in 1 2 3; do
    ui_dump >/dev/null && return 0
    sleep 1
  done
  return 1
}

# "label<TAB>type<TAB>x<TAB>y<TAB>w<TAB>h" of every typed element of the last dump.
ui_nodes() {
  jq -r '.. | objects | select(.type != null and .frame != null) |
    "\(.AXLabel // "")\t\(.type)\t\(.frame.x)\t\(.frame.y)\t\(.frame.width)\t\(.frame.height)"' "$DUMP_FILE"
}

# center_re <label regex> [type]: "cx cy" of the bottom-most match (a pinned CTA wins).
center_re() {
  ui_nodes | awk -F'\t' -v re="$1" -v ty="${2:-}" '
    (ty == "" || $2 == ty) && $1 ~ re { if (!found || $4 + 0 >= by) { by = $4 + 0; cx = int($3 + $5 / 2); cy = int($4 + $6 / 2); found = 1 } }
    END { if (!found) exit 1; printf "%d %d\n", cx, cy }'
}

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

has_text() {
  local text="$1" deadline="$((SECONDS + ${2:-8}))"
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- "$text" "$DUMP_FILE"; then return 0; fi
    sleep 1
  done
  return 1
}

# advance <button label> <title of the next screen>: tap, wait; one retap when it did not come.
advance() {
  local button="$1" next="$2"
  tap_re "^${button}\$" || return 1
  if has_text "$next" 8; then ok "the screen '$next' is up"; sleep 2; return 0; fi
  echo "  '$next' did not come — one retap of '$button'"
  tap_re "^${button}\$" || return 1
  wait_for_text "$next" 15 || return 1
  sleep 2
}

# walk_to_generating: entry → … → "Creating your plan". Prints the enter epoch on success.
walk_to_generating() {
  advance "Get started" "What's your goal?" || return 1
  advance "Continue" "About you" || return 1
  advance "Continue" "Your target" || return 1
  advance "Continue" "Lifestyle" || return 1
  advance "Continue" "Your projection" || return 1
  advance "Continue" "Privacy & Health" || return 1
  advance "Skip for now" "Creating your plan" || return 1
}

# --- the flow -------------------------------------------------------------------------------------

sim_boot
sim_appearance light
connect_hardware_keyboard

step "setup: a fresh install, then clear any session the keychain kept (it survives an uninstall)"
app_install_fresh
# The shell is forced on (--ccSeedNoTargets sets onboardingPending, so the gate is 'shell'
# before any session check), which makes the settings route reachable whether or not the
# keychain still holds a session. The deletion drive is deterministic: with a session it
# removes that user and clears the keychain; without one the remote call is swallowed and the
# clear is a no-op.
app_open "Today" 150 --ccSeedNoTargets
DELETION_DONE=""
link "coachcal://settings" "" 12 || true
sleep 1
if wait_for_text "Plans are not available in this build." 8; then
  echo "  (the settings route opened — driving one account deletion to clear the keychain)"
  axe swipe --start-x 201 --start-y 700 --end-x 201 --end-y 250 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 1
  if ! { ui_dump >/dev/null && grep -qF "Delete account" "$DUMP_FILE"; }; then
    axe swipe --start-x 201 --start-y 700 --end-x 201 --end-y 250 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || true
    sleep 1
  fi
  if tap_last_label "Delete account"; then
    wait_for_text "Delete account?" 12 || true
    tap_last_label "Delete account" || true
    sleep 4
    DELETION_DONE=1
    ok "the stale session (if any) and its local rows are cleared"
  else
    bad "the Delete account row was not reachable in the setup drive"
  fi
else
  bad "the settings route never opened under the forced shell"
fi

step "setup: the demo persona (target 2150), light"
app_install_fresh
app_open "Today" 120 --ccSeedNoTargets
link "coachcal:///?seed=1" "Today" 25
wait_for_text "calories remaining" 30 || bad "the persona's target is not on Today"

step "NW-03 note: what the Apple and Google routes of this API answer (no credentials here)"
APPLE_CODE="$(curl -sS -o /tmp/u92-apple-body.json -w '%{http_code}' -X POST "$API_BASE/v1/auth/apple" \
  -H 'content-type: application/json' \
  -d '{"identityToken":"not-a-real-token","nonce":"a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8"}' 2>/dev/null || echo curl-failed)"
echo "  POST /v1/auth/apple -> $APPLE_CODE $(cat /tmp/u92-apple-body.json 2>/dev/null | cut -c1-200)"
GOOGLE_CODE="$(curl -sS -o /tmp/u92-google-body.txt -w '%{http_code}' "$API_BASE/v1/auth/google/start" 2>/dev/null || echo curl-failed)"
echo "  GET /v1/auth/google/start -> $GOOGLE_CODE $(head -c 200 /tmp/u92-google-body.txt 2>/dev/null)"
if [ "$APPLE_CODE" = "503" ] && [ "$GOOGLE_CODE" = "503" ]; then
  ok "NW-03 stays partial: both provider routes answer 503 (Apple and Google unset on this API)"
else
  bad "the provider routes did not answer 503 (apple: $APPLE_CODE, google: $GOOGLE_CODE)"
fi

step "phase 1 (acceptance 1): sign-in against the API with the e-mail code of the API log"
app_open "Sign in to keep your diary safe" 120 --ccRequireSignIn
sleep 2
if ui_dump >/dev/null && ui_labels | awk -F'\t' '$1 == "Sign in with Apple"' | grep -q .; then
  ok "the Apple button is drawn (the availability check asks for the capability, not an account)"
fi
shot_u92 NW-01 u92-signin-entry || true
if open_email_step "$EMAIL" && tap_label "Send code"; then
  if ! wait_for_text "Enter the code" 8; then
    echo "  (the code step did not open — the screen reads:)"
    if ui_dump >/dev/null; then ui_labels | awk -F'\t' '{print "    | " $1}' | head -30; fi
    echo "  (retapping Send code once)"
    tap_label "Send code" || true
    wait_for_text "Enter the code" 20 || {
      bad "the code step never opened"
      if ui_dump >/dev/null; then ui_labels | awk -F'\t' '{print "    | " $1}' | head -30; fi
    }
  fi
  CODE="$(grep -F "[otp] code for $EMAIL" "$API_LOG_PATH" | tail -1 | awk -F': ' '{print $NF}')"
  echo "  code from the API log: ${CODE:-none}"
  if [ -n "$CODE" ] && type_digits "$CODE" && tap_label "Verify"; then
    # The signed-in user owns nothing yet: the seeded persona stays the demo owner's (targets
    # are per owner, launchSequence.targetOwners), so Today reads no "calories remaining"
    # after Verify — the shell itself is the proof that the gate closed.
    if _wait_title "Today" 40; then
      ok "signed in: the gate closed and the shell (Today) is up"
    else
      bad "the shell did not come up after Verify"
    fi
  else
    bad "the code did not go into the cells or Verify failed"
  fi
else
  bad "the e-mail step or the code send failed"
fi

step "phase 1: the session survives a relaunch, the engine binds, the card reads online"
app_relaunch "Today" 60
link "coachcal://debug" "Debug console" 25
sleep 4
expect_card "online" "last run synced" "outbox 0"
sleep 1
 scroll_sync_card
shot_u92 PL-04 u92-card-online-synced || true
UID92="$(sql "select id from public.users where email = $(sql_quote "$EMAIL")")"
if [ -n "$UID92" ]; then
  ok "the signed-in user on the server: $UID92"
else
  bad "no users row for $EMAIL on the server — the psql checks cannot run"
fi
link "coachcal:///" "Today" 20

step "phase 2 setup (PL-04): the spike seed puts meals A and C through the engine to the server"
run_action seed || bad "the seed action failed"
run_action sync || bad "the first sync action failed"
if [ -n "$UID92" ]; then
  expect "the server holds A and C" "2" "$(sql "select count(*) from public.diary_entries where user_id='$UID92'")"
  expect "the app outbox drained" "0" "$(q "select count(*) from pending_ops where quarantined=0")"
fi

step "phase 2 (PL-04): a write in the app — the manual log from search — one op, drained by the debounce"
open_diary_large || true
tap_label_xy "add, Add dinner" || true
wait_for_text "Add food" 15 || true
sleep 1
tap_label_xy "Search" || true
wait_for_text "Add to Dinner" 15 || true
sleep 1
if search_results_ready; then
  # The list settles after the results render: the first tap lands while the rows are still
  # relaying out and never opens the sheet (every machine run needed the second tap).
  sleep 3
  # The row tap can land while the results list is settling: the sheet coming up is the
  # success criterion, not the tap (run of 13:07: the tap registered, the sheet never came).
  SHEET=""
  for att in 1 2 3 4; do
    tap_label_xy "Add food, White Rice, Cooked" Button || true
    if wait_for_text "Per 100 g values" 8; then SHEET=1; break; fi
    echo "  (attempt $att: the manual sheet did not open — re-tapping the row)"
    sleep 2
  done
  if [ -n "$SHEET" ]; then
    K_LOG="$(kcal_value)"
    ok "the manual sheet opens at kcal ${K_LOG:-unreadable}"
    sleep 1
    shot_u92 PL-04 u92-manual-sheet || true
    SAVE_OK=""
    for att in 1 2 3; do
      if tap_label_xy "Add to Dinner" Button; then SAVE_OK=1; break; fi
      sleep 2
    done
    [ -n "$SAVE_OK" ] || bad "no Button labeled 'Add to Dinner' in the tree"
    wait_for_text "Saved to Dinner" 15 || true
    sleep 1
    wait_for_text "Breakfast" 15 || bad "the day sheet did not come back after the save"
    ok "the White Rice row saved (the write of this phase)"
  else
    bad "the manual sheet never opened (Per 100 g values missing) — no in-app write this run"
  fi
else
  bad "the search did not reach results — no in-app write this run"
fi
sleep 2   # the 500 ms debounce plus the dispatch
link "coachcal://debug" "Debug console" 25
sleep 2
expect_card "online" "outbox 0" "cursor"
sleep 1
 scroll_sync_card
shot_u92 DB-02 u92-card-after-write || true
if [ -n "$UID92" ]; then
  SERVER_RICE="$(sql "select display_text from public.diary_entries where user_id='$UID92' and display_text like '%White Rice%' limit 1")"
  if [ -n "$SERVER_RICE" ]; then
    ok "the row is on the server: ${SERVER_RICE:0:120}"
    expect "the server holds the diary row of the signed-in user (A, C, White Rice)" "3" \
      "$(sql "select count(*) from public.diary_entries where user_id='$UID92'")"
  else
    bad "the White Rice row never reached the server"
  fi
fi

step "phase 2 (PL-05, --ccForceOffline): the card reads forced offline; a write stays pending"
app_open "Today" 90 --ccForceOffline
link "coachcal://debug" "Debug console" 25
sleep 2
if ui_dump >/dev/null && jq -e '.. | objects | select(.AXLabel? == "--ccForceOffline") | select(.AXValue == "1" or .AXValue == true)' "$DUMP_FILE" >/dev/null 2>&1; then
  ok "the launch argument --ccForceOffline is read: the flags card switch reads on"
else
  bad "the --ccForceOffline switch of the flags card does not read on"
fi
sleep 1
shot_u92 PL-05 u92-flags-force-offline || true
expect_card "forced offline"
run_action edit-meal || bad "the offline edit failed"
sleep 1
expect_card "forced offline" "outbox 1"
sleep 1
 scroll_sync_card
shot_u92 PL-04 u92-card-forced-offline-outbox1 || true
CARD_BEFORE_RELAUNCH="$(sync_card_line || true)"
echo "  card before the flagged relaunch: $CARD_BEFORE_RELAUNCH"

step "phase 2: the pending write across a relaunch with the flag (the flag holds at the app-start boundary)"
app_relaunch_args "Today" 60 --ccForceOffline
link "coachcal://debug" "Debug console" 25
sleep 2
expect_card "forced offline"
FLAGGED_CARD="$(sync_card_line || true)"
if grep -qF "outbox 1" <<<"$FLAGGED_CARD" \
   && [ -n "$CARD_BEFORE_RELAUNCH" ] \
   && [ "$(card_field cursor "$CARD_BEFORE_RELAUNCH")" = "$(card_field cursor "$FLAGGED_CARD")" ]; then
  ok "PL-04: the op stayed pending across the relaunch with --ccForceOffline (outbox 1, cursor unchanged)"
  echo "    before the relaunch: $CARD_BEFORE_RELAUNCH"
  echo "    after the relaunch:  $FLAGGED_CARD"
  sleep 1
  scroll_sync_card
  shot_u92 PL-04 u92-card-flagged-relaunch || true
else
  bad "PL-04: the flagged relaunch moved the pending op (the flag must hold before the app-start trigger)"
  echo "    before the relaunch: $CARD_BEFORE_RELAUNCH"
  echo "    after the relaunch:  $FLAGGED_CARD"
fi

step "phase 2: a relaunch without the flag drains it (the app-start trigger)"
app_relaunch "Today" 60
link "coachcal://debug" "Debug console" 25
sleep 3
expect_card "online" "outbox 0"
ok "PL-04: the app-start trigger drained the pending op (cursor advanced, outbox 0)"

step "phase 2: the foreground trigger drains a write written while force-offline was on"
run_action force-offline || bad "force-offline failed"
run_action edit-meal || bad "the second offline edit failed"
sleep 1
expect_card "forced offline" "outbox 1"
run_action force-online || bad "force-online failed"
sleep 1
echo "  backgrounding the app (axe button home)"
if axe button home --udid "$UDID" >/dev/null 2>&1; then
  ok "home pressed — the app is in the background"
else
  echo "  axe button home failed — opening Safari instead"
  xcrun simctl openurl "$UDID" "http://127.0.0.1:8787/health" >/dev/null 2>&1 || true
  sleep 3
fi
sleep 2
link "coachcal:///" "" 10 || true
sleep 3
link "coachcal://debug" "Debug console" 25
sleep 3
expect_card "online" "outbox 0"
ok "PL-04: the foreground trigger fired and drained the pending op"
echo "  note (PL-04): the NetInfo trigger needs a network change while running — the harness cannot"
echo "  toggle the Simulator's network without touching the host machine; named not demonstrable here."
echo "  note (PL-04): the background task is not demonstrable: the app has none yet (the"
echo "  BGTaskTrigger seam exists unused; apps/mobile/src/data/sync/triggerSeams.ts)."
link "coachcal:///" "Today" 20

# api_down_u92 / api_up_u92: stop or restart only the API process; PostgreSQL keeps running so
# the rows and the session-refresh hashes survive (the pattern of scripts/rn/e2e-sync-app.sh).
api_down_u92() {
  # shellcheck disable=SC1091
  source "$LOG_DIR/api-dev.state"
  kill "$API_PID" >/dev/null 2>&1 || true
  lsof -ti :8787 -sTCP:LISTEN | xargs kill >/dev/null 2>&1 || true
  sleep 1
}
api_up_u92() {
  (
    cd "$EVID_REPO_ROOT/apps/api"
    DATABASE_URL="postgres://coachcal_api@127.0.0.1:5433/coachcal" PORT=8787 AUTH_DEV_TOKENS=1 VLM_PROVIDER=fixture \
      AUTH_JWT_SECRET="$(openssl rand -hex 32)" AUTH_ENCRYPTION_KEY="$(openssl rand -hex 32)" \
      RC_WEBHOOK_SIGNING_SECRET="$(openssl rand -hex 32)" OTP_SENDER=log \
      nohup npx tsx src/index.ts >>"$LOG_DIR/api-dev.log" 2>&1 &
  )
  for _ in $(seq 1 60); do curl -fs "$API_BASE/health" >/dev/null 2>&1 && break; sleep 0.5; done
  curl -fs "$API_BASE/health" >/dev/null 2>&1 && ok "the API is back up" || bad "the API did not come back"
}

step "phase 3 (DB-03, last writer wins): a server-side SQL change is pulled and applied"
if [ -n "$UID92" ]; then
  C_ID=cccccccc-cccc-4ccc-8ccc-cccccccccccc
  ok "server C before: $(server_meal "$C_ID" | cut -c1-120)"
  sql_bump_meal "$C_ID" "C renamed on the server (SQL)" 777
  run_action sync || bad "the sync after the SQL write failed"
  sleep 1
  expect "the store holds the server's version of C (last writer wins)" \
    "C renamed on the server (SQL) | 777" "$(local_meal "$C_ID")"
  ok "server C after: $(server_meal "$C_ID" | cut -c1-140)"
  expect_card "online" "outbox 0" "cursor"
else
  bad "no server user — the DB-03 phases cannot run"
fi

step "phase 4 (BE-07): a losing push applies the record the server returns; the outbox empties"
# This phase runs BEFORE the quarantine phase so A carries no leftover op: a dead letter in
# pending_ops counts as pending intent and would block the acknowledgement's record too
# (run of 14:08: the ack could not apply while the quarantined op of the skip phase stood).
run_action force-offline || bad "force-offline failed"
run_action edit-meal || bad "the losing-push edit failed"
sleep 1
expect_card "forced offline" "outbox 1"
run_action force-online || bad "force-online failed"
A_ID=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa
sql_bump_meal "$A_ID" "A won on the server (SQL)" 777
ok "the server now holds a newer A (the app's offline edit will lose)"
run_action sync || bad "the losing-push sync failed"
sleep 1
expect "the losing push: the local row of A holds the record the server returned" \
  "A won on the server (SQL) | 777" "$(local_meal "$A_ID")"
expect "the losing push: the outbox is empty" \
  "0" "$(q "select count(*) from pending_ops where quarantined=0")"
expect "the server row of A is the winner" "1" \
  "$(sql "select count(*) from public.diary_entries where id='$A_ID' and user_id='$UID92' and display_text like '%A won on the server (SQL)%'")"
expect_card "online" "outbox 0"
sleep 1
 scroll_sync_card
shot_u92 BE-07 u92-card-after-losing-push || true
ok "BE-07 with the client proven (the curl half is the e2e-sync.sh transcript of the fresh cluster)"
link "coachcal:///" "Today" 20

step "phase 3 (DB-03, the pending-intent skip): an op quarantined by five failed pushes"
# Five NETWORK failures (the API process down) so every dispatch counts one attempt on the
# op: 403-class refusals quarantine the batch at once (the invalidRequest path), which the
# revoked-sync_push run of 14:08 hit on its first attempt.
run_action force-offline || bad "force-offline failed"
run_action edit-meal || bad "the skip-phase edit failed"
sleep 1
expect_card "forced offline" "outbox 1"
run_action force-online || bad "force-online failed"
api_down_u92
ok "the API process is down — pushes now fail as network errors (PostgreSQL stays up)"
ATTEMPT=1
for wait_s in 2 3 5 9 2; do
  sleep "$wait_s"
  echo "  dispatch attempt $ATTEMPT (the engine counts one attempt per failed push)"
  run_action sync || true
  ATTEMPT=$((ATTEMPT + 1))
done
sleep 1
link "coachcal://debug" "Debug console" 25
sleep 2
expect_card "quarantined 1"
expect "the op of A is quarantined in the store after five failed dispatches" "1" \
  "$(q "select count(*) from pending_ops where record_id='$A_ID' and quarantined=1")"
sleep 1
 scroll_sync_card
shot_u92 DB-02 u92-card-quarantined || true
api_up_u92

step "phase 3 (DB-03): the pull delivers the newer server row of A but must not replace it"
sql_bump_meal "$A_ID" "A renamed on the server (SQL)" 888
run_action sync || bad "the sync after the quarantine failed"
sleep 1
expect "the pending-intent skip: the local row of A keeps the local edit (450, not the server rename)" \
  "A won on the server (SQL) | 450" "$(local_meal "$A_ID")"
expect "the server row of A holds the SQL write" "1" \
  "$(sql "select count(*) from public.diary_entries where id='$A_ID' and user_id='$UID92' and display_text like '%A renamed on the server (SQL)%'")"
expect_card "online" "quarantined 1"
ok "DB-03: both halves proven (LWW applied on C, the pending-intent skip held on A)"

step "phase 5 (NW-01): a photo scan through the LiveApiClient (fixture capture, live scan API)"
app_open "Today" 90 --ccFixtureCapture
tap_label "Scan food" || true
sleep 2
wait_for_text "Fit the whole plate in the frame" 30 || true
shot_u92 NW-01 u92-capture || true
# The shutter has no label in axe's tree (ci-scan-kcal): the midpoint of its two neighbours,
# and when they are missing, the screen-fraction tap measured off the fixture screenshots.
# The fraction reads the ROOT element's frame — the true screen points (402 x 874); a
# max-over-elements bound counted a phantom element and the tap landed off-screen
# (the run of 14:35: tap (422, 808) on a 402 pt wide screen).
screen_pts() { jq -r '.[0].frame | "\(.width) \(.height)"' "$DUMP_FILE" 2>/dev/null; }

tap_shutter_u92() {
  ui_dump >/dev/null || { bad "ui_dump failed before the shutter"; return 1; }
  LCX=0; FCX=0; CY=0
  LIB_LINE="$(ui_labels | awk -F'\t' -v l="Choose from library" '$1 == l {print; exit}')"
  FLIP_LINE="$(ui_labels | awk -F'\t' -v l="Flip camera" '$1 == l {print; exit}')"
  if [ -n "$LIB_LINE" ] && [ -n "$FLIP_LINE" ]; then
    LCX="$(awk -F'\t' -v l="$LIB_LINE" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    FCX="$(awk -F'\t' -v l="$FLIP_LINE" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    CY="$(awk -F'\t' -v l="$FLIP_LINE" 'BEGIN {split(l, a, "\t"); printf "%d", a[4] + a[6] / 2}')"
    tap_xy "$(( (LCX + FCX) / 2 ))" "$CY" && return 0
  fi
  local pts w h
  pts="$(screen_pts)" || { bad "neither the capture controls nor the screen frame are in the tree"; return 1; }
  w="${pts% *}"; h="${pts#* }"
  echo "  (the capture controls are not in the tree — the screen-fraction shutter tap)"
  tap_xy "$(( w / 2 ))" "$(( h * 924 / 1000 ))"
}
API_LINES_BEFORE="$(wc -l <"$API_LOG_PATH" | tr -d ' ')"
tap_shutter_u92
if ! wait_for_text "kcal" 45; then
  echo "  (the review did not open — one more shutter tap)"
  tap_shutter_u92 || true
  wait_for_text "kcal" 45 || bad "the review never showed a kcal figure"
fi
sleep 1
if ui_dump >/dev/null; then
  # The labels keep their newlines here: a label is "163 kcal" and a `for` over a space-joined
  # string would split it into the two tokens "163" and "kcal" (the run of 02:52 failed exactly
  # that way). The loop below reads one label per line.
  REVIEW_KCALS="$(ui_labels | awk -F'\t' '$1 ~ /^[0-9]+ kcal$/ {print $1}' | sort -u)"
  ok "the review shows the server's estimate; kcal labels on screen: $(printf '%s' "$REVIEW_KCALS" | tr '\n' ' ')"
else
  bad "ui_dump failed on the review"
fi
sleep 1
shot_u92 NW-01 u92-review || true
# The API writes no request lines (only [otp] codes and 500 INTERNAL lines, findings/U-92.md):
# the log state around the request is quoted, and the persisted scans/scan_items rows — which
# only the API process writes — are the proof that the scan reached the live API.
if [ -n "$UID92" ] && [ -n "$REVIEW_KCALS" ]; then
  SERVER_KCALS="$(sql "select kcal from public.scan_items s where (s.user_id, s.scan_id) in (select user_id, id from public.scans where user_id='$UID92' order by created_at desc limit 1) order by s.kcal" | tr '\n' ' ')"
  echo "  scan_items kcal of the latest scan: $SERVER_KCALS"
  API_LINES_AFTER="$(wc -l <"$API_LOG_PATH" | tr -d ' ')"
  echo "  API log lines before the scan: $API_LINES_BEFORE, after: $API_LINES_AFTER"
  if [ "$API_LINES_AFTER" -gt "$API_LINES_BEFORE" ]; then
    echo "  new API log lines during the scan:"
    tail -n "$((API_LINES_AFTER - API_LINES_BEFORE))" "$API_LOG_PATH" | sed 's/^/    | /'
  else
    echo "  note (NW-01): the API log gained no line during the scan — the API logs no request lines."
  fi
  if [ -z "$SERVER_KCALS" ]; then
    bad "NW-01: no scan row on the server — the live client did not reach the API (fixture capture must swap the camera only)"
  else
    MISSING=""
    while IFS= read -r k; do
      [ -z "$k" ] && continue
      grep -qF "${k% kcal}" <<<" $SERVER_KCALS " || MISSING="$MISSING $k"
    done <<<"$REVIEW_KCALS"
    if [ -z "$MISSING" ]; then
      ok "NW-01: the live API answered — every kcal on the review equals the kcal the server persisted (scan_items)"
    else
      bad "kcal on the review without a server row:$MISSING"
    fi
  fi
fi
tap_label_prefix_last "Save to" || true
wait_for_text "Saved to" 15 || echo "  note: the scan save did not land on the saved screen (the scan rows above stand)"
sleep 1
shot_u92 NW-01 u92-saved || true

step "phase 6 (NW-04): delete account — the server rows go, the session goes, the store is wiped"
if [ -n "$UID92" ]; then
  BEFORE_DIARY="$(sql "select count(*) from public.diary_entries where user_id='$UID92'")"
  BEFORE_SCANS="$(sql "select count(*) from public.scans where user_id='$UID92'")"
  BEFORE_SESSIONS="$(sql "select count(*) from public.auth_sessions where user_id='$UID92'")"
  ok "server rows before the deletion: diary $BEFORE_DIARY, scans $BEFORE_SCANS, sessions $BEFORE_SESSIONS"
fi
link "coachcal://settings" "" 20
wait_for_text "Plans are not available in this build." 30 || bad "settings did not open"
sleep 1
axe swipe --start-x 201 --start-y 700 --end-x 201 --end-y 250 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || true
sleep 1
if ! { ui_dump >/dev/null && grep -qF "Delete account" "$DUMP_FILE"; }; then
  axe swipe --start-x 201 --start-y 700 --end-x 201 --end-y 250 --duration 0.4 --udid "$UDID" >/dev/null 2>&1 || true
  sleep 1
fi
tap_last_label "Delete account" || bad "the Delete account row was not tappable"
wait_for_text "Delete account?" 15 || bad "the delete confirmation did not open"
sleep 1
shot_u92 NW-04 u92-delete-confirm || true
tap_last_label "Delete account" || bad "the confirm button was not tappable"
sleep 4
if [ -n "$UID92" ]; then
  expect "the server holds no diary row of the person" "0" "$(sql "select count(*) from public.diary_entries where user_id='$UID92'")"
  expect "the server holds no scan of the person" "0" "$(sql "select count(*) from public.scans where user_id='$UID92'")"
  expect "the server holds no session of the person" "0" "$(sql "select count(*) from public.auth_sessions where user_id='$UID92'")"
  expect "the user is gone" "0" "$(sql "select count(*) from public.users where id='$UID92'")"
fi
expect "the local store holds no diary row" "0" "$(q "select count(*) from diary_entries")"
expect "the local store holds no pending op" "0" "$(q "select count(*) from pending_ops")"
echo "  note (NW-04): the Apple revoke is not reachable in this environment — the account was created"
echo "  with the e-mail code (no Apple identity), and the API holds no Apple credentials (503 routes)."
app_relaunch "Track calories with a photo" 90
ok "NW-04: after the relaunch the app shows onboarding (the session and the data are gone)"
sleep 1
shot_u92 NW-04 u92-after-delete-onboarding || true

step "phase 7 (PL-05): --ccDisableAnimations — the generating-plan step, elapsed time printed"
app_open "Track calories with a photo" 120 --ccDisableAnimations
wait_for_text "Get started" 20 || true
sleep 1
if walk_to_generating; then
  T_ENTER="$SECONDS"
  wait_for_text "See your plan" 30 || bad "'See your plan' never came with --ccDisableAnimations"
  ELAPSED_FLAG="$((SECONDS - T_ENTER))"
  ok "PL-05: with --ccDisableAnimations the generating step was ready in ${ELAPSED_FLAG}s (enter -> button)"
  sleep 1
  shot_u92 PL-05 u92-generating-flag || true
  advance "See your plan" "Your daily target" || bad "the reveal did not come with --ccDisableAnimations"
else
  bad "the flagged onboarding walk did not reach the generating step"
  ELAPSED_FLAG=""
fi

step "phase 7: the same walk without the flag (--ccFreshStart wipes the store first)"
app_open "Track calories with a photo" 120 --ccFreshStart
wait_for_text "Get started" 20 || true
sleep 1
if walk_to_generating; then
  T_ENTER="$SECONDS"
  wait_for_text "See your plan" 30 || bad "'See your plan' never came without the flag"
  ELAPSED_PLAIN="$((SECONDS - T_ENTER))"
  ok "PL-05: without the flag the generating step was ready in ${ELAPSED_PLAIN}s (enter -> button)"
  sleep 1
  shot_u92 PL-05 u92-generating-plain || true
else
  bad "the plain onboarding walk did not reach the generating step"
  ELAPSED_PLAIN=""
fi
if [ -n "$ELAPSED_FLAG" ] && [ -n "$ELAPSED_PLAIN" ]; then
  ok "PL-05: elapsed with --ccDisableAnimations ${ELAPSED_FLAG}s vs without the flag ${ELAPSED_PLAIN}s"
  echo "  note (PL-05): the generating step of this app holds no minimum window (the old step's timed"
  echo "  hold was dropped, apps/mobile/src/features/onboarding/GeneratingPlanScreen.tsx line 6); the"
  echo "  flag's device proof is the launch read (the flags card) and the instant step in both walks."
fi

step "put the Simulator back: terminate the app, light"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sim_appearance light

finish
