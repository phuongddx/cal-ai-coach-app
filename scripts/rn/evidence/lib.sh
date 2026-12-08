#!/usr/bin/env bash
# lib.sh — the reusable evidence harness for the React Native migration (unit U-14).
#
# Sourced by scripts/rn/evidence/run-all.sh and every flow under scripts/rn/evidence/flows/.
# Boots the Simulator, installs the already-built dev client, serves the JavaScript from THIS
# worktree with Metro on 8081, drives the app with `axe`, and saves screenshots and transcripts
# under docs/rn-migration/evidence/.
#
# Behavior contract (brief U-14, spec section 9):
# - a failed expectation prints "FAIL", raises FAILS, and the flow goes on;
# - only a broken Simulator, Metro or app is fatal: exit code 90, run-all stops;
# - screenshots: full-size file under docs/rn-migration/evidence/tmp/ (git-ignored), a copy
#   under 2 MB at docs/rn-migration/evidence/<parity-id>/<name>.png;
# - safe under `set -euo pipefail` when every call is checked (`if`, `||`, `&&`); the library
#   itself only sets `set -uo pipefail`.

set -uo pipefail

export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8

# Repo root (scripts/rn/evidence/lib.sh -> three levels up). Independent of the caller's cwd.
EVID_REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
# The evidence Simulator is found by name (scripts/rn/sim-udid.sh); SIM_UDID overrides the lookup.
# shellcheck source=../sim-udid.sh
source "$(dirname "${BASH_SOURCE[0]}")/../sim-udid.sh"
# U-94: _bounded and tree_is_empty, shared with the seed step of rn-evidence.yml.
# shellcheck source=tree.sh
source "$(dirname "${BASH_SOURCE[0]}")/tree.sh"
UDID="${SIM_UDID:-$(sim_udid)}"
[ -n "$UDID" ] || { echo "FAIL fatal: no available 'iPhone 17 Pro' on iOS 26.4 (see scripts/rn/sim-udid.sh)"; exit 90; }
BUNDLE_ID="${APP_BUNDLE_ID:-com.nextlabs.coachcal}"
# The built Debug dev client (read only, built by the native unit; never rebuilt here).
APP_PATH="${COACHCAL_APP_PATH:-/Users/ddphuong/Projects/next-labs/cal-ai-coach-app/.worktrees/rn-native/apps/mobile/build-output/CoachCal-dev.app}"
DEV_CLIENT_URL="exp+coachcal://expo-development-client/?url=http%3A%2F%2Flocalhost%3A${METRO_PORT:-8081}"
METRO_PORT="${METRO_PORT:-8081}"
METRO_STATUS_URL="http://localhost:$METRO_PORT/status"

LOG_DIR="${COACHCAL_LOG_DIR:-/private/var/folders/nn/n6wtxkdd3n10d78wf4xmygrm0000gp/T/opencode/rn-logs}"
EV_DIR="$EVID_REPO_ROOT/docs/rn-migration/evidence"
TMP_DIR="$EV_DIR/tmp"
TRANSCRIPTS_DIR="$EV_DIR/transcripts"
DUMP_FILE="$TMP_DIR/ui-dump.json"
METRO_LOG="${METRO_LOG:-$LOG_DIR/u14-metro.log}"
METRO_PID_FILE="${METRO_PID_FILE:-$LOG_DIR/u14-metro.pid}"
# U-94: how long a wait for a title goes on past its own limit while the JavaScript of the app has
# started (binding-started in the Metro log) and the first render has not come yet.
CC_FIRST_RENDER_CAP="${CC_FIRST_RENDER_CAP:-240}"
# U-94: attempts of app_open / app_relaunch; every attempt after the first is a fresh process.
CC_LAUNCH_ATTEMPTS="${CC_LAUNCH_ATTEMPTS:-3}"
# U-94: seconds after a launch without a first-render before app_open / app_relaunch start a fresh
# process (trigger "no-first-render"; the last attempt keeps waiting up to CC_FIRST_RENDER_CAP).
# U-104: that trigger fires at this limit only for a process that never asked for the bundle (no
# binding-started and no "iOS Bundled" line since the launch); a process whose bundle was served is
# given CC_FIRST_RENDER_CAP before the trigger fires.
CC_RENDER_RELAUNCH="${CC_RENDER_RELAUNCH:-120}"
# U-94: the empty-tree trigger: the tree is empty on two dumps this many seconds apart, and at least
# CC_EMPTY_AFTER_RENDER seconds after the first-render line.
CC_EMPTY_GAP="${CC_EMPTY_GAP:-10}"
CC_EMPTY_AFTER_RENDER="${CC_EMPTY_AFTER_RENDER:-30}"
# U-94: one `axe describe-ui` gets this long; a call that hangs is killed instead of eating the wait.
CC_AXE_TIMEOUT="${CC_AXE_TIMEOUT:-60}"

FATAL=90
FAILS=0

mkdir -p "$TMP_DIR" "$TRANSCRIPTS_DIR" "$LOG_DIR"

# --- transcript helpers (same style as scripts/rn/e2e-sync-app.sh) -----------------------------

step() { echo; echo "=== $1 ==="; }
ok() { echo "  ok: $1"; }
bad() { echo "  FAIL: $1"; FAILS=$((FAILS + 1)); }
expect() { if [ "$2" = "$3" ]; then ok "$1 ($3)"; else bad "$1 — expected [$2], got [$3]"; fi; }

# Only for a broken Simulator, Metro or app: stops run-all (exit code 90).
fatal() { echo "  FATAL: $1" >&2; exit "$FATAL"; }

# --- Simulator --------------------------------------------------------------------------------

sim_boot() {
  local state
  state="$(xcrun simctl list devices | grep "$UDID")" || fatal "simulator $UDID not found"
  if grep -q '(Booted)' <<<"$state"; then
    ok "simulator already booted"
  else
    step "booting the simulator"
    xcrun simctl boot "$UDID" || fatal "xcrun simctl boot failed"
    ok "boot command sent"
  fi
  xcrun simctl bootstatus "$UDID" -b >/dev/null || fatal "simulator did not finish booting"
  ok "simulator ready ($UDID)"
}

