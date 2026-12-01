#!/usr/bin/env bash
# Flow ember-u-90 — the U-90 evidence (parity PL-10): the local notifications have their callers.
#
# What the flow shows, on a fresh install, through the Notifications line of the debug console
# (testID debug:notifications:state, "permission <state> · scheduled <identifier hh:mm, ...>"):
#   1. before any write: "permission not determined · scheduled none". The launch refresh runs after
#      the data binding and never asks (Swift asks inside refresh(), at the first didBecomeActive of a
#      launch or the first write; the RN port asks on a write only, findings/U-90.md).
#   2. a write (the seed of the demo persona, then one scan saved from the capture fixture) makes the
#      app ask: iOS draws the notification alert, lib.sh answers it from the live dump (Allow) and
#      appends a line to alerts.log. Which step met the alert is printed below, not assumed.
#   3. after the save: "permission granted · scheduled ... eod.recap 21:00". The recap is always
#      scheduled; meal.lunch (12:30) and meal.dinner (18:30) are scheduled only while that slot is
#      not logged today, which depends on the runner's clock, so the flow does not assert them.
#
# Launch arguments: --ccSeedNoTargets (Today without onboarding), then --ccFixtureCapture and
# --ccScanScenario 200 (the golden scan fixture, 464 kcal) as ci-scan-kcal does.
# Saves: PL-10/ember-u-90-before.png, PL-10/ember-u-90-after.png, and, for U-97 (the committed
# picture pair plus the alert): PL-10/u97-notifications-before.png,
# PL-10/u97-notifications-alert.png, PL-10/u97-notifications-after.png
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

