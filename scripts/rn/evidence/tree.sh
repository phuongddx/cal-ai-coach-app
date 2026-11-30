#!/usr/bin/env bash
# Shared by scripts/rn/evidence/lib.sh and the "Seed the demo persona" step of
# .github/workflows/rn-evidence.yml (U-94): the two read an accessibility dump and a time limit the
# same way, so the definitions live here and nowhere else. Source it; it only defines functions.
#
#   . scripts/rn/evidence/tree.sh

# Run a command with a time limit (macOS has no timeout(1)); output passes through, rc 143 on a kill.
#   _bounded <seconds> command [argument ...]
_bounded() {
  local sec="$1" pid watcher rc
  shift
  "$@" &
  pid=$!
  ( sleep "$sec"; kill "$pid" 2>/dev/null ) >/dev/null 2>&1 &
  watcher=$!
  disown "$watcher" 2>/dev/null || true   # no "Terminated" job notice in the transcript when it is stopped
  wait "$pid" 2>/dev/null
  rc=$?
  pkill -P "$watcher" >/dev/null 2>&1 || true   # its sleep
  kill "$watcher" >/dev/null 2>&1 || true
  return "$rc"
}

# tree_is_empty [dump file]: true (0) when the `axe describe-ui` dump carries no label of the app: no
# element other than the Application root has a non-empty AXLabel. That is the wedge of run
# 46357625949 (application -> one group -> a group without children, while Metro had logged
# first-render). A missing, empty or unparsable file is not an empty tree (rc 1): nothing was read.
tree_is_empty() {
  local file="${1:-${DUMP_FILE:-}}" n
  [ -n "$file" ] && [ -s "$file" ] || return 1
  n="$(jq -r '[.. | objects | select(.type != "Application" and ((.AXLabel // "") != ""))] | length' "$file" 2>/dev/null)" || return 1
  [ "$n" = "0" ]
}