sim_appearance() {
  local mode="$1"
  xcrun simctl ui "$UDID" appearance "$mode" || fatal "simctl ui appearance $mode failed"
  ok "appearance $mode"
}

# --- Hardware keyboard (U-101) -------------------------------------------------------------------
# Simulator.app's "Connect Hardware Keyboard" (the preference ConnectHardwareKeyboard of
# com.apple.iphonesimulator; a missing key means connected) parks the software keyboard below the
# screen, so a focused field never shows it (SC-05 of ember-u-72e). The harness owns the setting:
# hwkbd_disconnect before the first flow, hwkbd_restore in the exit trap of run-all.sh. The value
# before the run is kept in a file, so the restore works from another shell and after a crash.
# Neither function ever fails a run (rc 0, errors become a note).
# On a machine without Simulator.app (U-101, Xcode 27: the device is booted by simctl and no host
# preference is read) the software keyboard is hidden by the device's own setting, the keyboard
# preference AutomaticMinimizationEnabled (read by the app at launch): the same two functions set it
# to false for the run and put it back, whether or not Simulator.app runs.
HWKBD_DOMAIN="${HWKBD_DOMAIN:-com.apple.iphonesimulator}"
HWKBD_KEY="ConnectHardwareKeyboard"
HWKBD_PREV_FILE="${HWKBD_PREV_FILE:-$TMP_DIR/hwkbd-previous}"   # "1", "0" or "missing"
HWKBD_DEV_PREV_FILE="${HWKBD_DEV_PREV_FILE:-$TMP_DIR/hwkbd-device-previous}"   # same, for the device
HWKBD_DEV_DOMAIN="com.apple.keyboard.preferences"
HWKBD_DEV_KEY="AutomaticMinimizationEnabled"

# Simulator.app is read at launch only: quit it (the booted devices keep running), write the value,
# open it again on the run's device and wait until the device is booted. Returns 1 on a timeout.
_hwkbd_restart_simulator() {
  local waited
  osascript -e 'quit app "Simulator"' >/dev/null 2>&1 || true
  for waited in $(seq 1 30); do
    pgrep -x Simulator >/dev/null 2>&1 || break
    sleep 1
  done
  if pgrep -x Simulator >/dev/null 2>&1; then
    echo "  note: Simulator.app did not quit within 30 s; the value takes effect at its next launch"
    return 1
  fi
  return 0
}

_hwkbd_host_disconnect() {
  local cur waited
  cur="$(defaults read "$HWKBD_DOMAIN" "$HWKBD_KEY" 2>/dev/null)" || cur="missing"
  if [ -f "$HWKBD_PREV_FILE" ]; then
    # A run that was killed left its value here: that is the user's setting, not the current 0.
    echo "  note: a previous run left the hardware keyboard value $(cat "$HWKBD_PREV_FILE") unrestored; this run restores it"
  elif [ "$cur" = "0" ]; then
    echo "note: hardware keyboard already disconnected"
    return 0
  else
    printf '%s\n' "$cur" >"$HWKBD_PREV_FILE" 2>/dev/null || true
  fi
  [ "$cur" = "0" ] && return 0
  if pgrep -x Simulator >/dev/null 2>&1; then
    _hwkbd_restart_simulator || true
    defaults write "$HWKBD_DOMAIN" "$HWKBD_KEY" -bool false 2>/dev/null || echo "  note: could not write the hardware keyboard preference"
    open -a Simulator --args -CurrentDeviceUDID "$UDID" >/dev/null 2>&1 || echo "  note: Simulator.app did not open again"
    for waited in $(seq 1 30); do pgrep -x Simulator >/dev/null 2>&1 && break; sleep 1; done
    _bounded 120 xcrun simctl bootstatus "$UDID" -b >/dev/null 2>&1 || echo "  note: bootstatus of $UDID did not finish in 120 s"
  else
    # No Simulator.app (a GitHub runner: the device is booted by simctl): the value is for its next launch.
    defaults write "$HWKBD_DOMAIN" "$HWKBD_KEY" -bool false 2>/dev/null || echo "  note: could not write the hardware keyboard preference"
  fi
  echo "note: hardware keyboard connected: disconnected for this run (the value is restored at the end)"
  return 0
}

# The device's own setting (needs the device booted). Same file-backed previous value.
_hwkbd_device_disconnect() {
  local cur
  cur="$(_bounded 30 xcrun simctl spawn "$UDID" defaults read "$HWKBD_DEV_DOMAIN" "$HWKBD_DEV_KEY" 2>/dev/null)" || cur="missing"
  if [ -f "$HWKBD_DEV_PREV_FILE" ]; then
    echo "  note: a previous run left the device keyboard value $(cat "$HWKBD_DEV_PREV_FILE") unrestored; this run restores it"
    return 0
  fi
  [ "$cur" = "0" ] && return 0
  printf '%s\n' "$cur" >"$HWKBD_DEV_PREV_FILE" 2>/dev/null || true
  if _bounded 30 xcrun simctl spawn "$UDID" defaults write "$HWKBD_DEV_DOMAIN" "$HWKBD_DEV_KEY" -bool false >/dev/null 2>&1; then
    echo "note: software keyboard kept on screen: the device's automatic minimization is off for this run (the value is restored at the end)"
  else
    rm -f "$HWKBD_DEV_PREV_FILE" 2>/dev/null || true
    echo "  note: could not write the device keyboard preference"
  fi
}

hwkbd_disconnect() {
  _hwkbd_host_disconnect || true
  _hwkbd_device_disconnect || true
  return 0
}

