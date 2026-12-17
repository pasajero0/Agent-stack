#!/usr/bin/env bash
# Shared helpers for the gate hooks — sourced, never registered as a hook itself.
# Everything stack-specific comes from .claude/gates.json; with no config the gates stay open.
# bash 3.2 compatible (stock macOS): no associative arrays, no mapfile.

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$(pwd)}"
GATES_FILE="$PROJECT_DIR/.claude/gates.json"

# gate_get '.mode' → scalar value, empty when unset or no config.
gate_get() {
  [ -f "$GATES_FILE" ] || return 0
  # Not `// empty`: jq treats false as missing there, which would read "cheatGuard": false as unset.
  jq -r "($1) | if . == null then empty elif type == \"boolean\" then tostring else . end" \
    "$GATES_FILE" 2>/dev/null || true
}

# gate_list '.openPaths' → one item per line.
gate_list() {
  [ -f "$GATES_FILE" ] || return 0
  jq -r "($1 // [])[]" "$GATES_FILE" 2>/dev/null || true
}

# How a hook behaves when it fails itself (K9). Two kinds of hook:
#   - a guard (arch-guard, cheat-guard, guard-bash, guard-file, spec-gate) blocks: exit 2 and one line on stderr
#     with the cause and the fix. A crashed hook (exit 1, 5, …) is a non-blocking error: the tool call would pass.
#   - a helper (post-edit-lint, session-start-context, stop-flag-reflect) never blocks: exit 0 and one line (note).
# A guard calls fail_closed, require_jq, require_gates, require_input; a helper calls fail_open and checks the rest
# itself.

# fail_closed — a guard calls this first. Every exit other than 0 or 2 (a crash) becomes a block with one line.
fail_closed() {
  trap '_rc=$?; if [ "$_rc" -ne 0 ] && [ "$_rc" -ne 2 ]; then
    echo "Blocked: ${0##*/} stopped with exit $_rc (an error inside the hook), so it cannot check this call. A human runs the hook by hand to see the error and fixes it." >&2
    exit 2
  fi' EXIT
}

# fail_open — a helper calls this first. Every exit other than 0 (a crash, or exit 2) becomes exit 0 with one line.
fail_open() {
  trap '_rc=$?; if [ "$_rc" -ne 0 ]; then
    note "${0##*/} stopped with exit $_rc (an error inside the hook), so it did not do its job. A human runs the hook by hand to see the error."
    exit 0
  fi' EXIT
}

# note <text> — a helper's one line for the human. With NOTE_PLAIN=1 (SessionStart: stdout becomes context) plain
# text; otherwise a JSON systemMessage, the only output of an exit-0 hook the human sees. The text has no " or \.
note() {
  if [ "${NOTE_PLAIN:-}" = 1 ]; then
    printf '%s\n' "⚠️ $1"
  else
    printf '{"systemMessage":"⚠️ %s"}\n' "$1"
  fi
}

# require_jq — PreToolUse guards call this first: without jq every check would silently pass
# (a crashed hook is a non-blocking error), so block and say why instead.
require_jq() {
  command -v jq >/dev/null 2>&1 && return 0
  echo "Blocked: jq is not on PATH, so the harness guards cannot run. Install jq (or ask the human)." >&2
  exit 2
}

# gates_ok — true when gates.json is missing (no config: the gates stay open) or is a readable JSON object.
gates_ok() {
  [ -e "$GATES_FILE" ] || [ -L "$GATES_FILE" ] || return 0
  jq -e 'type == "object"' "$GATES_FILE" >/dev/null 2>&1
}

GATES_BROKEN=".claude/gates.json is not readable JSON"
GATES_FIX="A human fixes the file by hand (check it with: jq . .claude/gates.json)."

# require_gates — a guard calls this after require_jq: a broken gates.json would read as "no config" and open
# every gate, so block and say why instead.
require_gates() {
  gates_ok && return 0
  echo "Blocked: $GATES_BROKEN, so the harness guards cannot run. $GATES_FIX" >&2
  exit 2
}

# read_input — the hook input (stdin) into HOOK_INPUT; true when it is a JSON object.
read_input() {
  HOOK_INPUT=$(cat)
  printf '%s' "$HOOK_INPUT" | jq -e 'type == "object"' >/dev/null 2>&1
}

INPUT_BROKEN="the hook input is empty or not a JSON object"

# require_input — a guard calls this after require_gates: with no tool call to read, it cannot check one.
require_input() {
  read_input && return 0
  echo "Blocked: $INPUT_BROKEN, so ${0##*/} cannot check this call. Retry the call; if it repeats, a human checks the hook in .claude/settings.json." >&2
  exit 2
}

