#!/usr/bin/env bash
# SessionStart — write start-marker for Stop hook + inject git context (only on fresh starts).
set -euo pipefail

# Without jq every guard denies every Bash call and edit (gates-lib require_jq): say so once, up front.
if ! command -v jq >/dev/null 2>&1; then
  cat >/dev/null
  echo "⚠️ jq is not on PATH: the harness guards will block every Bash command and file edit until jq is installed."
  exit 0
fi

# A helper (gates-lib, K9): when it cannot do its job, one line and exit 0, never a block.
. "$(dirname "$0")/gates-lib.sh"
NOTE_PLAIN=1
fail_open
read_input || { note "session-start-context: $INPUT_BROKEN, so the session context was skipped."; exit 0; }
gates_ok || note "$GATES_BROKEN: the harness guards will block every Bash command and file edit. $GATES_FIX"

input=$HOOK_INPUT
session_id=$(echo "$input" | jq -r '.session_id // "unknown"')
cwd=$(echo "$input" | jq -r '.cwd // "."')
src=$(echo "$input" | jq -r '.source // "startup"')

# Same folder as stop-flag-reflect.sh; the OS sandbox lets Bash write only under $TMPDIR.
tmpbase="${TMPDIR:-/tmp}"
tmpbase="${tmpbase%/}"
mkdir -p "$tmpbase/claude-sessions"
# Sweep stale markers (>24h) so the folder doesn't grow forever
find "$tmpbase/claude-sessions" -maxdepth 1 -type f -name '*.start' -mtime +1 -delete 2>/dev/null || true

# Always write a fresh marker for this session — Stop hook compares memory mtimes against it
touch "$tmpbase/claude-sessions/$session_id.start"

# Heavy git context: only on a truly new context window
case "$src" in
  startup|clear)
    if git -C "$cwd" rev-parse 2>/dev/null >/dev/null; then
      # symbolic-ref also names an unborn branch (no commits yet); a detached HEAD falls back to its hash.
      branch=$(git -C "$cwd" symbolic-ref --quiet --short HEAD 2>/dev/null ||
        git -C "$cwd" rev-parse --short HEAD 2>/dev/null || echo unknown)
      last=$(git -C "$cwd" log -1 --pretty='%h %s' 2>/dev/null || echo "none yet")
      changed=$(git -C "$cwd" status --short 2>/dev/null | head -20)
      echo "## Session context"
      echo
      echo "- Branch: \`$branch\`"
      echo "- Last commit: $last"
      if [ -n "$changed" ]; then
        echo "- Working tree (first 20 entries):"
        echo '```'
        echo "$changed"
        echo '```'
      else
        echo "- Working tree: clean"
      fi
      echo
    fi
    ;;
esac

# Active migration plan(s) — fire on every source. Cheap (3 lines); most valuable
# on `compact` where prior nuances were summarized away.
if ls "${CLAUDE_PROJECT_DIR:-$cwd}"/.claude/tmp/*-plan.md >/dev/null 2>&1; then
  echo "⚠️ Active migration plan(s):"
  ls "${CLAUDE_PROJECT_DIR:-$cwd}"/.claude/tmp/*-plan.md
  echo "Re-read before acting; use /migration to continue."
  echo
fi

# Gate state — mode and active stage, on every source (survives compaction).
# Spec hint: branch flow needs the spec committed on HEAD (v04 AC-89); merge flow reads the base ref.
if [ "$(gate_get '.mode')" = "autonomous" ]; then
  echo "🤖 Autonomous mode (.claude/gates.json): no diff confirmations; never install anything, never push;"
  echo "commit per phase; unresolved decisions go to NEEDS HUMAN DECISION in the report."
  echo
fi
stage=$(active_stage)
if [ -n "$stage" ]; then
  tasks=$(tasks_file)
  if [ -f "$tasks" ]; then
    progress=$(jq -r '"\([.tasks[] | select(.passes == true)] | length)/\(.tasks | length) tasks passing"' "$tasks" 2>/dev/null || echo "${tasks##*/} unreadable")
    echo "📋 Active stage: $stage — $progress (.claude/bin/verify to re-check)."
  else
    # The next step, so the model does not have to remember the order: spec first, then plan.
    specs=$(gate_get '.specsDir')
    spec="${specs:-docs/specs}/$stage/SPEC.md"
    closed=""
    [ "$(gate_get '.specGate')" = "off" ] || closed=" (code is closed until then)"
    if ! flow=$(spec_flow); then
      echo "📋 Active stage: $stage — gates.json → specFlow \"$flow\" is not a spec flow; use one of: ${SPEC_FLOWS}."
    elif [ "$flow" = "branch" ]; then
      # Branch flow (v04 AC-89): the spec must be committed on HEAD; the base ref is not read.
      if git -C "$PROJECT_DIR" cat-file -e "HEAD:$spec" 2>/dev/null; then
        echo "📋 Active stage: $stage — spec committed on this branch, no subtasks.json yet. Next: /plan $stage$closed."
      else
        echo "📋 Active stage: $stage — no spec committed on this branch yet. Next: /spec $stage, commit it, then the human approves it (gate:spec-approve)."
      fi
    elif ref=$(base_ref); [ -z "$ref" ]; then
      echo "📋 Active stage: $stage — base branch '$(gate_get '.baseBranch')' not found; set baseBranch in .claude/gates.json."
    elif ! git -C "$PROJECT_DIR" cat-file -e "$ref:$spec" 2>/dev/null; then
      echo "📋 Active stage: $stage — no merged spec yet. Next: /spec $stage, then a human merges its MR."
    elif ! git -C "$PROJECT_DIR" cat-file -e "HEAD:$spec" 2>/dev/null; then
      echo "📋 Active stage: $stage — the spec is merged into $ref but not in this branch. Next: merge or rebase on $ref."
    else
      echo "📋 Active stage: $stage — spec merged, no subtasks.json yet. Next: /plan $stage$closed."
    fi
  fi
  echo
