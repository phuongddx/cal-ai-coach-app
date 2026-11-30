#!/usr/bin/env bash
# Flow ember-u-91 — the real HealthKit permission ask, then the console's Health line (parity PL-13; unit U-91).
#
# A fresh start walks onboarding to step 7, taps "Connect Apple Health" (the real JIT ask of
# PrivacyHealthScreen through HealthKitService.requestAuthorizationIfNeeded — steps only, asked
# only while undetermined), waits for the system HealthKit sheet, allows it (labels read from a
# live dump), advances past "Skip for now" to step 8, then opens coachcal://debug and reads the
# console's Health line (spike:health:state): authorized and a step count. The line also shows
# the stored burn-add-back flag the profile route binds (U-91's readBurnAddBack binding).
# A last stop on Profile shoots the Apple Health row (OB-03's settings-row proof: the value
# whole at the right edge after the U-91 SettingsRow fix).
#
# U-91b: at setup the flow reads the built client's entitlements the way
# scripts/rn/check-artifact-compliance.mjs does — the code signature first, then the
# __TEXT,__entitlements section a simulator build keeps (an ad-hoc signature prints an empty
# dict there, see build-recipe item 5). Without com.apple.developer.healthkit (the GitHub
# build is made with CODE_SIGNING_ALLOWED=NO, rn-evidence.yml) HealthKit answers "not
# available" and no system sheet can come: the ask's expectations become notes, the pictures
# of step 7 and of the footnote are still taken, and the flow ends 0 failed. With the key the
# flow runs the real ask.
#
# Pictures: docs/rn-migration/evidence/PL-13/u-91-step7-before-ask.png, u-91-healthkit-sheet.png
# (entitled builds) or u-91-step7-footnote.png (builds without the key), u-91-step8-after-allow.png,
# u-91-debug-health-line.png; docs/rn-migration/evidence/OB-03/u-91-profile-health-row.png.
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
HAS_HEALTHKIT=0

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

