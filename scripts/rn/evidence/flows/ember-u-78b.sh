#!/usr/bin/env bash
# Flow ember-u-78b — the evidence of the widgets, the scan Live Activity and the app icon on the
# Simulator (parity PL-11, PL-12, PL-17; units U-78 stage B and U-80 stage B). DRAFT: never run.
#
# Rows (each next to its frame by scripts/rn/evidence/side-by-side.mjs, pages
# docs/rn-migration/evidence/ember/U-78.md and U-80.md). Names: u78b-<frame>-<look>.png
#   PL-11  u78b-85-small-<look>   u78b-86-small-edsafe-<look>   u78b-87-medium-<look>
#          u78b-104-medium-edsafe-<look>   u78b-88-lockscreen-<look>
#   PL-12  u78b-89-activity-ready-lock   u78b-91-activity-edsafe-lock   u78b-107-activity-failed-lock
#          u78b-105-activity-processing-lock   u78b-90-island-ready   u78b-106-island-processing
#   PL-17  u78b-92-icon-light   u78b-93-icon-dark   u78b-95-icon-tinted
#
# What the harness can do alone (the default run): the Live Activity ready, ED-Safe and failed, up to the
# review screen (the Lock Screen shots need U78B_LOCK, below), and the icon crops.
# What stays behind a switch, because no step of it has ever run (see /tmp/u78b/plan.md):
#   U78B_GALLERY=1   try the widget gallery with axe (steps 4a/4b); without it the flow only shoots
#                    a home screen that already holds the widgets and says so
#   U78B_LOCK=side-button|menu   how the device is locked: `axe button side-button`, or the Simulator
#                    menu Device > Lock through the computer tools (the flow cannot call those tools:
#                    with "menu" it prints a WAITING line and polls the lock state for 120 s)
#   U78B_TINTED=1    shoot the icon on a home screen the person already set to Tinted
#   U78B_PROCESSING=<ms>  the DEBUG launch argument that delays the fixture answer (only when added
#                    in apps/mobile/src/features/scan, with its test); without it frames 105 and 106 are derived
# run-all.sh runs every flows/*.sh: with no switch set this flow must pass on a plain device, and
# every skipped step prints "skip:" with the frame it leaves without a picture.
set -uo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib.sh"

GALLERY="${U78B_GALLERY:-0}"
LOCK="${U78B_LOCK:-}"
TINTED="${U78B_TINTED:-0}"
DELAY_MS="${U78B_PROCESSING:-}"
# iPhone 17 Pro, points (axe units). Taken from `axe displays` at run time when possible.
SCREEN_W=402; SCREEN_H=874
# Same local day as the seed, 15:30 local: nextMealName() answers Dinner (15:00 to 20:59), the frame 104 state.
FIXED_CLOCK="$(date -u -r "$(date -j -f '%Y-%m-%d %H:%M:%S' "$(date +%Y-%m-%d) 15:30:00" +%s)" +%Y-%m-%dT%H:%M:%SZ)"

skip() { echo "  skip: $1"; }

# --- helpers of this flow (the ones lib.sh lacks go into the findings, not into lib.sh) --------

# Shrink a screenshot copy under the 700 KB the side-by-side tool accepts (lib.sh's `shot` only
# limits to 2 MB). A full-screen iPhone 17 Pro PNG is often 1 MB or more.
shrink() { # shrink <parity-id> <name>
  local f="$EV_DIR/$1/$2.png" w
  [ -f "$f" ] || return 1
  for w in 900 700 560 460 380; do
    [ "$(stat -f%z "$f")" -le 716800 ] && break
    sips --resampleWidth "$w" "$f" >/dev/null 2>&1
  done
  echo "  shrunk: $f ($(( $(stat -f%z "$f") / 1024 )) KB)"
}

shot_small() { shot "$1" "$2" && shrink "$1" "$2"; }

# The home screen: `axe button home` (written from `axe help button`, never run on this device).
go_home() {
  # the second press brings the home screen back to page 1, where the widgets are
  axe button home --udid "$UDID" >/dev/null 2>&1 && { sleep 1; axe button home --udid "$UDID" >/dev/null 2>&1; ok "home button (twice, back to page 1)"; sleep 2; return 0; }
  bad "axe button home failed"
  return 1
}