fi
if [ "$(gate_get '.specGate')" != "off" ] && repo_is_empty; then
  echo "🌱 No commits yet: spec-gate stays open until the first commit — scaffold first."
  echo
fi

# Defect 131: a keep-awake left by a run that is not live (not waiting, and no live driver). Reads only.
runs="$PROJECT_DIR/.claude/tmp/runs"
left=""
for f in "$runs"/r-*/awake.pid; do
  [ -f "$f" ] || continue
  id=$(basename "$(dirname "$f")")
  status=$(jq -r '.status // empty' "$runs/$id/run.json" 2>/dev/null || true)
  [ "$status" = "waiting" ] && continue
  if [ "$status" = "running" ]; then
    driver=$(jq -r --arg id "$id" 'select(.id == $id) | .pid // empty' "$runs/lock" 2>/dev/null || true)
    case "$driver" in
      ''|0*|*[!0-9]*) ;;
      *) kill -0 "$driver" 2>/dev/null && continue ;;
    esac
  fi
  while IFS= read -r pid || [ -n "$pid" ]; do
    pid="${pid%$'\r'}"
    case "$pid" in ''|0*|*[!0-9]*) continue ;; esac
    # "Not permitted" means the process exists; any other failure means it is gone.
    if ! err=$(LC_ALL=C; kill -0 "$pid" 2>&1); then
      case "$err" in *"not permitted"*) ;; *) continue ;; esac
    fi
    # An empty answer: ps cannot check, so do not call the kill safe. Another program has the pid: the keep-awake is gone.
    comm=$(ps -o comm= -p "$pid" 2>/dev/null || true)
    line="⚠️ Leftover keep-awake of run $id (not live): pid $pid"
    case "${comm##*/}" in
      caffeinate|systemd-inhibit) line="$line. Stop it outside the sandbox: kill $pid" ;;
      '') line="$line was not checked. Outside the sandbox, first confirm that it is caffeinate or systemd-inhibit: ps -p $pid -o comm= — then: kill $pid" ;;
      *) continue ;;
    esac
    left="$left
$line"
  done <"$f"
done
if [ -n "$left" ]; then
  printf '%s\n\n' "${left#?}"
fi

# A hook file that can never run: not registered in settings, or registered but not executable.
broken=""
for h in "$PROJECT_DIR"/.claude/hooks/*.sh; do
  [ -f "$h" ] || continue
  name=$(basename "$h")
  [ "$name" = gates-lib.sh ] && continue # sourced by the gates, not a hook
  # grep reads the files itself: `cat … | grep -q` can die of SIGPIPE under pipefail on a big file.
  # The closing quote of the JSON string keeps `x.sh` from matching `x.sh.bak`.
  if ! grep -qF "hooks/$name\"" "$PROJECT_DIR"/.claude/settings*.json 2>/dev/null; then
    broken="$broken
⚠️ Hook $name is in .claude/hooks/ but not registered in .claude/settings.json — it never runs."
  elif [ ! -x "$h" ]; then
    broken="$broken
⚠️ Hook $name is registered but not executable — it never runs. Fix: chmod +x .claude/hooks/$name"
  fi
done
if [ -n "$broken" ]; then
  printf '%s\n\n' "${broken#?}"
fi

# Pending /reflect notice — always (cheap), regardless of source
if [ -f "$tmpbase/.claude-reflect-pending" ]; then
  echo "💡 Memory was modified in the previous session — consider running \`/reflect\` to consolidate."
  echo
  rm -f "$tmpbase/.claude-reflect-pending"
fi

exit 0
