#!/usr/bin/env bash
# PreToolUse(Edit|Write|MultiEdit|NotebookEdit) — the spec always leads the code.
#  1. The stage (from the branch name, see gates-lib) needs a first spec merged into the base branch
#     (origin/<base> if present, else local <base>): a human approved the direction.
#  2. Later spec changes ride in the same branch and MR as the code, but ahead of it: while the spec has
#     uncommitted edits, code is closed; a committed spec that differs from the base must say what
#     changed under "## Changes". So history always reads "docs(<stage>): spec — …" before the code it explains.
#  3. The plan follows the spec: code waits until /plan has broken the spec into tasks
#     (.claude/tmp/<stage>/subtasks.json), so verify has something to check.
# In spec flow branch (gates.json → specFlow, AC-89) 1 is: the spec committed on this branch, no merge; the
# human approves it at the driver's gate:spec-approve. 2 holds without the check against the base.
# openPaths (docs, *.md, .claude/) stay open. gates.json → specGate: strict (default) | stage | off.
# A repository with no commits yet is open too: there is nothing to merge a spec into before the scaffold.
# So is a live task run of the driver on this branch (gates-lib: driver_run_on_branch).
# gates.json → codeBy: "driver" (the default) closes code to everything but a live driver run on this branch,
# any mode; "anyone" is the emergency exit.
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

[ -f "$GATES_FILE" ] || exit 0 # harness without gates.json (older version): gate not configured

path=$(printf '%s' "$HOOK_INPUT" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')
[ -z "$path" ] && exit 0
rel=$(rel_path "$path")
case "$rel" in /*) exit 0 ;; esac # outside the project
gate_list '.openPaths' | glob_match_any "$rel" && exit 0

# codeBy: code changes only inside a driver call, so a chat runs the work through the driver (/drive)
# instead of doing it. Missing, null, "" and unknown values read as "driver"; "anyone" is the emergency exit
# a human sets by hand. Checked before specGate, so "off" does not open it (drive1 AC-14).
code_by=$(gate_get '.codeBy')
if [ "$code_by" != anyone ]; then
  if repo_is_empty; then
    # stdout JSON: a note on stderr with exit 0 is not shown to anyone.
    jq -n --arg m "spec-gate: codeBy \"${code_by:-driver}\" starts after the first commit; this edit is not held by it." '{systemMessage: $m}'
  elif ! driver_run_on_branch; then
    case "$code_by" in
      "") why='gates.json → codeBy is not set, so it is "driver"' ;;
      driver) why='gates.json → codeBy is "driver"' ;;
      *) why="gates.json → codeBy is \"$code_by\", which is unknown, so it is read as \"driver\"" ;;
    esac
    printf '%s\n' "Blocked by spec-gate ($rel): only the driver edits code here — $why. Run the work through the driver: /drive in this chat, or agent-stack run story \"<goal>\" (agent-stack run task \"<fix>\" for a small fix). If the driver itself is broken, a human opens the emergency exit: set \"codeBy\": \"anyone\" in .claude/gates.json by hand." >&2
    exit 2
  fi
fi

mode=$(gate_get '.specGate')
mode=${mode:-strict}
[ "$mode" = "off" ] && exit 0

# Bootstrap: an empty repository has no base branch to read a spec from — the scaffold comes first.
repo_is_empty && exit 0

deny() {
  echo "Blocked by spec-gate ($rel): $1" >&2
  exit 2
}

# Spec flow (AC-83): how a human approves a spec. An unknown name opens nothing.
flow=$(spec_flow) || deny "gates.json → specFlow \"$flow\" is not a spec flow; use one of: $SPEC_FLOWS."

# A task run by the driver has no stage spec or plan: open only while that run is live on this branch.
driver_run_on_branch quick && exit 0

stage=$(active_stage)
if [ -z "$stage" ]; then
  [ "$mode" = "stage" ] && exit 0
  deny "not on a stage branch. Work on a branch named after the stage (A0-ingest, feat/A0-ingest) — the stage comes from the branch name (stagePattern in .claude/gates.json)."
fi

specs=$(gate_get '.specsDir')
spec="${specs:-docs/specs}/$stage/SPEC.md"
cd "$PROJECT_DIR"
git rev-parse --git-dir >/dev/null 2>&1 || deny "not a git repository — the spec gate reads the merged spec from git."
if [ "$flow" = "branch" ]; then
  # AC-89: spec, plan and code share this branch; the human approves the spec in the chat, not by a merge.
  git cat-file -e "HEAD:$spec" 2>/dev/null ||
    deny "$spec is not committed on this branch. In spec flow branch commit the spec first (docs(<stage>): spec — …), and get the human's approval; then the code."
  git diff --quiet HEAD -- "$spec" 2>/dev/null ||
    deny "$spec has uncommitted changes. Commit the spec change first (docs(<stage>): spec — …, with an entry under ## Changes), then the code."
else
  ref=$(base_ref)
  [ -n "$ref" ] || deny "base branch '$(gate_get '.baseBranch')' not found — set baseBranch in .claude/gates.json."

  git cat-file -e "$ref:$spec" 2>/dev/null ||
    deny "$spec is not merged into $ref. The stage's first spec goes through its own MR, merged by a human (git fetch if it was just merged)."
  git cat-file -e "HEAD:$spec" 2>/dev/null ||
    deny "this branch does not contain the merged $spec — merge or rebase on $ref first."
  git diff --quiet HEAD -- "$spec" 2>/dev/null ||
    deny "$spec has uncommitted changes. Commit the spec change first (docs(<stage>): spec — …, with an entry under ## Changes), then the code."
  if ! git diff --quiet "$ref" HEAD -- "$spec" 2>/dev/null; then
    [ "$(git show "$ref:$spec" | changes_section)" != "$(git show "HEAD:$spec" | changes_section)" ] ||
      deny "$spec differs from $ref, but its ## Changes section does not say what changed and why. Add the entry, commit it, then the code."
  fi
fi

# The plan itself is always writable — even with openPaths narrowed below .claude/ — or /plan could never
# open the gate. guard-file checks what a new plan contains.
plan=".claude/tmp/$stage/subtasks.json"
old_plan=".claude/tmp/$stage/tasks.json" # a stage planned until 0.6.9 (ADR 0015)
[ "$rel" = "$plan" ] || [ "$rel" = "$old_plan" ] || [ -f "$PROJECT_DIR/$plan" ] || [ -f "$PROJECT_DIR/$old_plan" ] ||
  deny "stage $stage has no task list yet ($plan). Run /plan $stage first — it breaks the merged spec into tasks with verify commands; the code comes after."

exit 0