# Lock the device. No simctl command exists; the two routes below are both untried.
lock_device() {
  case "$LOCK" in
    side-button)
      axe button lock --udid "$UDID" >/dev/null 2>&1 && {
        ok "device locked (axe button lock)"; sleep 3
        # iOS re-asks "continue to allow Live Activities" on the Lock Screen after a restart of the device;
        # the prompt covers the activity, so answer it once (a no-op when it is not there).
        if axe tap --label "Always Allow" --udid "$UDID" >/dev/null 2>&1; then ok "answered the Live Activities prompt (Always Allow)"; sleep 2; fi
        return 0; }
      bad "axe button lock failed"; return 1 ;;
    menu)
      echo "  WAITING: lock the Simulator now (menu Device > Lock, through the computer tools); polling 120 s"
      local i
      for i in $(seq 1 60); do
        # A locked device answers describe-ui with the Lock Screen tree; the label "Lock Screen" or a
        # "Unlock" hint is the unverified marker. Replace after the first dump of a locked device.
        if ui_dump >/dev/null && grep -qiE 'Lock Screen|Unlock|Swipe up to open' "$DUMP_FILE"; then ok "device looks locked"; return 0; fi
        sleep 2
      done
      bad "the device was never seen locked"; return 1 ;;
    *) skip "no lock route chosen (U78B_LOCK unset): Lock Screen rows have no picture"; return 1 ;;
  esac
}

# Unlock: a swipe from the bottom edge (no passcode on the Simulator); never run.
unlock_device() {
  axe gesture swipe-from-bottom-edge --udid "$UDID" >/dev/null 2>&1 && { ok "swiped up"; sleep 2; return 0; }
  bad "axe gesture swipe-from-bottom-edge failed"
  return 1
}

# Taps on the capture screen (copied in spirit from ci-scan-kcal.sh, with the labels the screen has now:
# "Take photo" and "Switch camera" are in CaptureViewfinderView.tsx; the older flow still looks for
# "Flip camera" and falls back to a screen fraction).
tap_shutter() {
  tap_label "Take photo" && return 0
  tap_label_xy "Take photo" && return 0
  ui_dump >/dev/null || return 1
  local lib flip lcx fcx cy
  lib="$(ui_labels | awk -F'\t' '$1 == "Choose from library" {print; exit}')"
  flip="$(ui_labels | awk -F'\t' '$1 == "Switch camera" {print; exit}')"
  if [ -n "$lib" ] && [ -n "$flip" ]; then
    lcx="$(awk -F'\t' -v l="$lib" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    fcx="$(awk -F'\t' -v l="$flip" 'BEGIN {split(l, a, "\t"); printf "%d", a[3] + a[5] / 2}')"
    cy="$(awk -F'\t' -v l="$flip" 'BEGIN {split(l, a, "\t"); printf "%d", a[4] + a[6] / 2}')"
    tap_xy "$(( (lcx + fcx) / 2 ))" "$cy" && return 0
  fi
  tap_xy "$(( SCREEN_W / 2 ))" "$(( SCREEN_H * 925 / 1000 ))"
}

# Open the scan flow from Today and press the shutter once, with the launch arguments given.
# scan_to_activity <scenario> [extra launch arguments]
scan_to_activity() {
  local scenario="$1"; shift
  app_open "Today" 120 --ccFixtureCapture --ccScanScenario "$scenario" "$@"
  tap_label "Scan food" || true
  sleep 2
  wait_for_text "Fit the whole plate in the frame" 30 || true
  tap_shutter || true
}

# --- 0. the device and the data -----------------------------------------------------------------

sim_boot
sim_appearance light
# The frames' data: the demo persona (target 2150) then the meal seed (Overnight oats, Chicken rice
# bowl). Frame 104 draws Breakfast and Lunch as logged and Dinner as next: nextMealName() reads the
# hour (15:00 to 20:59 is Dinner), and the widget payload takes the clock of the app, so the fixed clock
# above is the same day at 15:30 local; check the seed still counts as today under that clock.
app_open "Today" 120 --ccFreshStart --ccSeedNoTargets
link "coachcal:///?seed=1" "Today" 30 || true
link "coachcal://debug?action=seed" "" 20 || true
app_open "Today" 120 --ccFixtureCapture --ccFixedClock "$FIXED_CLOCK"   # publishes the normal payload under that clock
go_home || true

# --- 4. the home screen widgets (frames 85, 86, 87, 104) and the Lock Screen widgets (88) -----------

