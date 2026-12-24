#!/usr/bin/env bash
# PreToolUse guard — Edit|Write|MultiEdit|NotebookEdit: protects the harness itself, generated + secret
# files; Read|Grep: denies generated files, node_modules and coverage, and asks before reading a file that holds secrets.
set -euo pipefail
# Without gates-lib.sh the source below would crash (exit 1) and let the call through (K9): block instead.
lib="$(dirname "$0")/gates-lib.sh"
[ -f "$lib" ] && [ -r "$lib" ] || {
  echo "Blocked: $lib is missing or not readable, so ${0##*/} cannot check this call. A human restores it with: agent-stack update." >&2
  exit 2
}
. "$lib"
fail_closed
require_jq
require_gates
require_input

input=$HOOK_INPUT
tool=$(printf '%s' "$input" | jq -r '.tool_name // empty')
path=$(printf '%s' "$input" | jq -r '.tool_input.file_path // .tool_input.notebook_path // .tool_input.path // empty')
[ -z "$path" ] && exit 0
rel=$(rel_path "$path")

case "$tool" in
  Read|Grep)
    # Build output, the lockfile, node_modules, coverage: noise for the model. Denied here, not with Read(...)
    # rules in settings.local.json — with the OS sandbox on, those would apply to Bash too. node_modules/ and
    # coverage/ are fixed here; the rest is gates.json → protectedGlobs.
    deny=0
    case "$rel" in
      node_modules|node_modules/*|*/node_modules|*/node_modules/*|coverage|coverage/*|*/coverage|*/coverage/*) deny=1 ;;
    esac
    if [ "$deny" = 0 ] && gate_list '.protectedGlobs' | glob_match_any "$rel"; then deny=1; fi
    if [ "$deny" = 1 ]; then
      echo "Blocked: $rel is build output, a lockfile, node_modules or coverage — reading it only fills the context. Read the source file instead." >&2
      exit 2
    fi
    # Reading secrets: whatever lands in the context can leak through any later tool call.
    if is_secret_path "$rel"; then
      decide_ask "Reading $rel — it may hold secrets, and what the agent reads can leak. Read the .example copy, or confirm."
    fi
    exit 0
    ;;
esac

# Harness self-protection — the enforcement layer is edited by a human, never by the agent.
# Without this one Edit could switch any guard off. (Bash writes are not covered: blocklist, not a sandbox.)
# Matched on the resolved path (`.claude/./hooks`, `.claude//hooks`, `x/../.claude/hooks` all resolve) and
# in lower case: on a case-insensitive filesystem `.Claude/Hooks/…` is the same file.
rel_lc=$(printf '%s' "$rel" | tr '[:upper:]' '[:lower:]')
# The same path by text (`..` folded, no link followed), relative to the project, in lower case: a link that points out
# of the folder (`.agents -> /elsewhere`) moves the resolved path out of the project, so both are looked at.
case "$path" in /*) txt=$path ;; *) txt="$PROJECT_DIR/${path#./}" ;; esac
txt=$(lex_norm "$txt")
for root in "$PROJECT_DIR" "$(canon_dir "$PROJECT_DIR")"; do
  case "$txt" in "$root"/*) txt=${txt#"$root"/}; break ;; esac
done
txt_lc=$(printf '%s' "$txt" | tr '[:upper:]' '[:lower:]')
for cand in "$rel_lc" "$txt_lc"; do
  case "$cand" in
    .claude/hooks/*|.claude/bin/*|.claude/settings.json|.claude/settings.local.json|.claude/gates.json|\
    */.claude/hooks/*|*/.claude/bin/*|*/.claude/settings.json|*/.claude/settings.local.json|*/.claude/gates.json)
      echo "Blocked: $rel is part of the harness enforcement layer — only a human edits it, by hand." >&2
      exit 2
      ;;
  esac
done