# Put the value of before the run back (delete the key when it was missing). Simulator.app stays
# running as it is. Does nothing when hwkbd_disconnect changed nothing.
hwkbd_restore() {
  local prev
  hwkbd_restore_device || true
  [ -f "$HWKBD_PREV_FILE" ] || return 0
  prev="$(cat "$HWKBD_PREV_FILE" 2>/dev/null)"
  case "$prev" in
    1) defaults write "$HWKBD_DOMAIN" "$HWKBD_KEY" -bool true 2>/dev/null ;;
    0) defaults write "$HWKBD_DOMAIN" "$HWKBD_KEY" -bool false 2>/dev/null ;;
    *) defaults delete "$HWKBD_DOMAIN" "$HWKBD_KEY" >/dev/null 2>&1 ;;
  esac
  case "$prev" in
    1) echo "note: hardware keyboard restored to connected" ;;
    0) echo "note: hardware keyboard restored to disconnected" ;;
    *) echo "note: hardware keyboard restored to its default (the key was missing; deleted)" ;;
  esac
  rm -f "$HWKBD_PREV_FILE" 2>/dev/null || true
  return 0
}

hwkbd_restore_device() {
  local prev
  [ -f "$HWKBD_DEV_PREV_FILE" ] || return 0
  prev="$(cat "$HWKBD_DEV_PREV_FILE" 2>/dev/null)"
  case "$prev" in
    1) _bounded 30 xcrun simctl spawn "$UDID" defaults write "$HWKBD_DEV_DOMAIN" "$HWKBD_DEV_KEY" -bool true >/dev/null 2>&1 ;;
    0) _bounded 30 xcrun simctl spawn "$UDID" defaults write "$HWKBD_DEV_DOMAIN" "$HWKBD_DEV_KEY" -bool false >/dev/null 2>&1 ;;
    *) _bounded 30 xcrun simctl spawn "$UDID" defaults delete "$HWKBD_DEV_DOMAIN" "$HWKBD_DEV_KEY" >/dev/null 2>&1 ;;
  esac
  echo "note: device keyboard setting restored (${prev})"
  rm -f "$HWKBD_DEV_PREV_FILE" 2>/dev/null || true
  return 0
}

# --- Metro marker (U-94) -------------------------------------------------------------------------
# The app logs `"event":"binding-started"` when its JavaScript runs and `"event":"first-render"`
# when the first screen commits (spikeLog lines in METRO_LOG). A wait that knows where the log stood
# before a launch can tell a slow launch (started, not rendered) from a dead one (not even started).
# The marker is a line count, kept in globals: call metro_mark directly, never inside $( ).
METRO_MARK=0        # lines of METRO_LOG before the current attempt
METRO_CALL_MARK=0   # lines of METRO_LOG before the first attempt of the current app_open / app_relaunch
WAIT_POLLS=0        # ui_dump calls of the last _wait_title
WAIT_SLOWEST=0      # seconds of its slowest ui_dump (a slow axe on a loaded runner overruns the wait's own limit)
WAIT_TRIGGER=""     # why the last _wait_title ended without the title: no-first-render, empty-tree or timeout
WAIT_TRIGGERS=""    # set by the callers that can relaunch: "both" (attempts remain) or "empty" (the last attempt)
LAUNCH_AT=0         # SECONDS at the start of the current process launch
TRIGGERS_FIRED=""   # "attempt N: trigger; ..." of the current app_open / app_relaunch, printed at the FATAL

metro_lines() { if [ -f "$METRO_LOG" ]; then wc -l <"$METRO_LOG" | tr -d ' '; else echo 0; fi; }
metro_mark() { METRO_MARK="$(metro_lines)"; }
# The lines written since the marker (argument: another marker, default METRO_MARK).
metro_new_lines() { [ -f "$METRO_LOG" ] || return 0; tail -n +"$((${1:-$METRO_MARK} + 1))" "$METRO_LOG"; }
# metro_count <event> [mark]: how many `"event":"<event>"` lines came after the marker.
metro_count() { metro_new_lines "${2:-$METRO_MARK}" | grep -ac "\"event\":\"$1\"" || true; }
# U-104: how many entry bundles Metro served after the marker ("iOS Bundled 513ms ..." lines). A
# process that asked for the bundle is slow, not wedged.
metro_served() { metro_new_lines "${1:-$METRO_MARK}" | grep -ac 'iOS Bundled' || true; }

# The evidence a launch that never showed its screen leaves behind: the Metro lines since the mark
# (tail 40), the counts of binding-started and first-render, whether the app process is alive, and a
# screenshot at evidence/tmp/FATAL-<flow>-<step>.png. Everything is best effort.
#   _wedge_report <step label> [mark]
_wedge_report() {
  local label="$1" mark="${2:-$METRO_CALL_MARK}" flow step_id png procs alive
  flow="$(basename "${CC_FLOW:-${0:-flow}}" .sh)"
  step_id="$(printf '%s' "$label" | tr -c 'A-Za-z0-9._\n-' '-' | tr -s '-')"
  png="$TMP_DIR/FATAL-$flow-$step_id.png"
  echo "  --- launch evidence ($flow / $label) ---"
  echo "  binding-started since the marker: $(metro_count binding-started "$mark")"
  echo "  first-render since the marker:    $(metro_count first-render "$mark")"
  echo "  last wait: $WAIT_POLLS accessibility dumps, the slowest took ${WAIT_SLOWEST}s"
  echo "  relaunch triggers fired: ${TRIGGERS_FIRED:-none}"
  if tree_is_empty "$DUMP_FILE"; then echo "  the last accessibility dump is an empty tree (no label of the app)"; fi
  procs="$(_bounded 20 xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -i coachcal || true)"
  if [ -z "$procs" ]; then
    echo "  app process: not in launchctl list (not running)"
  else
    alive="no"
    if awk '$1 ~ /^[0-9]+$/ {found = 1} END {exit !found}' <<<"$procs"; then alive="yes"; fi
    echo "  app process alive: $alive"
    sed 's/^/    launchctl: /' <<<"$procs"
  fi
  echo "  metro lines since the marker (last 40 of $(metro_new_lines "$mark" | wc -l | tr -d ' ')):"
  metro_new_lines "$mark" | tail -n 40 | cut -c1-300 | sed 's/^/    | /'
  if [ -s "$DUMP_FILE" ]; then
    echo "  labels in the last accessibility dump (first 15):"
    ui_labels 2>/dev/null | cut -f1,2,5 | head -n 15 | sed 's/^/    | /'
  fi
  if _bounded 30 xcrun simctl io "$UDID" screenshot "$png" >/dev/null 2>&1; then
    echo "  screenshot: $png"
  else
    echo "  screenshot failed: $png"
  fi
}