# repo_is_empty — a git repository with no commits on any ref: nothing to merge a spec into before the
# scaffold. An unborn HEAD alone is not enough: `git checkout --orphan x` gives one in a repo with history.
repo_is_empty() {
  git -C "$PROJECT_DIR" rev-parse --git-dir >/dev/null 2>&1 || return 1
  git -C "$PROJECT_DIR" rev-parse --verify -q HEAD >/dev/null 2>&1 && return 1
  [ -z "$(git -C "$PROJECT_DIR" for-each-ref --count=1 refs/heads refs/remotes refs/tags 2>/dev/null)" ]
}

# canon_dir <dir> → physical path (symlinks resolved: /var → /private/var on macOS).
canon_dir() { (cd -P "$1" 2>/dev/null && pwd -P); }

# lex_norm <abs path> → the same path with empty, `.` and `..` segments folded by text. Used for the part
# of a path that does not exist yet, which `cd -P` cannot resolve: `.claude/new/../hooks/x` → `.claude/hooks/x`.
lex_norm() {
  local seg out="" parts
  IFS=/ read -r -a parts <<<"$1"
  for seg in ${parts[@]+"${parts[@]}"}; do
    case "$seg" in
      ''|.) ;;
      ..) out=${out%/*} ;;
      *) out="$out/$seg" ;;
    esac
  done
  printf '%s' "${out:-/}"
}

# resolve_abs <abs path> → physical path: the deepest existing ancestor through `cd -P`, the rest (which may
# not exist yet) folded by text.
resolve_abs() {
  local dir rest
  dir=$(dirname "$1")
  rest=$(basename "$1")
  while [ ! -d "$dir" ] && [ "$dir" != "/" ]; do
    rest="$(basename "$dir")/$rest"
    dir=$(dirname "$dir")
  done
  lex_norm "$(canon_dir "$dir")/$rest"
}

# rel_path <path> → path relative to the project root, both sides symlink-resolved, so a file_path
# under /private/var still matches a project dir under /var. Paths outside the project stay absolute.
# A last component that is a symlink is followed (max 40 hops; a relative target is read against the
# link's folder), so a Write to `notes/l.json -> ../.claude/tmp/runs/lock` is judged as the lock.
rel_path() {
  local p=$1 root full target hops=0
  case "$p" in /*) ;; *) p="$PROJECT_DIR/${p#./}" ;; esac
  full=$(resolve_abs "$p")
  while [ -L "$full" ] && [ "$hops" -lt 40 ]; do
    target=$(readlink "$full") || break
    case "$target" in /*) ;; *) target="$(dirname "$full")/$target" ;; esac
    full=$(resolve_abs "$target")
    hops=$((hops + 1))
  done
  root=$(canon_dir "$PROJECT_DIR")
  case "$full" in
    "$root"/*) printf '%s' "${full#"$root"/}" ;;
    *) printf '%s' "$full" ;;
  esac
}

# is_secret_path <path> [word] — true for files that usually hold credentials: env files (not their
# .example/.sample/.template/.dist copies), private keys, cloud credentials. Case-insensitive.
# With `word` (a word of a shell command, maybe not a path): an extension-only name (*.key, *.pem, …) counts
# only when the file exists, so `grep "event.key" src` is not a secret read.
is_secret_path() {
  local p=$1 base hit=1 nocase=0
  base=${p##*/}
  shopt -q nocasematch && nocase=1
  shopt -s nocasematch
  case "$base" in
    .env.example|.env.sample|.env.template|.env.dist|.env.*.example|.env.*.sample|.env.*.template) ;;
    .env|.env.*|id_rsa|id_dsa|id_ecdsa|id_ed25519) hit=0 ;;
    *.pem|*.key|*.p12|*.pfx)
      if [ "${2:-}" != word ] || [ -f "$p" ] || [ -f "$PROJECT_DIR/$p" ]; then hit=0; fi ;;
    *)
      case "$p" in .aws/credentials|*/.aws/credentials) hit=0 ;; esac ;;
  esac
  [ "$nocase" = 1 ] || shopt -u nocasematch
  [ "$hit" = 0 ] || { is_home_secret "$p" && hit=0; }
  return "$hit"
}