# The switchboard (workflows, roles): only a human changes it. No setting turns this off.
for cand in "$rel_lc" "$txt_lc"; do
  case "$cand" in
    .agents/switchboard|.agents/switchboard/*|*/.agents/switchboard|*/.agents/switchboard/*)
      echo "Blocked: $rel is the switchboard — only a human changes it, by hand. Put the proposed change in the report or in the chat as a block to paste." >&2
      exit 2
      ;;
  esac
done

# The acceptance marks (`.agents/accepted/`): only a human accepts a run, and `agent-stack accept` writes the mark. No setting turns this off.
for cand in "$rel_lc" "$txt_lc"; do
  case "$cand" in
    .agents/accepted|.agents/accepted/*|*/.agents/accepted|*/.agents/accepted/*)
      echo "Blocked: $rel is an acceptance mark — only a human accepts a run, in their own terminal: agent-stack accept <run-id> or, in the operator chat, agent-stack accept <run-id> --popup. Say in the report which run waits." >&2
      exit 2
      ;;
  esac
done

# Role texts (`.claude/agents/`), skills (`.claude/skills/` and `.agents/skills/`) and AGENTS.md: only a human changes them;
# an agent puts the proposal in the chat. `.claude/rules/` and `.claude/tmp/` stay open: pattern-scout writes drafts of rules,
# and each tool writes temporary files. Matched on the resolved path and on the text path, so a skill that is a link into
# `.agents/skills` is closed by its resolved path. `templates/claude/skills/` (no dot) is the source of the harness and stays open.
# AGENTS.md: in the project root in any letter case (on a case-insensitive disk it is the same file); in a sub-folder only
# the exact name, so a page such as `docs/agents.md` stays open.
blocked_line=""
for cand in "$rel_lc" "$txt_lc"; do
  case "$cand" in
    .claude/agents|.claude/agents/*|*/.claude/agents|*/.claude/agents/*|\
    .agents/skills|.agents/skills/*|*/.agents/skills|*/.agents/skills/*|\
    .claude/skills|.claude/skills/*|*/.claude/skills|*/.claude/skills/*|\
    agents.md) blocked_line=1 ;;
  esac
done
for cand in "$rel" "$txt"; do
  case "$cand" in */AGENTS.md) blocked_line=1 ;; esac
done
if [ -n "$blocked_line" ]; then
  echo "Blocked: $rel is a role text (.claude/agents/), a skill (.claude/skills/ or .agents/skills/) or AGENTS.md — only a human changes it, by hand. Put the proposed change in the chat as a block to paste." >&2
  exit 2
fi

# CLAUDE.md is the project's rulebook: the human edits it by hand, never a role or a chat.
case "$rel_lc" in
  claude.md|*/claude.md)
    echo "Blocked: $rel is the project's instructions — only a human edits it, by hand. Put a proposed change in the report." >&2
    exit 2
    ;;
esac

# The folder of the run lock: the spec-gate bypass trusts it.
case "$rel_lc" in
  .claude/tmp/runs/*|*/.claude/tmp/runs/*)
    echo "Blocked: $rel is in the run folder — only agent-stack start and resume write the lock there." >&2
    exit 2
    ;;
esac

# The folder of the runner (run file, journal, call records): the spec-gate bypass trusts it too.
case "$rel_lc" in
  .claude/tmp/workflow-runs/*|*/.claude/tmp/workflow-runs/*)
    echo "Blocked: $rel is in the run folder of the runner — only agent-stack start and resume write there." >&2
    exit 2
    ;;
esac

# A stage plan: only .claude/bin/verify updates `passes`. A new plan may be written, all tasks unproven.
case "$rel_lc" in
  .claude/tmp/*/subtasks.json|.claude/tmp/*/tasks.json)
    # A stage has one plan, under the new name or the old one (ADR 0015): neither is written over the other.
    dir=$(dirname "$rel")
    for have in "$rel" "$dir/subtasks.json" "$dir/tasks.json"; do
      if [ -e "$PROJECT_DIR/$have" ]; then
        echo "Blocked: $have is updated only by .claude/bin/verify. To re-plan, delete it (rm) and write a fresh plan." >&2
        exit 2
      fi
    done
    if ! printf '%s' "$input" | jq -r '.tool_input.content // ""' |
      jq -e '(.tasks | type == "array") and (.tasks | length > 0) and ([.tasks[] | .passes == true] | any | not)' >/dev/null 2>&1; then
      echo "Blocked: a new $rel must be valid JSON with a non-empty tasks array and every task at \"passes\": false — only verify proves them; an empty plan would open spec-gate with nothing to check." >&2
      exit 2
    fi
    ;;
esac

# Generated files and lockfiles (gates.json → protectedGlobs) — regenerate, never hand-edit.
if gate_list '.protectedGlobs' | glob_match_any "$rel"; then
  echo "Blocked: $rel is generated (build output or lockfile) — regenerate it, never edit it by hand." >&2
  exit 2
fi

case "$path" in
  *.env|*.env.*)
    jq -n '{
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: "Editing an env file — it may contain secrets. Confirm before writing."
      }
    }'
    exit 0
    ;;
esac

exit 0