# --- app ---------------------------------------------------------------------------------------

app_install_fresh() {
  [ -d "$APP_PATH" ] || fatal "built app missing: $APP_PATH"
  step "fresh install of the built dev client"
  xcrun simctl uninstall "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
  xcrun simctl install "$UDID" "$APP_PATH" || fatal "simctl install failed"
  ok "uninstalled + installed $BUNDLE_ID"
  ok "app: $APP_PATH"
}

# Tap the system "Open in CoachCal?" dialog away when it is there. The dialog is native, so
# `axe tap --label Open` works on it (it is the glass in-app surfaces that ignore label taps).
# The dialog can be slow to appear when the simulator sits on the home screen, so keep trying
# for ~10 s; taps without the dialog just fail silently.
dismiss_open_dialog() {
  local i tapped=1
  for i in $(seq 1 20); do
    if axe tap --label Open --udid "$UDID" >/dev/null 2>&1; then
      ok "tapped the Open dialog button"
      tapped=0
      break
    fi
    sleep 0.5
  done
  return "$tapped"
}

# Internal: wait for a screen title, no FAIL bookkeeping (used by the retrying app_open).
# A title proves a screen mounted. Verified on iOS 26.4: during the tab-switch transition the
# incoming title can be reported at an intermediate y (< 200) before it settles (placeholder
# titles settle at y ~ 408), and on the home screen bottom elements report bogus small y. So a
# title that names a tab only counts once it sits below y=200, or (U-79: the real screens put their
# title at y ~ 100) when it is not a tab-bar RadioButton and sits below y=60; Heading titles (Today header,
# nav header) and non-tab titles count anywhere in the content area (y < 700).
#
# U-94: the wait reads the Metro lines written since the marker (metro_mark) while it polls.
# `binding-started` = the JavaScript of the app started; `first-render` = the screen rendered. While
# the first was seen and the second was not, the wait goes on past its own `sec` up to
# CC_FIRST_RENDER_CAP seconds from its start (a slow runner needs minutes to render a bundle it
# already runs), with one note in the transcript. Without binding-started the limit stays `sec`:
# nothing runs, and the caller relaunches the process. Once first-render came, the extension ends:
# the title gets its own `sec` (counted from the start) or 15 s from the render, whichever is later.
#
# Two triggers end the wait early with rc 2 and WAIT_TRIGGER set, for a caller that relaunches
# (WAIT_TRIGGERS, set by _wait_launched; empty for expect_title, link and the rest):
#   no-first-render  no first-render CC_RENDER_RELAUNCH s (120) after the launch (LAUNCH_AT), when
#                    neither binding-started nor a served bundle ("iOS Bundled") was seen since
#                    the marker (U-104: the process never asked for the bundle); if one of them was
#                    seen, CC_FIRST_RENDER_CAP s (240) after the launch. Only when WAIT_TRIGGERS is
#                    "both", i.e. an attempt remains.
#   empty-tree       first-render came, and tree_is_empty held on two consecutive dumps at least
#                    CC_EMPTY_GAP s (10) apart, and CC_EMPTY_AFTER_RENDER s (30) have passed since the
#                    first-render line. The app rendered; the tree axe returns does not show it (the
#                    wedge of run 46357625949), and no wait helps: a fresh process does.
# rc 1 = the limit passed (WAIT_TRIGGER=timeout), rc 0 = the title is there.
_wait_title() {
  local text="$1" sec="${2:-15}" start="$SECONDS" deadline="$((SECONDS + ${2:-15}))" hit tabs dump_ok
  local cap="$CC_FIRST_RENDER_CAP" bound_at="" served_at="" rendered_at="" noted=0 dump_start empty_first="" empty_n=0 limit
  WAIT_POLLS=0
  WAIT_SLOWEST=0
  WAIT_TRIGGER=""
  while (( SECONDS < deadline )); do
    if [ -z "$rendered_at" ]; then
      if [ "$(metro_count first-render)" -gt 0 ]; then
        rendered_at="$SECONDS"
        # The extension past `sec` was for the render; the title gets its own limit, or 15 s from the
        # render, whichever is later.
        deadline="$((start + ${2:-15}))"
        if (( deadline < SECONDS + 15 )); then deadline="$((SECONDS + 15))"; fi
      else
        if [ -z "$bound_at" ] && [ "$(metro_count binding-started)" -gt 0 ]; then
          bound_at="$((SECONDS - start))"
        fi
        if [ -z "$served_at" ] && [ "$(metro_served)" -gt 0 ]; then
          served_at="$((SECONDS - start))"
        fi
        if [ -n "$bound_at" ] || [ -n "$served_at" ]; then
          if (( deadline < start + cap )); then deadline="$((start + cap))"; fi
          if [ "$noted" -eq 0 ]; then
            if [ -n "$bound_at" ] && (( SECONDS - start - bound_at >= 5 )); then
              echo "  note: bundle started at +${bound_at}s, waiting for the first render (up to ${cap}s)"
              noted=1
            elif [ -z "$bound_at" ]; then
              echo "  note: bundle served at +${served_at}s, waiting for the first render (up to ${cap}s)"
              noted=1
            fi
          fi
        fi
        # U-104: a process that asked for the bundle gets the cap before this trigger fires.
        limit="$CC_RENDER_RELAUNCH"
        if [ -n "$bound_at" ] || [ -n "$served_at" ]; then limit="$cap"; fi
        if [ "$WAIT_TRIGGERS" = "both" ] && (( SECONDS - LAUNCH_AT >= limit )); then
          echo "  note: no first render $((SECONDS - LAUNCH_AT))s after the launch (binding-started $(metro_count binding-started), bundle served $(metro_served)): relaunch"
          WAIT_TRIGGER="no-first-render"
          return 2
        fi
      fi
    fi
    dump_start="$SECONDS"
    if ui_dump >/dev/null; then dump_ok=1; else dump_ok=0; fi
    WAIT_POLLS="$((WAIT_POLLS + 1))"
    if (( SECONDS - dump_start > WAIT_SLOWEST )); then WAIT_SLOWEST="$((SECONDS - dump_start))"; fi
    if [ "$dump_ok" -eq 1 ]; then
      tabs="$(ui_labels | awk -F'\t' '$2 == "RadioButton" {print $1}' | sort -u)"
      hit="$(ui_labels | awk -F'\t' -v t="$text" '
        $1 == t && $4 < 700 {
          if ($2 ~ /Heading/ || $4 + 0 > 200 || ($2 !~ /RadioButton/ && $4 + 0 > 60)) { print; exit }
        }')"
      if [ -z "$hit" ] && ! grep -qxF -- "$text" <<<"$tabs"; then
        hit="$(ui_labels | awk -F'\t' -v t="$text" '$1 == t && $4 < 700 {print; exit}')"
      fi
      if [ -n "$hit" ]; then
        ok "found title '$text' ($(printf '%s' "$hit" | cut -f2) at y=$(printf '%s' "$hit" | cut -f5))"
        return 0
      fi
    fi
    if [ -n "$WAIT_TRIGGERS" ] && [ -n "$rendered_at" ]; then
      if [ "$dump_ok" -eq 1 ] && tree_is_empty "$DUMP_FILE"; then
        if [ -z "$empty_first" ]; then empty_first="$SECONDS"; fi
        empty_n="$((empty_n + 1))"
        if [ "$empty_n" -ge 2 ] && (( SECONDS - empty_first >= CC_EMPTY_GAP )) \
          && (( SECONDS - rendered_at >= CC_EMPTY_AFTER_RENDER )); then
          if [ "$WAIT_TRIGGERS" = "both" ]; then
            echo "  note: first render came at +$((rendered_at - LAUNCH_AT))s, the tree is still empty: relaunch"
          else
            echo "  note: first render came at +$((rendered_at - LAUNCH_AT))s, the tree is still empty: no attempt left"
          fi
          WAIT_TRIGGER="empty-tree"
          return 2
        fi
      else
        empty_first=""
        empty_n=0
      fi
    fi
    sleep 1
  done
  # U-104: a bundle that was served (or a JavaScript that started) and still gave no first render by
  # the end of its cap is the no-first-render case of a slow launch: name it so, for a caller that
  # relaunches (the relaunch itself follows either way).
  if [ "$WAIT_TRIGGERS" = "both" ] && [ -z "$rendered_at" ] && { [ -n "$bound_at" ] || [ -n "$served_at" ]; }; then
    echo "  note: no first render $((SECONDS - LAUNCH_AT))s after the launch (binding-started $(metro_count binding-started), bundle served $(metro_served)): relaunch"
    WAIT_TRIGGER="no-first-render"
    return 2
  fi
  WAIT_TRIGGER="timeout"
  return 1
}