# is_home_secret <path> — true for credential files of the user's home: ~/.ssh/*, ~/.aws/*, ~/.npmrc,
# ~/.netrc, ~/.config/gh/*, ~/.docker/config.json. `~/`, `$HOME/` and the absolute home path all count;
# a public key (*.pub) and known_hosts do not. Only the home folder: a project .npmrc is not matched.
is_home_secret() {
  local p=$1 home rest nocase=0 hit=1 croot
  home=${HOME:-}
  [ -n "$home" ] || return 1
  # Case-insensitive (macOS folders are): .SSH and .NPMRC count. The prefix is cut by length, not by text.
  shopt -q nocasematch && nocase=1
  shopt -s nocasematch
  rest=
  case "$p" in
    "~/"*) rest=${p:2} ;;
    '$HOME/'*) rest=${p:6} ;;
    '${HOME}/'*) rest=${p:8} ;;
    /*)
      case "$p" in
        "$home"/*) rest=${p:$((${#home} + 1))} ;;
        *) croot=$(canon_dir "$home")
           if [ -n "$croot" ]; then
             case "$p" in "$croot"/*) rest=${p:$((${#croot} + 1))} ;; esac
           fi ;;
      esac ;;
  esac
  if [ -n "$rest" ]; then
    case "$rest" in
      .ssh/*.pub|.ssh/known_hosts) ;;
      .ssh/*|.aws/*|.npmrc|.netrc|.config/gh/*|.docker/config.json) hit=0 ;;
    esac
  fi
  [ "$nocase" = 1 ] || shopt -u nocasematch
  return "$hit"
}

# decide_ask <reason> — ask the human in interactive mode; in autonomous mode nobody is there to ask,
# so block with the same reason and say where the decision goes.
decide_ask() {
  if [ "$(gate_get '.mode')" = "autonomous" ]; then
    echo "Blocked: $1 Autonomous mode cannot ask — record it under NEEDS HUMAN DECISION and move on." >&2
    exit 2
  fi
  jq -n --arg r "$1" '{
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r }
  }'
  exit 0
}

# glob_match_any <path> — true if the path matches any case-glob read from stdin.
glob_match_any() {
  local path=$1 pat
  while IFS= read -r pat; do
    [ -z "$pat" ] && continue
    # shellcheck disable=SC2254 — the pattern is meant to glob.
    case "$path" in $pat) return 0 ;; esac
  done
  return 1
}

# A shell command starts at a line start, after ; & | ( { or an opening quote / backtick
# (catches `bash -c '…'` and `$(…)`), optionally behind shell keywords (then, do, else, !),
# wrapper words or env assignments.
CMD_START='(^|[;&|({`"'"'"'])[[:space:]]*((env|command|exec|nohup|time|sudo|then|do|else|!)[[:space:]]+)*([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*'

# SPEC_FLOWS — the spec flow names (AC-83). A copy of SPEC_FLOWS in src/run/spec-flow.ts, held equal to it
# by tests/hooks/spec-flow.test.ts; the first is the default.
SPEC_FLOWS="merge branch"

# spec_flow → gates.json → specFlow, or the default when unset. Exit 1 (printing the value) for a name not in
# SPEC_FLOWS.
spec_flow() {
  local v f
  v=$(gate_get '.specFlow')
  [ -n "$v" ] || { printf '%s' "${SPEC_FLOWS%% *}"; return 0; }
  for f in $SPEC_FLOWS; do
    [ "$v" = "$f" ] && { printf '%s' "$v"; return 0; }
  done
  printf '%s' "$v"
  return 1
}

# active_stage → stage id taken from the current git branch, so the agent cannot quietly point the
# gates at another stage: the last path segment of the branch must match gates.json → stagePattern
# (capture group 1; default: letters+digits at the start — A0-ingest, feat/A0-ingest, spec/A0 → A0).
# In spec flow branch (AC-89) the stage of the live story or plan run that AGENT_STACK_RUN names on this branch comes
# first: a work branch like v2-login would give v2.
# Empty on a branch without a stage (main), on a detached HEAD, or outside git.
active_stage() {
  local branch pattern s
  if [ "$(spec_flow)" = "branch" ] && driver_run_on_branch task; then
    s=$(jq -r '.stage // empty' "$PROJECT_DIR/.claude/tmp/runs/$AGENT_STACK_RUN/run.json" 2>/dev/null)
    case "$s" in
      "" | *[!A-Za-z0-9._-]* | .*) ;;
      *) printf '%s' "$s"; return 0 ;;
    esac
  fi
  branch=$(git -C "$PROJECT_DIR" symbolic-ref --quiet --short HEAD 2>/dev/null) || return 0
  pattern=$(gate_get '.stagePattern')
  [ -n "$pattern" ] || pattern='^([A-Za-z]+[0-9]+)([-_.]|$)'
  [[ "${branch##*/}" =~ $pattern ]] || return 0
  s=${BASH_REMATCH[1]}
  case "$s" in
    "" | *[!A-Za-z0-9._-]* | .*) return 0 ;;
  esac
  printf '%s' "$s"
}

# base_ref → the ref merged work is read from: origin/<baseBranch> if it exists, else the local branch.
# Empty when neither exists (or outside git).
base_ref() {
  local base
  base=$(gate_get '.baseBranch')
  base=${base:-main}
  if git -C "$PROJECT_DIR" rev-parse --verify -q "refs/remotes/origin/$base" >/dev/null 2>&1; then
    printf '%s' "origin/$base"
  elif git -C "$PROJECT_DIR" rev-parse --verify -q "refs/heads/$base" >/dev/null 2>&1; then
    printf '%s' "$base"
  fi
}