# The shutter. ember-u-72e taps the "Take photo" label; this flow's first version tapped coordinates a
# couple of seconds after the viewfinder text showed, before the control was in the tree, and missed
# twice (run 46384952905). So: wait up to 20 s for the "Take photo" label in the dump, tap it by its
# label (then by its frame), and only when it never shows, fall back to the midpoint of the library and
# switch-camera circles, then to a screen fraction. The quiet probes do not count a FAIL while waiting.
tap_shutter() {
  local deadline="$((SECONDS + 20))" seen=0
  while (( SECONDS < deadline )); do
    if ui_dump >/dev/null && grep -qF -- '"Take photo"' "$DUMP_FILE"; then seen=1; break; fi
    sleep 1
  done
  if [ "$seen" -eq 1 ]; then
    ok "the 'Take photo' label is in the tree"
    tap_label "Take photo" && return 0
    tap_label_xy "Take photo" && return 0
  else
    echo "  no 'Take photo' label within 20 s: falling back to the neighbours' midpoint"
  fi
  ui_dump >/dev/null || return 1
  local lib flip
  lib="$(ui_labels | awk -F'\t' -v l="Choose from library" '$1 == l {print; exit}')"
  flip="$(ui_labels | awk -F'\t' -v l="Switch camera" '$1 == l {print; exit}')"
  if [ -n "$lib" ] && [ -n "$flip" ]; then
    local lcx fcx cy
    lcx="$(awk -F'\t' -v l="$lib" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    fcx="$(awk -F'\t' -v l="$flip" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    cy="$(awk -F'\t' -v l="$flip" 'BEGIN {split(l, a, "\t"); printf "%d", a[4] + a[6] / 2}')"
    tap_xy "$(( (lcx + fcx) / 2 ))" "$cy" && return 0
  fi
  local bounds w h
  bounds="$(ui_labels | awk -F'\t' '{r = $3 + $5; b = $4 + $6; if (r > mw) mw = r; if (b > mb) mb = b} END {if (mw > 0 && mb > 0) printf "%d %d\n", mw, mb; else exit 1}')" \
    || { bad "neither the capture controls nor the screen bounds are in the tree"; return 1; }
  w="${bounds% *}"; h="${bounds#* }"
  tap_xy "$(( w / 2 ))" "$(( h * 925 / 1000 ))"
}

# The labels the system drew on a notification alert (lib.sh writes them when it answers one), so the
# transcript carries the proof of what the alert looked like.
print_alert_labels() {
  [ -s "$TMP_DIR/alert-labels.txt" ] || { echo "  (no alert labels recorded)"; return 0; }
  echo "  notification alert in the dump; labels:"
  sed 's/^/  /' "$TMP_DIR/alert-labels.txt"
}

# On the runner the build has no keychain entitlement, so expo-notifications logs a console error at every
# launch: React Native's LogBox shows a toast over the screen and, once tapped, a full-screen "Console
# Error" (the "after" picture of run 46384952905 was that screen). Dismiss it, and open the debug
# console again, before a picture is taken. Quiet when nothing is up.
clear_logbox() {
  local i
  for i in 1 2; do
    ui_dump >/dev/null || return 0
    if grep -qF '"Minimize"' "$DUMP_FILE" && grep -qF '"Dismiss"' "$DUMP_FILE"; then
      echo "  LogBox is open (the runner's keychain error): dismissing it"
      axe tap --label Dismiss --udid "$UDID" >/dev/null 2>&1 || true
      sleep 1
    fi
  done
  if ! grep -qF '"Debug console"' "$DUMP_FILE"; then
    link "coachcal://debug" "Debug console" 25 || true
  fi
  # The toast's own close button, when the error is still listed under the screen.
  axe tap --label Dismiss --udid "$UDID" >/dev/null 2>&1 || true
  sleep 1
}

# The dock button's title carries the meal slot ("Save to Dinner"), so the exact label comes from the tree.
tap_save() {
  ui_dump >/dev/null || { bad "no dump before the save tap"; return 1; }
  local label
  label="$(ui_labels | awk -F'\t' '$1 ~ /^Save to / {print $1; exit}')"
  [ -n "$label" ] || { bad "no 'Save to <meal>' button in the tree"; return 1; }
  tap_label_xy "$label"
}

# Print the Notifications line of the debug console (the text of testID debug:notifications:state).
notifications_line() {
  ui_dump >/dev/null || return 1
  ui_labels | awk -F'\t' '$1 ~ /^permission / {print $1; exit}'
}

# U-97 (PL-10): the committed picture of the system alert. The helper inside ui_dump answers the
# alert on the very dump that first shows it, so the watch here is passive: a bare
# `axe describe-ui` (never ui_dump) answers nothing. At the first passive dump that holds the
# alert's title the picture is taken while the alert still stands; the answering stays where it
# was (inside ui_dump, on the flow's next read of the tree). Best-effort and echo-only: the
# picture is extra evidence, so neither its success nor its absence counts a FAIL.
u97_alert_picture() {
  local i title="Would Like to Send You Notifications"
  for i in $(seq 1 30); do
    if axe describe-ui --udid "$UDID" >"$TMP_DIR/u97-alert-probe.json" 2>/dev/null \
      && [ -s "$TMP_DIR/u97-alert-probe.json" ] \
      && grep -qF -- "$title" "$TMP_DIR/u97-alert-probe.json"; then
      ok "the notification alert stands (passive dump); taking its picture"
      shot PL-10 u97-notifications-alert
      return 0
    fi
    sleep 1
  done
  echo "  note: the notification alert never stood within 30 s of the seed write; no alert picture, the two console pictures remain"
}

# Open the debug console and wait until the line is the one a refresh published (not "unknown").
read_console() { # read_console <expected-fragment> -> prints the line, returns 1 when the fragment never shows
  local want="$1" line="" i
  link "coachcal://debug" "Debug console" 25 >&2 || true
  for i in $(seq 1 20); do
    line="$(notifications_line)" || line=""
    if [ -n "$line" ] && grep -qF -- "$want" <<<"$line"; then
      printf '%s\n' "$line"
      return 0
    fi
    sleep 1
  done
  printf '%s\n' "$line"
  return 1
}

sim_boot
sim_appearance light
rm -f "$TMP_DIR/alerts.log" "$TMP_DIR/alert-labels.txt"

step "a fresh install: nothing answered, nothing scheduled"
app_install_fresh
app_open "Today" 120 --ccSeedNoTargets

step "the Notifications line before any write"
LINE_BEFORE="$(read_console "permission not determined")"
echo "  Notifications: $LINE_BEFORE"
if grep -qF "permission not determined" <<<"$LINE_BEFORE" && grep -qF "scheduled none" <<<"$LINE_BEFORE"; then
  ok "before any write: $LINE_BEFORE"
else
  bad "before any write the line should read 'permission not determined · scheduled none', got [$LINE_BEFORE]"
fi
expect "no notification alert before the first write" "0" "$(notification_alerts_met)"
clear_logbox
shot PL-10 ember-u-90-before
shot PL-10 u97-notifications-before

step "seed the demo persona (a write: the alert may come here, lib.sh answers it)"
link "coachcal:///" "Today" 20 || true
# U-97 (PL-10): link's title wait reads every dump through ui_dump, whose helper would answer the
# alert before a picture could be taken. So the seed URL is opened directly, the alert is watched
# for passively (u97_alert_picture, which answers nothing) and shot while it stands, then the
# same "Today" title expectation follows that link would have made.
step "deep link: coachcal:///?seed=1"
xcrun simctl openurl "$UDID" "coachcal:///?seed=1" >/dev/null 2>&1 \
  || { sleep 2; xcrun simctl openurl "$UDID" "coachcal:///?seed=1" >/dev/null 2>&1; } \
  || bad "simctl openurl failed for coachcal:///?seed=1"
u97_alert_picture
dismiss_open_dialog || true
expect_title "Today" 25
wait_for_text "Spaghetti Bolognese" 30 || bad "the demo persona was not seeded"
sleep 2
echo "  alerts answered after the seed: $(notification_alerts_met)"
print_alert_labels
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sleep 1

step "save one scan from the capture fixture (a write)"
app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200
tap_label "Scan food" || true
sleep 2
wait_for_text "Fit the whole plate in the frame" 30 || true
tap_shutter
if ! wait_for_text "464 kcal" 10; then
  fail_dump PL-10 u90-scan-after-the-first-tap
  tap_shutter
  require_text "464 kcal" 20 || fail_dump PL-10 u90-scan-after-the-second-tap
fi
tap_save || bad "the review's save button was not tapped"
wait_for_text "Saved to" 30 || bad "the scan was not saved"
sleep 2
echo "  alerts answered up to the save: $(notification_alerts_met)"
print_alert_labels
expect "exactly one notification alert in the whole flow" "1" "$(notification_alerts_met)"

step "the Notifications line after the save"
LINE_AFTER="$(read_console "permission granted")"
echo "  Notifications: $LINE_AFTER"
if grep -qF "permission granted" <<<"$LINE_AFTER" && grep -qF "eod.recap 21:00" <<<"$LINE_AFTER"; then
  ok "after the save: $LINE_AFTER"
else
  bad "after the save the line should read 'permission granted' with eod.recap 21:00, got [$LINE_AFTER]"
fi
clear_logbox
shot PL-10 ember-u-90-after
shot PL-10 u97-notifications-after

step "relaunch plain, so the next flow starts clean and the permission is asked no more"
app_relaunch "Today" 60
LINE_RELAUNCH="$(read_console "permission granted")"
echo "  Notifications after a relaunch: $LINE_RELAUNCH"
if grep -qF "eod.recap 21:00" <<<"$LINE_RELAUNCH"; then
  ok "the launch refresh keeps the schedule without asking again"
else
  bad "after the relaunch the schedule should still hold eod.recap 21:00, got [$LINE_RELAUNCH]"
fi
expect "no second alert after the relaunch" "1" "$(notification_alerts_met)"
link "coachcal:///" "Today" 20 || true

finish