# _wait_title for a caller that relaunches: both triggers while an attempt remains, only the
# empty-tree trigger on the last one (a slow bundle still gets its CC_FIRST_RENDER_CAP there).
#   _wait_launched <attempt> <title> <seconds>
_wait_launched() {
  local attempt="$1" rc=0
  shift
  if [ "$attempt" -lt "$CC_LAUNCH_ATTEMPTS" ]; then WAIT_TRIGGERS="both"; else WAIT_TRIGGERS="empty"; fi
  _wait_title "$@" || rc=$?
  WAIT_TRIGGERS=""
  return "$rc"
}

# Wait for a screen title in the content area. FAIL (not fatal) on timeout.
expect_title() {
  _wait_title "$@" || { bad "title '$1' not on screen within ${2:-15}s"; return 1; }
}

require_title() {
  expect_title "$@" || fatal "the app never showed '$1' — cannot continue"
}

# A fresh process: terminate the app, launch it again with the same launch arguments (plain when
# there are none), and mark the Metro log first. Returns the rc of simctl launch.
#   _start_process [launch argument ...]
_start_process() {
  metro_mark
  LAUNCH_AT="$SECONDS"
  xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
  sleep 1
  xcrun simctl launch "$UDID" "$BUNDLE_ID" "$@" >/dev/null
}

# Point the running dev client at Metro: openurl, then the "Open in CoachCal?" dialog.
_open_dev_client() {
  if ! xcrun simctl openurl "$UDID" "$DEV_CLIENT_URL"; then
    # The first openurl of a cold development client can time out once (60 s) and the next one
    # succeeds (flows 01 and 03 of the run of 2026-11-29). What a flow judges is whether the app
    # shows its screen, so a timed-out openurl is a note on every attempt; the fatal after the
    # last attempt ends the flow when the screen never comes.
    echo "  note: simctl openurl timed out"
  fi
  dismiss_open_dialog || true
}

