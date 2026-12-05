#!/usr/bin/env bash
# Shared by scripts/rn/evidence/lib.sh and the "Seed the demo persona" step of
# .github/workflows/rn-evidence.yml (U-94): the two read an accessibility dump and a time limit the
# same way, so the definitions live here and nowhere else. Source it; it only defines functions.
#
#   . scripts/rn/evidence/tree.sh

# _descendants <pid>: the pids of every descendant of <pid>, children first (pgrep -P, recursive).
_descendants() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do
    echo "$child"
    _descendants "$child"
  done
}

# Run a command with a time limit (macOS has no timeout(1)); output passes through. U-120: the limit
# holds whatever the command does, so a process that ignores SIGTERM cannot hang the caller.
#   _bounded <seconds> command [argument ...]
# At the cap the watcher sends SIGTERM to the command; two seconds later it sends SIGKILL to the command
# and to every descendant it found at the cap. Returns the command's status, or 124 when the watcher
# stopped it (the convention of timeout(1)); so it returns within cap + 2 s plus the kill itself.
# Why not the process group: a non-interactive shell has no job control, so the command shares the
# caller's group and a group kill would take the caller too. Instead the descendants are listed with
# pgrep -P (recursive) BEFORE the TERM, while the tree is still connected (a parent that exits on TERM
# reparents its children to init), and each is sent KILL. A child that keeps the caller's stdout open
# would otherwise hold a $(...) capture open after the return.
_bounded() {
  local sec="$1" pid watcher rc flag
  shift
  flag="$(mktemp "${TMPDIR:-/tmp}/bounded.XXXXXX")" || flag=""
  "$@" &
  pid=$!
  (
    sleep "$sec"
    # Mark the stop first (the file holds the pids to sweep), then TERM, then KILL after 2 s.
    if [ -n "$flag" ]; then { echo "$pid"; _descendants "$pid"; } >"$flag" 2>/dev/null; fi
    kill -TERM "$pid" 2>/dev/null
    sleep 2
    # shellcheck disable=SC2046
    kill -KILL "$pid" $(_descendants "$pid") 2>/dev/null
  ) >/dev/null 2>&1 &
  watcher=$!
  disown "$watcher" 2>/dev/null || true   # no "Terminated" job notice in the transcript when it is stopped
  wait "$pid" 2>/dev/null
  rc=$?
  pkill -P "$watcher" >/dev/null 2>&1 || true   # its sleep
  kill "$watcher" >/dev/null 2>&1 || true
  if [ -n "$flag" ] && [ -s "$flag" ]; then
    # The watcher fired. The command may have left on the TERM while a child ignored it: sweep the
    # pids recorded at the cap (the pid itself is gone or killed already; a dead pid is not an error).
    # shellcheck disable=SC2046
    kill -KILL $(cat "$flag" 2>/dev/null) >/dev/null 2>&1 || true
    rc=124
  fi
  [ -n "$flag" ] && rm -f "$flag"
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