# changes_section → the body of the "## Changes" section of a spec read from stdin.
changes_section() { awk '/^## Changes/ { f = 1; next } /^## / { f = 0 } f'; }

# tasks_file → the active stage's plan: subtasks.json, or the old tasks.json when only that one is there (a stage
# planned until 0.6.9; ADR 0015). With neither, the subtasks.json path. Empty with no active stage.
tasks_file() {
  local s d
  s=$(active_stage)
  [ -n "$s" ] || return 1
  d="$PROJECT_DIR/.claude/tmp/$s"
  if [ ! -f "$d/subtasks.json" ] && [ -f "$d/tasks.json" ]; then
    printf '%s' "$d/tasks.json"
  else
    printf '%s' "$d/subtasks.json"
  fi
}

# runner_run_on_branch — true only while AGENT_STACK_RUN names a live run of the runner (agent-stack start) on this branch:
#   - the id is a well-formed run id, so it cannot point outside .claude/tmp/workflow-runs;
#   - .claude/tmp/runs/lock (the lock the runner shares with the driver) holds that id and a live pid;
#   - .claude/tmp/workflow-runs/<id>/run.json has that id, status running and the current branch.
# guard-file blocks Edit/Write to workflow-runs, so only the runner writes there.
runner_run_on_branch() {
  local id=${AGENT_STACK_RUN:-} tmp pid branch id_re='^r-[0-9]{8}-[0-9]{6}$' pid_re='^[1-9][0-9]*$'
  [[ "$id" =~ $id_re ]] || return 1
  tmp="$PROJECT_DIR/.claude/tmp"
  [ -f "$tmp/runs/lock" ] && [ -f "$tmp/workflow-runs/$id/run.json" ] || return 1
  pid=$(jq -r --arg id "$id" 'if .id == $id and (.pid | type) == "number" then .pid else empty end' \
    "$tmp/runs/lock" 2>/dev/null) || return 1
  [[ "$pid" =~ $pid_re ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  branch=$(git -C "$PROJECT_DIR" symbolic-ref --quiet --short HEAD 2>/dev/null) || return 1
  [ -n "$branch" ] || return 1
  jq -e --arg id "$id" --arg b "$branch" '.id == $id and .status == "running" and .branch == $b' \
    "$tmp/workflow-runs/$id/run.json" >/dev/null 2>&1
}

# driver_run_on_branch [mode] — true only while AGENT_STACK_RUN names a live driver run on this branch:
#   - the id is a well-formed run id (r-<yyyymmdd>-<hhmmss>), so it cannot point outside the runs folder;
#   - .claude/tmp/runs/lock holds that id and a positive pid that is alive (kill -0; 0 and -1 would
#     address a process group, so they never count);
#   - the run file says status running, branch = the current branch and, when given, a matching mode.
#     Two mode schemes exist. A run file with no "names" key uses the old words: its mode must equal <mode>
#     (quick, task). A run file with "names": "jira" uses the Jira words, one level up: the hook word quick
#     matches a run of mode task, and task matches a run of mode story or plan (the planner of a story, ADR 0016);
#     any other word matches nothing.
#     Any other "names" value (null too) fails every mode check. With no <mode>, any mode matches.
#   A live run of the runner (runner_run_on_branch) also counts, with no mode or any mode but task; it never matches task.
# The variable alone opens nothing. guard-file blocks Edit/Write to the runs folder and to workflow-runs; forging it with Bash
# is the known blocklist gap.
driver_run_on_branch() {
  local id=${AGENT_STACK_RUN:-} want=${1:-} runs pid branch id_re='^r-[0-9]{8}-[0-9]{6}$' pid_re='^[1-9][0-9]*$'
  case "$want" in task) ;; *) runner_run_on_branch && return 0 ;; esac
  [[ "$id" =~ $id_re ]] || return 1
  runs="$PROJECT_DIR/.claude/tmp/runs"
  [ -f "$runs/lock" ] && [ -f "$runs/$id/run.json" ] || return 1
  pid=$(jq -r --arg id "$id" 'if .id == $id and (.pid | type) == "number" then .pid else empty end' \
    "$runs/lock" 2>/dev/null) || return 1
  [[ "$pid" =~ $pid_re ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  branch=$(git -C "$PROJECT_DIR" symbolic-ref --quiet --short HEAD 2>/dev/null) || return 1
  [ -n "$branch" ] || return 1
  jq -e --arg b "$branch" --arg m "$want" \
    '.status == "running" and .branch == $b and ($m == "" or
      (if has("names") then
        (.names == "jira" and (($m == "quick" and .mode == "task") or ($m == "task" and (.mode == "story" or .mode == "plan"))))
      else .mode == $m end))' "$runs/$id/run.json" >/dev/null 2>&1
}