# Open the dev client pointed at Metro and wait for a screen title in the content area
# (not the tab bar). Default: "Today" within 90 s on a later attempt. Fatal: the app never
# became usable. The first attempt allows 45 s; a retry covers a slow dialog or a cold dev client.
#
#   app_open [title] [seconds] [launch argument ...]
#
# Launch arguments (U-79, PL-05) are the Swift app's `--cc*` flags: when any follow the two positional
# parameters the app is terminated and launched with `xcrun simctl launch <udid> <bundle id> <args>`, so
# the process arguments reach the native module that reads them, and only then is the dev client URL
# opened (the running process keeps its arguments). A value belongs in its own argument, as in Swift:
#   app_open Today 90 --ccEDSafe --ccFixedClock 2026-11-27T09:00:00Z --ccScanScenario 402
# Without launch arguments the first attempt opens the app through the dev client URL only.
#
# U-94: a slow or wedged launch gets a relaunch, not a longer poll. Every wait reads the Metro log from
# a marker taken before the launch (see _wait_title: a bundle that started is given up to
# CC_FIRST_RENDER_CAP seconds to render). An attempt that fails is followed by a FRESH process
# (terminate, launch with the same arguments, dev client URL, Open dialog), up to
# CC_LAUNCH_ATTEMPTS attempts: re-opening the URL only reloads the process that is stuck. After the
# last attempt _wedge_report prints the Metro lines, the counts, the app process and a screenshot.
app_open() {
  local text="${1:-Today}" sec="${2:-90}" wait_sec attempt attempt_start
  local launch_args=()
  if [ "$#" -gt 2 ]; then launch_args=("${@:3}"); fi
  step "opening the app via the dev client URL${launch_args[*]:+ with launch arguments: ${launch_args[*]}}"
  metro_mark
  METRO_CALL_MARK="$METRO_MARK"
  TRIGGERS_FIRED=""
  for attempt in $(seq 1 "$CC_LAUNCH_ATTEMPTS"); do
    attempt_start="$SECONDS"
    if [ "$attempt" -gt 1 ] || [ "${#launch_args[@]}" -gt 0 ]; then
      if _start_process ${launch_args[@]+"${launch_args[@]}"}; then
        ok "launched $BUNDLE_ID${launch_args[*]:+ with: ${launch_args[*]}} (attempt $attempt)"
      else
        echo "  note: simctl launch failed (attempt $attempt)"
        TRIGGERS_FIRED="${TRIGGERS_FIRED}attempt $attempt: launch-failed; "
        continue
      fi
    else
      metro_mark
      LAUNCH_AT="$SECONDS"
    fi
    _open_dev_client
    if [ "$attempt" -eq 1 ]; then wait_sec=45; else wait_sec="$sec"; fi
    if _wait_launched "$attempt" "$text" "$wait_sec"; then
      ok "app is showing '$text' (attempt $attempt)"
      return 0
    fi
    TRIGGERS_FIRED="${TRIGGERS_FIRED}attempt $attempt: $WAIT_TRIGGER; "
    if [ "$attempt" -lt "$CC_LAUNCH_ATTEMPTS" ]; then
      echo "  app did not show '$text' (attempt $attempt of $CC_LAUNCH_ATTEMPTS, $((SECONDS - attempt_start))s, trigger $WAIT_TRIGGER; binding-started $(metro_count binding-started), first-render $(metro_count first-render)) — relaunching as a fresh process"
    fi
  done
  _wedge_report "app_open-$text"
  fatal "the app never showed '$text' — cannot continue"
}

# Terminate and relaunch the built app (it reconnects to the last Metro), wait for a title.
# U-94: marked and waited like app_open; a failed attempt is followed by a fresh process that also
# gets the dev client URL, up to CC_LAUNCH_ATTEMPTS attempts.
app_relaunch() {
  local text="${1:-Today}" sec="${2:-60}" attempt attempt_start
  step "relaunching the app"
  METRO_CALL_MARK="$(metro_lines)"
  TRIGGERS_FIRED=""
  for attempt in $(seq 1 "$CC_LAUNCH_ATTEMPTS"); do
    attempt_start="$SECONDS"
    if ! _start_process; then
      echo "  note: simctl launch failed (attempt $attempt)"
      TRIGGERS_FIRED="${TRIGGERS_FIRED}attempt $attempt: launch-failed; "
      continue
    fi
    if [ "$attempt" -gt 1 ]; then _open_dev_client; fi
    if _wait_launched "$attempt" "$text" "$sec"; then
      ok "app relaunched, showing '$text' (attempt $attempt)"
      return 0
    fi
    TRIGGERS_FIRED="${TRIGGERS_FIRED}attempt $attempt: $WAIT_TRIGGER; "
    if [ "$attempt" -lt "$CC_LAUNCH_ATTEMPTS" ]; then
      echo "  app did not show '$text' (attempt $attempt of $CC_LAUNCH_ATTEMPTS, $((SECONDS - attempt_start))s, trigger $WAIT_TRIGGER; binding-started $(metro_count binding-started), first-render $(metro_count first-render)) — relaunching as a fresh process"
    fi
  done
  _wedge_report "app_relaunch-$text"
  fatal "the app never showed '$text' — cannot continue"
}

# Open any URL (deep link), handle the dialog, wait for a title. Non-fatal: a title that never
# shows only counts as FAIL, so one broken link does not sink the whole run. U-94: the Metro log is
# marked before the openurl, so a link that starts the app waits for its first render like a launch.
link() {
  local url="$1" text="${2:-}" sec="${3:-20}"
  step "deep link: $url"
  metro_mark
  # One retry: an openurl can time out once on a busy Simulator (the same cold start as in app_open).
  xcrun simctl openurl "$UDID" "$url" || { sleep 2; xcrun simctl openurl "$UDID" "$url"; } \
    || { bad "simctl openurl failed for $url"; return 1; }
  dismiss_open_dialog || true
  if [ -n "$text" ]; then
    expect_title "$text" "$sec" || return 1
  fi
  return 0
}

# --- accessibility tree ------------------------------------------------------------------------

# Failures of the dump leave a trace: one line each in evidence/tmp/axe-failures.log, and a note in
# the transcript for the first of a flow and then every fifth. A failed dump used to be silent, and
# a tap that gives up on one looked like an app that never answered (runs 47524281540 and 47610431869:
# the shutter of ci-scan-kcal was never tapped). The count lives in the file and is kept per flow:
# a dump also runs in subshells, where a shell variable would start again at zero.
AXE_FAILURES_FILE="$TMP_DIR/axe-failures.log"
AXE_STDERR_FILE="$TMP_DIR/axe-stderr.txt"

_axe_failure() {
  local flow="${CC_FLOW:-${0:-flow}}" count words
  words="$(head -c 300 "$AXE_STDERR_FILE" 2>/dev/null | tr '\n\t' '  ')"
  printf '%s\t%s\tflow=%s\t%s\n' "$(date -u +%FT%TZ)" "$1" "$flow" "$words" >>"$AXE_FAILURES_FILE" 2>/dev/null || true
  count="$(grep -c "	flow=$flow	" "$AXE_FAILURES_FILE" 2>/dev/null || true)"
  count="${count:-0}"
  (( count == 0 )) && count=1
  if (( count == 1 || count % 5 == 0 )); then
    echo "  note: accessibility dump failed ($1), ${count} so far in this flow${words:+: $words}"
  fi
}

