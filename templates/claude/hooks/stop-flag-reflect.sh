#!/usr/bin/env bash
# Stop — fires every assistant turn. Keep work tiny.
# If any memory file changed since session start, raise the /reflect-pending flag.
set -euo pipefail
# A helper (gates-lib, K9): when it cannot do its job, one line and exit 0 — exit 2 here would stop the turn ending.
. "$(dirname "$0")/gates-lib.sh"
fail_open
if ! command -v jq >/dev/null 2>&1; then
  cat >/dev/null
  note "stop-flag-reflect: jq is not on PATH, so the /reflect check was skipped. Install jq."
  exit 0
fi
read_input || { note "stop-flag-reflect: $INPUT_BROKEN, so the /reflect check was skipped."; exit 0; }

input=$HOOK_INPUT
session_id=$(echo "$input" | jq -r '.session_id // "unknown"')
# Same folder as session-start-context.sh; the OS sandbox lets Bash write only under $TMPDIR.
tmpbase="${TMPDIR:-/tmp}"
tmpbase="${tmpbase%/}"
marker="$tmpbase/claude-sessions/$session_id.start"
[ -f "$marker" ] || exit 0

# Self-derive the auto-memory dir slug from the session cwd (every "/" → "-").
cwd=$(echo "$input" | jq -r '.cwd // empty')
[ -z "$cwd" ] && exit 0
slug="${cwd//\//-}"
MEM="$HOME/.claude/projects/${slug}/memory"
[ -d "$MEM" ] || exit 0

# -quit stops at first match → ~few ms even if memory has many files
if find "$MEM" -maxdepth 1 -name '*.md' -newer "$marker" -print -quit 2>/dev/null | grep -q .; then
  touch "$tmpbase/.claude-reflect-pending"
fi

# Do NOT remove the marker — Stop fires on every turn within the same session.
exit 0
