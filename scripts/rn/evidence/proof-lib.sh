#!/usr/bin/env bash
# Stub proof of two helpers of scripts/rn/evidence/lib.sh: a failed accessibility dump leaves a
# trace, and a tap that needs a dump is retried until it really tapped. axe is a shell function, so
# no Simulator is touched; lib.sh is sourced with a stand-in SIM_UDID. Not part of the gate.
#
#   bash scripts/rn/evidence/proof-lib.sh [worktree]
#
set -uo pipefail
WT="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}"
cd "$WT" || exit 2
export SIM_UDID=00000000-0000-0000-0000-000000000000
export METRO_LOG="${TMPDIR:-/tmp}/cc-proof-metro.log"
: >"$METRO_LOG"
PROOF_FAILS=0
source scripts/rn/evidence/lib.sh
checks=0
assert() { if [ "$1" = 0 ]; then checks=$((checks + 1)); echo "  ok: $2"; else echo "  FAIL: $2"; PROOF_FAILS=$((PROOF_FAILS + 1)); fi; }

axe() { case "$AXE_MODE" in
  error) echo "boom from axe" >&2; return 3 ;;
  empty) : ;;
  slow) sleep 5 ;;
  good) echo '{"AXLabel":"Scan food","type":"Button","frame":{"x":1,"y":2,"width":3,"height":4}}' ;;
esac }

rm -f "$TMP_DIR/axe-failures.log"

echo "=== a dump whose axe exits with an error"
AXE_MODE=error
out="$(ui_dump 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && grep -q "accessibility dump failed" <<<"$out" && grep -q "boom from axe" <<<"$out"; assert $? "the failure is a note that carries axe's last words (rc $rc; output: $(tr '\n' '|' <<<"$out"))"
[ "$(wc -l <"$TMP_DIR/axe-failures.log" | tr -d ' ')" = 1 ]; assert $? "one line in axe-failures.log"

echo "=== a dump that comes back empty"
rm -f "$TMP_DIR/axe-failures.log"
AXE_MODE=empty
out="$(ui_dump 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && grep -q "empty tree" <<<"$out"; assert $? "an empty dump is named (rc $rc; output: $(tr '\n' '|' <<<"$out"))"

echo "=== a dump that overruns its limit"
rm -f "$TMP_DIR/axe-failures.log"
AXE_MODE=slow
out="$(CC_AXE_TIMEOUT=1 ui_dump 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && grep -q "124" <<<"$out"; assert $? "a timed-out dump names the watchdog status 124 (rc $rc; output: $(tr '\n' '|' <<<"$out"))"

echo "=== the note does not flood the transcript"
rm -f "$TMP_DIR/axe-failures.log"
AXE_MODE=error
out="$(for i in 1 2 3 4 5 6 7 8 9; do ui_dump || true; done; true)"
notes="$(grep -c "accessibility dump failed" <<<"$out" || true)"
[ "$notes" = 2 ] && grep -q "1 so far" <<<"$out" && grep -q "5 so far" <<<"$out"; assert $? "nine failures print two notes, the first and the fifth (notes: $notes)"
[ "$(wc -l <"$TMP_DIR/axe-failures.log" | tr -d ' ')" = 9 ]; assert $? "every failure is a line of the log"

echo "=== a good dump is silent"
AXE_MODE=good
out="$(ui_dump 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && [ -z "$(grep -v "^$DUMP_FILE$" <<<"$out")" ]; assert $? "a dump that works prints nothing but its file name"

echo "=== retry_tap: a tap that fails twice, then lands"
TAP_LOG="$TMP_DIR/taps.log"; : >"$TAP_LOG"
flaky_tap() { echo tap >>"$TAP_LOG"; [ "$(wc -l <"$TAP_LOG" | tr -d ' ')" -ge 3 ]; }
out="$(retry_tap 4 flaky_tap 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && [ "$(wc -l <"$TAP_LOG" | tr -d ' ')" = 3 ] && [ -z "$out" ]; assert $? "the third attempt tapped and nothing was printed (rc $rc; output: $(tr '\n' '|' <<<"$out"))"

echo "=== retry_tap: a tap that never lands says so and counts one FAIL"
never_taps() { return 1; }
out="$(retry_tap 2 never_taps 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && grep -q "FAIL: never_taps never tapped" <<<"$out"; assert $? "after the last attempt one FAIL line names the tap (rc $rc; output: $(tr '\n' '|' <<<"$out"))"
before="$FAILS"
retry_tap 2 never_taps >/dev/null 2>&1
[ "$((FAILS - before))" -eq 1 ]; assert $? "the failed retries count as one FAIL in this shell ($((FAILS - before)))"

echo "=== retry_tap: the sleep between attempts is short"
start="$SECONDS"
retry_tap 2 never_taps >/dev/null 2>&1
[ "$((SECONDS - start))" -le 6 ]; assert $? "two failed attempts take no more than 6 seconds ($((SECONDS - start)) s)"

rm -f "$TMP_DIR/axe-failures.log" "$TMP_DIR/axe-stderr.txt" "$TMP_DIR/taps.log" "$TMP_DIR/ui-dump.json" 2>/dev/null
rmdir "$TMP_DIR" 2>/dev/null
echo "proof: $checks assertions passed, $PROOF_FAILS failed"
[ "$PROOF_FAILS" -eq 0 ]