# Dump the accessibility tree into a file, print the file name. Empty output is an error.
ui_dump() {
  local rc=0
  : >"$AXE_STDERR_FILE" 2>/dev/null
  _bounded "$CC_AXE_TIMEOUT" axe describe-ui --udid "$UDID" >"$DUMP_FILE" 2>"$AXE_STDERR_FILE" || rc=$?
  if (( rc != 0 )); then
    _axe_failure "axe describe-ui ended with status $rc within its limit of ${CC_AXE_TIMEOUT}s (124 is the watchdog)"
    return 1
  fi
  [ -s "$DUMP_FILE" ] || { _axe_failure "axe describe-ui wrote an empty tree"; return 1; }
  # U-90 (PL-10): the first write of a fresh install makes the app ask for the notification
  # permission, and iOS draws a system alert over every screen until it is answered. Every wait
  # and tap of every flow reads the tree through this function, so the alert is answered here, once.
  answer_notification_alert || true
  echo "$DUMP_FILE"
}

# The system alert "“CoachCal” Would Like to Send You Notifications" (U-90, PL-10). The Simulator has no
# `simctl privacy` service for notifications, so the answer cannot be given before the install. The
# alert is recognised by what the live dump holds, not by a frame: an element "Allow" together with an
# element "Don't Allow" (the system's own labels; the typographic apostrophe is matched too).
# NOTIFICATION_ALERT_ANSWER = "Allow" (default) or "Don't Allow". Prints the labels it saw into the
# transcript (the proof of what the alert looked like) and appends one line to alerts.log, the count
# a flow reads with notification_alerts_met. Returns 0 when it answered an alert, 1 when none was there.
answer_notification_alert() {
  [ -s "$DUMP_FILE" ] || return 1
  grep -qF "Allow" "$DUMP_FILE" || return 1
  local labels allow deny want line x y w h
  labels="$(ui_labels 2>/dev/null)" || return 1
  allow="$(awk -F'\t' '$1 == "Allow" {print; exit}' <<<"$labels")"
  deny="$(awk -F'\t' -v a="Don't Allow" -v b="Don’t Allow" '$1 == a || $1 == b {print; exit}' <<<"$labels")"
  [ -n "$allow" ] && [ -n "$deny" ] || return 1
  want="${NOTIFICATION_ALERT_ANSWER:-Allow}"
  if [ "$want" = "Allow" ]; then line="$allow"; else line="$deny"; fi
  echo "  notification alert in the dump; labels:"
  # head -12 cut the buttons off in run 46384952905 (they come after the scroll bars): keep the whole list.
  # Written to a file too: ui_dump's stdout is discarded by most callers, so the flow prints the file.
  awk -F'\t' '{printf "    %s (%s)\n", $1, $2}' <<<"$labels" | tee -a "$TMP_DIR/alert-labels.txt"
  x="$(cut -f3 <<<"$line")"; y="$(cut -f4 <<<"$line")"; w="$(cut -f5 <<<"$line")"; h="$(cut -f6 <<<"$line")"
  axe tap -x "$(awk -v x="$x" -v w="$w" 'BEGIN {printf "%d", x + w / 2}')" \
          -y "$(awk -v y="$y" -v h="$h" 'BEGIN {printf "%d", y + h / 2}')" --udid "$UDID" >/dev/null 2>&1 || return 1
  ok "answered the notification alert: $want"
  echo "$want" >>"$TMP_DIR/alerts.log"
  sleep 1.5
  axe describe-ui --udid "$UDID" >"$DUMP_FILE" 2>/dev/null || true
  return 0
}

# How many notification alerts this run has answered so far (alerts.log lives in the untracked tmp dir).
notification_alerts_met() { [ -f "$TMP_DIR/alerts.log" ] && wc -l <"$TMP_DIR/alerts.log" | tr -d ' ' || echo 0; }

# "label<TAB>type<TAB>x<TAB>y<TAB>w<TAB>h" for every labeled element, in tree order.
ui_labels() {
  jq -r '.. | objects | select(.AXLabel != null) |
    "\(.AXLabel)\t\(.type)\t\(.frame.x)\t\(.frame.y)\t\(.frame.width)\t\(.frame.height)"' "$DUMP_FILE"
}

wait_for_text() {
  local text="$1" sec="${2:-20}" deadline="$((SECONDS + ${2:-20}))"
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- "$text" "$DUMP_FILE"; then
      ok "found text: $text"
      return 0
    fi
    sleep 1
  done
  bad "text not found within ${sec}s: $text"
  return 1
}

require_text() {
  wait_for_text "$@" || fatal "the app never showed '$1' — cannot continue"
}

# --- input --------------------------------------------------------------------------------------

tap_label() {
  axe tap --label "$1" --udid "$UDID" >/dev/null 2>&1 && { ok "tap --label $1"; return 0; }
  bad "tap --label $1 failed"
  return 1
}

tap_xy() {
  axe tap -x "$1" -y "$2" --udid "$UDID" >/dev/null 2>&1 && { ok "tap at ($1, $2)"; return 0; }
  bad "tap at ($1, $2) failed"
  return 1
}

# Run a tap function until it really tapped. A tap finds its target in a dump, and a dump can fail
# on its own (an empty tree, a slow axe); a tap that returns 1 without a word leaves the flow
# waiting for a screen that never comes (runs 47524281540 and 47610431869: ci-scan-kcal waited
# 30 s for a review its shutter had never asked for).
#   retry_tap <attempts> <function> [argument ...]
retry_tap() {
  local attempts="$1" function="$2" attempt
  shift 2
  for attempt in $(seq 1 "$attempts"); do
    "$function" "$@" && return 0
    (( attempt < attempts )) && sleep 3
  done
  bad "$function never tapped: no accessibility dump of $attempts attempts gave it a target"
  return 1
}