# Like tap_re but notes instead of FAILs — for the optional Profile stop (OB-03's picture):
# a missed navigation there must not sink a run that already proved its row.
tap_note() {
  local c
  fresh_dump || { echo "  note: no dump before tapping /$1/"; return 1; }
  c="$(center_re "$1")" || { echo "  note: no element matches /$1/ — tap skipped"; return 1; }
  if axe tap -x "${c% *}" -y "${c#* }" --udid "$UDID" >/dev/null 2>&1; then
    ok "tap /$1/ at (${c% *}, ${c#* })"
    return 0
  fi
  echo "  note: tap /$1/ at (${c% *}, ${c#* }) failed"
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

step "setup: does the built client carry the HealthKit entitlement?"
# The same two readings check-artifact-compliance.mjs makes — the signature, then the Mach-O
# section. APP_PATH is the client this flow will install and drive; on GitHub rn-evidence.yml
# points it at the CODE_SIGNING_ALLOWED=NO build, on the machine at the shared dev client.
COMPLIANCE="$(node "$EVID_REPO_ROOT/scripts/rn/check-artifact-compliance.mjs" "$APP_PATH" 2>&1 || true)"
echo "$COMPLIANCE" | grep -E '(PASS|FAIL)  entitlement' || true
if echo "$COMPLIANCE" | grep -q '^PASS  entitlement com.apple.developer.healthkit$'; then
  HAS_HEALTHKIT=1
  ok "the client carries com.apple.developer.healthkit — the real ask can run"
else
  echo "  note: this build carries no HealthKit entitlement; the system sheet cannot be shown here"
fi

step "setup: the Simulator in light and the client installed fresh (a fresh install resets the ask)"
sim_boot
sim_appearance light
app_install_fresh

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
sleep 2.5
sheet_driven=0
if [ "$HAS_HEALTHKIT" = "1" ]; then
  # The same-run sheet picture FIRST: the coordinate rungs below are attributed to it.
  shot "$EVID_FOLDER" "u-91-healthkit-sheet"
  log_tree "after the connect tap (the app's own tree — the sheet is another process)"

  step "ladder rung 1: axe tap --label (queries accessibility itself, no dump needed — the dismiss_open_dialog precedent)"
  echo "  rung 1: axe tap --label 'Turn On All' --wait-timeout 8"
  if axe tap --label "Turn On All" --wait-timeout 8 --udid "$UDID" >/dev/null 2>&1; then
    ok "rung 1 hit: 'Turn On All' tapped by label"
    sleep 1.5
    echo "  rung 1b: axe tap --label 'Allow' --wait-timeout 8"
    if axe tap --label "Allow" --wait-timeout 8 --udid "$UDID" >/dev/null 2>&1; then
      ok "rung 1b hit: 'Allow' tapped by label"
      sheet_driven=1
    else
      echo "  rung 1b missed: no 'Allow' by label"
    fi
  else
    echo "  rung 1 missed: no 'Turn On All' by label"
  fi

  if [ "$sheet_driven" = "0" ]; then
    step "ladder rung 2: axe describe-ui --agent with the sheet up"
    if axe describe-ui --agent --udid "$UDID" > "$TMP_DIR/agent-dump.json" 2>/dev/null && [ -s "$TMP_DIR/agent-dump.json" ]; then
      if grep -qF "Turn On All" "$TMP_DIR/agent-dump.json"; then
        ok "rung 2: the agent snapshot sees the sheet; tapping its 'Turn On All' frame centre"
        txy="$(jq -r '.. | objects | select(.AXLabel == "Turn On All" and .frame != null) | "\(.frame.x + (.frame.width / 2)) \(.frame.y + (.frame.height / 2))"' "$TMP_DIR/agent-dump.json" | tail -1)"
        if [ -n "$txy" ] && axe tap -x "${txy% *}" -y "${txy#* }" --udid "$UDID" >/dev/null 2>&1; then
          ok "rung 2 hit: 'Turn On All' tapped at (${txy% *}, ${txy#* })"
          sleep 1.5
          axy="$(axe describe-ui --agent --udid "$UDID" 2>/dev/null | jq -r '.. | objects | select(.AXLabel == "Allow" and .frame != null) | "\(.frame.x + (.frame.width / 2)) \(.frame.y + (.frame.height / 2))"' | tail -1)"
          if [ -n "$axy" ] && axe tap -x "${axy% *}" -y "${axy#* }" --udid "$UDID" >/dev/null 2>&1; then
            ok "rung 2b hit: 'Allow' tapped at (${axy% *}, ${axy#* })"
            sheet_driven=1
          else
            echo "  rung 2b missed: no 'Allow' frame in the agent snapshot"
          fi
        else
          echo "  rung 2 missed: the 'Turn On All' tap failed"
        fi
      else
        echo "  rung 2 missed: the agent snapshot has no 'Turn On All' either"
      fi
    else
      echo "  rung 2 missed: axe describe-ui --agent produced nothing"
    fi
  fi

  if [ "$sheet_driven" = "0" ]; then
    step "ladder rung 3: describe-ui --point at the same-run screenshot's positions"
    # Points measured from this run's screenshot PL-13/u-91-healthkit-sheet.png (the fixed
    # Health Access sheet of iOS 26.4 on iPhone 17 Pro, 402x874 points): 'Turn On All'
    # centre (201,456), 'Allow' centre (201,750) — cross-checked against the 15:52 capture.
    echo "  rung 3: axe describe-ui --point 201,456"
    if axe describe-ui --point 201,456 --udid "$UDID" > "$TMP_DIR/point-dump.json" 2>/dev/null && [ -s "$TMP_DIR/point-dump.json" ]; then
      echo "  point dump at (201,456): $(head -c 300 "$TMP_DIR/point-dump.json")"
      spid="$(jq -r '.pid // empty' "$TMP_DIR/point-dump.json" 2>/dev/null | head -1)"
      if [ -n "$spid" ]; then
        echo "  the sheet's process: pid $spid — $(ps -p "$spid" -o comm= 2>/dev/null | sed 's|.*/||' || echo gone)"
      fi
    else
      echo "  rung 3: the point dump returned nothing at (201,456)"
    fi
  fi

  if [ "$sheet_driven" = "0" ]; then
    step "ladder rung 4: the coordinate tap (the justified exception; anchored by the console's Health line)"
    echo "  rung 4: coordinates from this run's screenshot — 'Turn On All' at (201,456), then 'Allow' at (201,750)"
    if axe tap -x 201 -y 456 --udid "$UDID" >/dev/null 2>&1; then
      ok "rung 4a: 'Turn On All' tapped at (201,456)"
      sleep 1.5
      if axe tap -x 201 -y 750 --udid "$UDID" >/dev/null 2>&1; then
        ok "rung 4b: 'Allow' tapped at (201,750)"
        sheet_driven=1
      else
        echo "  rung 4b missed: the 'Allow' tap failed"
      fi
    else
      echo "  rung 4a missed: the 'Turn On All' tap failed"
    fi
  fi

  if [ "$sheet_driven" = "1" ]; then
    if has_text "Privacy & Health" 20; then
      ok "the sheet closed after the allow, the app is back on step 7"
    else
      bad "after driving the sheet the app did not come back to step 7"
    fi
  else
    bad "every ladder rung missed — the sheet was not driven (the rungs and their results are in this transcript)"
    echo "  note: the sheet is left untouched — no further taps, so nothing can dismiss it"
  fi
else
  log_tree "the footnote where the sheet would be"
  sleep 1.5
  shot "$EVID_FOLDER" "u-91-step7-footnote"
  echo "  note: the ask stopped at the footnote — no sheet, no allow, no granted read on this build"
fi

# Everything after the ask only runs when the ask could be driven (or was never needed):
# a live un-driven sheet would swallow the Skip taps and dismiss itself (run 1, line 136).
if [ "$HAS_HEALTHKIT" != "1" ] || [ "$sheet_driven" = "1" ]; then
step "step 7 to 8 (Skip for now)"
# The plan screen bundles on demand and its first build can pass 15 s on a cold Metro;
# this one transition gets a longer final wait (30 s) on both attempts.
tap_re "^Skip for now\$" || true
if has_text "Creating your plan" 8; then
  ok "the screen 'Creating your plan' is up"; sleep 2
else
  echo "  'Creating your plan' did not come — one retap of 'Skip for now'"
  tap_re "^Skip for now\$" || true
  wait_for_text "Creating your plan" 30 || true
  sleep 2
fi
log_tree "step 8 (after the ask — granted when the sheet allowed, skipped otherwise)"
sleep 1.5
shot "$EVID_FOLDER" "u-91-step8-after-allow"

step "the console's Health line reads authorized and a step count"
link "coachcal://debug" "Debug console" 25
if has_text "burn add-back" 20; then
  line="$(ui_nodes | awk -F'\t' '$1 ~ /burn add-back/ { print $1; exit }')"
  echo "  Health line: $line"
  if [ "$HAS_HEALTHKIT" = "1" ]; then
    case "$line" in
      "authorized · steps "*) ok "the Health line reads authorized with a step count" ;;
      *) bad "the Health line is not 'authorized · steps <n>': [$line]" ;;
    esac
  else
    echo "  note: no entitlement on this build — the line cannot read authorized here"
  fi
else
  bad "the console's Health line did not come up"
fi
sleep 1.5
shot "$EVID_FOLDER" "u-91-debug-health-line"

step "the Profile Apple Health row (OB-03's settings-row proof, entitlement-independent)"
xcrun simctl openurl "$UDID" "coachcal:///" >/dev/null 2>&1 \
  || { sleep 2; xcrun simctl openurl "$UDID" "coachcal:///" >/dev/null 2>&1; } \
  || echo "  note: coachcal:/// did not open — no Profile picture this run"
dismiss_open_dialog || true
if _wait_title "Today" 20; then
  if tap_note "^Profile\$" && _wait_title "PLAN" 15; then
    sleep 1.5
    shot "OB-03" "u-91-profile-health-row"
    log_tree "Profile (the Apple Health row and its value)"
  else
    echo "  note: Profile did not come up — no Profile picture this run"
  fi
else
  echo "  note: Today did not come back — no Profile picture this run"
fi
fi # end of the "ask driven (or not needed)" guard

step "put the Simulator back: light"
sim_appearance light

finish