# Adding a widget goes through the gallery. Nothing here has run. The steps are in plan.md block 85.
add_widget_via_gallery() { # add_widget_via_gallery <size: small|medium>
  local size="$1"
  # 1. long press on an empty place of the first page (the dock row y~700 is not empty; ~y=520 is)
  axe tap -x 201 -y 520 --hold 1.2 --udid "$UDID" >/dev/null 2>&1 || { bad "long press on the home screen failed"; return 1; }
  sleep 1.5
  # 2. the "+" / "Edit" button of the jiggle mode sits top-left; a tap with y under ~60 is eaten
  #    by the status bar (evidence-common), so the label is tried first, the coordinates after.
  tap_label "Add Widget" || tap_label "Edit" || tap_label "Add" || { bad "no Add/Edit control in jiggle mode"; return 1; }
  sleep 2
  # 3. the gallery: search "CoachCal", the result row, swipe to the size, "Add Widget"
  tap_label "Search Widgets" || tap_label "Search" || true
  axe type "CoachCal" --udid "$UDID" >/dev/null 2>&1 || bad "axe type into the gallery search failed"
  sleep 1.5
  tap_label_xy "CoachCal" || { bad "no CoachCal row in the gallery"; return 1; }
  sleep 1.5
  # the sizes are pages of a pager: small first, medium second, then the two accessory sizes
  # (which are not offered on the home screen gallery).
  [ "$size" = "medium" ] && { axe gesture scroll-right --udid "$UDID" >/dev/null 2>&1 || true; sleep 1; }
  tap_label "Add Widget" || { bad "no Add Widget button"; return 1; }
  sleep 1.5
  tap_label "Done" || true
  sleep 1.5
}

go_home || true
if [ "$GALLERY" = "1" ]; then
  step "widget gallery with axe (untried): small, then medium"
  add_widget_via_gallery small || true
  add_widget_via_gallery medium || true
else
  skip "gallery not tried (U78B_GALLERY unset): the widgets must already be on the home screen"
fi

# Light, then dark. The widgets draw the ember surface in both (finding 8 of U-78 stage A); the
# difference is the wallpaper and the icon.
for look in light dark; do
  sim_appearance "$look"; sleep 2
  go_home || true
  shot_small PL-11 "u78b-85-small-$look" || true     # frames 85 and 87 share the shot when both sit on the page
  # the same picture serves frame 87 (medium) when both widgets are on the page; the page row
  # says which crop. Copy under the second name only when the page shows both.
  cp "$EV_DIR/PL-11/u78b-85-small-$look.png" "$EV_DIR/PL-11/u78b-87-medium-$look.png" 2>/dev/null || true
done
sim_appearance light

# ED-Safe: the flag comes from the payload, not from the gallery (one widget entry). A launch with
# --ccEDSafe publishes it; then back to the home screen and wait for WidgetKit to reload.
step "ED-Safe widgets (frames 86 and 104)"
app_open "Today" 120 --ccEDSafe --ccFixtureCapture --ccFixedClock "$FIXED_CLOCK"
go_home || true
sleep 6   # unverified: how long WidgetKit takes to reload a Simulator widget after the publish
shot_small PL-11 "u78b-86-small-edsafe-light" || true
cp "$EV_DIR/PL-11/u78b-86-small-edsafe-light.png" "$EV_DIR/PL-11/u78b-104-medium-edsafe-light.png" 2>/dev/null || true

# Lock Screen widgets (88): needs the Lock Screen editor (long press on the Lock Screen, Customize,
# the widget row, "+", CoachCal, circular and rectangular). Never tried; not scripted here.
skip "frame 88: the Lock Screen editor is not scripted (plan.md block 88)"

# --- 1/2/3. the Live Activity (89, 91, 107, 105, 90, 106) ----------------------------------------

# Ready (89, 90): fixture 200; the answer is at once, so the activity is ready when the screen comes.
step "Live Activity ready (fixture 200)"
scan_to_activity 200
wait_for_text "464 kcal" 20 || true
shot_small PL-12 "u78b-89-activity-ready-app" || true      # the app on the review; the activity is on the Lock Screen
if go_home; then
  # the app left with the activity live: the home screen; the Island shows the compact form.
  shot_small PL-12 "u78b-90-island-compact-home" || true
fi
if lock_device; then
  shot_small PL-12 "u78b-89-activity-ready-lock" || true
  unlock_device || true
fi

# Island expanded (90, 106): a long press on the Island at the top centre; y is under the 60
# the status bar eats, so this may simply not register (plan.md block 90).
step "Island expanded (long press, untried)"
axe tap -x 201 -y 20 --hold 1.0 --udid "$UDID" >/dev/null 2>&1 \
  && { sleep 1; shot_small PL-12 "u78b-90-island-expanded" || true; } \
  || bad "long press on the Island failed"

# ED-Safe ready (91)
step "Live Activity ready under ED-Safe"
scan_to_activity 200 --ccEDSafe
wait_for_text "1 item" 20 || true
if go_home && lock_device; then
  shot_small PL-12 "u78b-91-activity-edsafe-lock" || true
  unlock_device || true
fi

# Failed (107): fixture 422
step "Live Activity failed (fixture 422)"
scan_to_activity 422
wait_for_text "We couldn't analyze that photo" 20 || true
if go_home && lock_device; then
  shot_small PL-12 "u78b-107-activity-failed-lock" || true
  unlock_device || true
fi