# Find an element by label (optionally narrowed to an accessibility type) in the last dump and
# tap the center of its frame. This is the reliable way to hit the glass tab bar, where
# `axe tap --label` does not register (spike pitfall 15).
tap_label_xy() {
  local label="$1" type="${2:-}" line x y w h cx cy
  ui_dump >/dev/null || { bad "ui_dump failed before tapping '$label'"; return 1; }
  line="$(ui_labels | awk -F'\t' -v l="$label" -v ty="$type" \
    '(ty == "" || $2 == ty) && $1 == l {print; exit}')"
  if [ -z "$line" ]; then
    bad "no$([ -n "$type" ] && printf ' %s' "$type") element labeled '$label' in the tree"
    return 1
  fi
  x="$(cut -f3 <<<"$line")"; y="$(cut -f4 <<<"$line")"
  w="$(cut -f5 <<<"$line")"; h="$(cut -f6 <<<"$line")"
  cx="$(awk -v x="$x" -v w="$w" 'BEGIN {printf "%d", x + w / 2}')"
  cy="$(awk -v y="$y" -v h="$h" 'BEGIN {printf "%d", y + h / 2}')"
  echo "  tap '$label' ($type) at ($cx, $cy) from frame x=$x y=$y w=$w h=$h"
  tap_xy "$cx" "$cy"
}

type_text() {
  axe type "$1" --udid "$UDID" >/dev/null 2>&1 && { ok "typed: $1"; return 0; }
  bad "axe type failed"
  return 1
}

# --- screenshots --------------------------------------------------------------------------------

# shot <parity-id> <name>: full-size PNG into evidence/tmp/ (untracked), a copy under 2 MB at
# evidence/<parity-id>/<name>.png (the file later units name in parity.tsv).
shot() {
  local parity_id="$1" name="$2" full="$TMP_DIR/$1-$2.png" out="$EV_DIR/$1/$2.png" size
  mkdir -p "$EV_DIR/$1"
  xcrun simctl io "$UDID" screenshot "$full" >/dev/null 2>&1 || { bad "screenshot failed: $1/$2"; return 1; }
  cp "$full" "$out"
  size="$(stat -f%z "$out")"
  if [ "$size" -gt 2097152 ]; then
    sips --resampleWidth 900 "$out" >/dev/null 2>&1
    size="$(stat -f%z "$out")"
    if [ "$size" -gt 2097152 ]; then
      sips --resampleWidth 700 "$out" >/dev/null 2>&1
      size="$(stat -f%z "$out")"
    fi
  fi
  echo "  screenshot: $out ($((size / 1024)) KB)"
  echo "  full-size (untracked): $full"
}

# What the screen holds when an expectation fails: the labels of the last dump, into the transcript, and a
# picture under evidence/<parity-id>/ as a new (untracked) file, so the workflow's collect step uploads it.
# evidence/tmp/ is ignored and never leaves the machine (run 46395653449: the artifact held the picture of
# the FAIL, and it alone showed the LogBox screen over the app). Quiet about a missing dump.
fail_dump() { # fail_dump <parity-id> <name>
  local parity_id="$1" name="$2"
  if [ ! -s "$DUMP_FILE" ]; then
    echo "  FAIL dump ($parity_id/$name): no dump on file"
    return 1
  fi
  echo "  FAIL dump ($parity_id/$name): labels in the last dump:"
  ui_labels 2>/dev/null | head -40 | sed 's/^/    /'
  shot "$parity_id" "fail-$name" || true
}

# --- Metro ---------------------------------------------------------------------------------------

metro_running() { [ "$(curl -s --max-time 2 "$METRO_STATUS_URL" 2>/dev/null)" = "packager-status:running" ]; }

metro_start() {
  step "starting Metro on $METRO_PORT"
  if metro_running; then
    fatal "port $METRO_PORT already serves Metro — stop it first (lsof -ti :$METRO_PORT)"
  fi
  if [ -n "$(lsof -ti ":$METRO_PORT" -sTCP:LISTEN 2>/dev/null)" ]; then
    fatal "port $METRO_PORT is already in use by another process"
  fi
  (
    cd "$EVID_REPO_ROOT/apps/mobile" || exit 1
    nohup npx expo start --dev-client --port "$METRO_PORT" >"$METRO_LOG" 2>&1 &
    echo $! >"$METRO_PID_FILE"
  )
  ok "metro pid $(cat "$METRO_PID_FILE"), log $METRO_LOG"
  # Whoever started Metro in this process always stops it, even on a fatal exit.
  trap 'metro_stop >/dev/null 2>&1 || true' EXIT
}

# Poll packager-status until Metro answers; fatal when the process dies early or never serves.
metro_wait() {
  local sec="${1:-120}" deadline="$((SECONDS + ${1:-120}))" pid
  pid="$(cat "$METRO_PID_FILE" 2>/dev/null || true)"
  while (( SECONDS < deadline )); do
    if metro_running; then
      ok "metro answers packager-status:running on $METRO_PORT"
      return 0
    fi
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
      echo "  metro log tail:" >&2
      tail -n 20 "$METRO_LOG" >&2 || true
      fatal "metro process $pid died before serving"
    fi
    sleep 2
  done
  echo "  metro log tail:" >&2
  tail -n 20 "$METRO_LOG" >&2 || true
  fatal "metro did not answer packager-status:running within ${sec}s"
}

# Stop by the recorded pid; only if the port is still held afterwards, kill exactly the listener
# on the Metro port (never a blanket kill of node processes). Verify the port is free.
metro_stop() {
  step "stopping Metro"
  local pid waited
  pid="$(cat "$METRO_PID_FILE" 2>/dev/null || true)"
  if [ -n "$pid" ]; then
    kill "$pid" >/dev/null 2>&1 || true
    for waited in $(seq 1 10); do
      [ -z "$(lsof -ti ":$METRO_PORT" -sTCP:LISTEN 2>/dev/null)" ] && break
      sleep 0.5
    done
  fi
  if [ -n "$(lsof -ti ":$METRO_PORT" -sTCP:LISTEN 2>/dev/null)" ]; then
    lsof -ti ":$METRO_PORT" -sTCP:LISTEN | xargs kill >/dev/null 2>&1 || true
    sleep 1
  fi
  if [ -n "$(lsof -ti ":$METRO_PORT" -sTCP:LISTEN 2>/dev/null)" ]; then
    bad "something still listens on $METRO_PORT"
    return 1
  fi
  ok "metro stopped, port $METRO_PORT free"
}

# --- end of a flow --------------------------------------------------------------------------------

finish() {
  echo
  echo "=== flow done — $FAILS failed ==="
  exit "$FAILS"
}