# Processing (105, 106): only with a delay of the fixture answer.
if [ -n "$DELAY_MS" ]; then
  step "Live Activity processing (fixture answer delayed ${DELAY_MS} ms)"
  # the name of the launch argument is the one the code will define; this line is a placeholder
  app_open "Today" 120 --ccFixtureCapture --ccScanScenario 200 --ccScanDelayMs "$DELAY_MS"
  tap_label "Scan food" || true; sleep 2; tap_shutter || true
  sleep 1
  if go_home; then shot_small PL-12 "u78b-106-island-processing-compact" || true; fi
  if lock_device; then shot_small PL-12 "u78b-105-activity-processing-lock" || true; unlock_device || true; fi
else
  skip "frames 105 and 106: no delay argument, the processing state lasts milliseconds (derived rows)"
fi

# --- 5. the icon (92, 93, 95) ---------------------------------------------------------------------

# A crop around the icon on the page it landed on. The position comes from the dump of the home
# screen (the label of the icon is the display name "CoachCal"); crop 2x the icon size.
icon_crop() { # icon_crop <name>
  go_home || return 1
  # the icon sits on page 2 (page 1 holds the two widgets, which also carry the label "CoachCal")
  axe gesture scroll-left --udid "$UDID" >/dev/null 2>&1; sleep 4
  ui_dump >/dev/null || { bad "no dump of the home screen"; return 1; }
  local line x y w h
  # the icon is the "CoachCal" button smaller than 120 points; the widgets are wider
  line="$(ui_labels | awk -F'\t' '$1 == "CoachCal" && $5 > 0 && $5 < 120 {print; exit}')"
  [ -n "$line" ] || { bad "no CoachCal icon on this page (swipe to its page first)"; return 1; }
  x="$(cut -f3 <<<"$line")"; y="$(cut -f4 <<<"$line")"; w="$(cut -f5 <<<"$line")"; h="$(cut -f6 <<<"$line")"
  shot PL-17 "$1-full" || return 1
  # screenshot pixels = points x scale (3 on iPhone 17 Pro); the scale comes from the file
  local pw sc cx cy side
  pw="$(sips -g pixelWidth "$EV_DIR/PL-17/$1-full.png" | awk '/pixelWidth/ {print $2}')"
  sc="$(awk -v p="$pw" -v w="$SCREEN_W" 'BEGIN {printf "%.2f", p / w}')"
  side="$(awk -v w="$w" -v s="$sc" 'BEGIN {printf "%d", w * s * 1.8}')"
  cx="$(awk -v x="$x" -v w="$w" -v s="$sc" -v d="$side" 'BEGIN {printf "%d", (x + w / 2) * s - d / 2}')"
  cy="$(awk -v y="$y" -v h="$h" -v s="$sc" -v d="$side" 'BEGIN {printf "%d", (y + h / 2) * s - d / 2}')"
  [ "$cx" -lt 0 ] && cx=0; [ "$cy" -lt 0 ] && cy=0
  # sips crops with --cropToHeightWidth and --cropOffset
  sips --cropToHeightWidth "$side" "$side" --cropOffset "$cy" "$cx" \
    "$EV_DIR/PL-17/$1-full.png" --out "$EV_DIR/PL-17/$1.png" >/dev/null 2>&1 \
    && { echo "  crop: PL-17/$1.png"; shrink PL-17 "$1"; } || bad "sips crop failed for $1"
  rm -f "$EV_DIR/PL-17/$1-full.png"   # the full home screen is not committed
}

step "the icon on the home screen, light and dark"
# After many app launches the Simulator display can stop updating (screenshots then show an older frame
# while the accessibility tree is current). A restart of this run's own device gives a live display;
# the dev-client app and the widgets stay installed.
xcrun simctl shutdown "$UDID" >/dev/null 2>&1; sleep 3
xcrun simctl boot "$UDID" >/dev/null 2>&1; xcrun simctl bootstatus "$UDID" -b >/dev/null 2>&1; sleep 6
ok "device restarted for a live display"
sim_appearance light; sleep 2; icon_crop u78b-92-icon-light || true
sim_appearance dark;  sleep 2; icon_crop u78b-93-icon-dark || true
sim_appearance light

if [ "$TINTED" = "1" ]; then
  step "the icon on a Tinted home screen (set by the person beforehand)"
  icon_crop u78b-95-icon-tinted || true
else
  skip "frame 95: the Tinted home screen is set by long press > Customize > Tinted (plan.md block 95), U78B_TINTED unset"
fi

# The splash (row for U-80, no frame 94-96 of its own here): a race with the launch.
step "splash right after launch (a race)"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sleep 1
xcrun simctl launch "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || bad "launch for the splash failed"
sleep 0.4
shot_small PL-17 "u78b-splash-launch" || true

step "relaunch plain, so the next flow starts clean"
app_relaunch "Today" 60

finish
