#!/usr/bin/env bash
# PreToolUse(Bash) guard — enforces hard prohibitions. Blocklist: catches mistakes, not a determined bypass.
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

cmd=$(printf '%s' "$HOOK_INPUT" | jq -r '.tool_input.command // empty')
[ -z "$cmd" ] && exit 0

# git push — any form that still starts with git: global options (-C dir, --no-pager, -c k=v), env
# prefixes, `bash -c '…'`, `$(…)`. `git stash push` and commit messages that mention push stay allowed.
# One form passes to the permission rules (ask): `git push [--dry-run] origin release/NAME`, as the whole
# command, where NAME is not a tag. Everything else is blocked. `.claude/bin/verify` sets
# AGENT_STACK_NO_PUSH: it runs commands without the permission rules, so no push passes there.
GIT_OPTS='([[:space:]]+(-C|-c|--git-dir|--work-tree|--namespace)[[:space:]]+[^[:space:]]+|[[:space:]]+-[^[:space:]]+)*'
RELEASE_PUSH='^git[[:blank:]]+push[[:blank:]]+(--dry-run[[:blank:]]+)?origin[[:blank:]]+(release/[A-Za-z0-9][A-Za-z0-9._-]*)$'
# [[ =~ ]] anchors ^ and $ on the whole command, not on each line as grep does.
release_push() {
  [ -z "${AGENT_STACK_NO_PUSH:-}" ] && [[ $cmd =~ $RELEASE_PUSH ]] &&
    ! git -C "$PROJECT_DIR" show-ref --verify --quiet "refs/tags/${BASH_REMATCH[2]}"
}
if printf '%s' "$cmd" | grep -Eq "${CMD_START}git${GIT_OPTS}[[:space:]]+push([[:space:];&|)\`\"']|\$)" &&
  ! release_push; then
  echo "Blocked: 'git push' is manual-only — a human pushes by hand. Only 'git push [--dry-run] origin release/NAME', as the whole command, reaches the permission rules." >&2
  exit 2
fi

# cmd_trim: the command without its last newlines.
cmd_trim=$cmd
while [ "${cmd_trim%$'\n'}" != "$cmd_trim" ]; do cmd_trim=${cmd_trim%$'\n'}; done
# A subagent (agent_id in the hook input) or a role of the runner (AGENT_STACK_RUN) does not delete: it marks the
# file "@deprecated delete: <reason>", and a human deletes all marked files at the end, in one step. Refused: rm, rmdir, unlink,
# git rm, git clean (not -n / --dry-run), find -delete, find -exec rm, where a command starts. A text in quotes that only names
# the command passes; the text of `bash -c '…'` is read. The chat is not touched. Each refusal adds one line to
# .claude/tmp/delete-later.txt (the list for the one question at the end); a line that cannot be written changes nothing.
DEL_WORD='([^[:space:];&|]*/)?(rm|rmdir|unlink)([[:space:]]|$)'
DEL_GIT="git${GIT_OPTS}[[:space:]]+(rm|clean)([[:space:]]|\$)"
DEL_FIND='find[[:space:]]([^;&|]*[[:space:]])?(-delete([[:space:]]|$)|-exec(dir)?[[:space:]]+([^[:space:];&|]*/)?(rm|rmdir|unlink)([[:space:]]|$))'
DEL_XARGS='xargs([[:space:]]+(-[IPnLsdEaJSR][[:space:]]+[^[:space:]]+|-[^[:space:]]+))*[[:space:]]+(([^[:space:];&|]*/)?(rm|rmdir|unlink)|git[[:space:]]+(rm|clean))([[:space:]]|$)'
# Words that stand before a command and run it: elif, eval, timeout N, nice, and sudo / env with their flags.
DEL_WRAP='((elif|eval|timeout[[:space:]]+[0-9.]+[smhd]?|nice([[:space:]]+-n[[:space:]]+[0-9]+)?|(sudo|env)([[:space:]]+-[^[:space:]]+([[:space:]]+[A-Za-z_][A-Za-z0-9_]*)?)*)[[:space:]]+)*'
DEL_DRY='[[:space:]](-[a-zA-Z]*n[a-zA-Z]*|--dry-run)([[:space:]=]|$)'
# Not covered (a blocklist): a `$(…)` or backticks inside single quotes, and a backtick text inside double quotes of a `bash -c` text.
SOH=$'\001'
# The first sed line of the quote cut: it opens the text of `bash -c '…'`, `sh -c`, `zsh -c` and `eval '…'`.
OPEN_SED="s/(^|[;&|({\`${SOH}])[[:space:]]*(sudo[[:space:]]+(-[^[:space:]]+[[:space:]]+)*)?(((ba|z)?sh[[:space:]]+-[a-zA-Z]*c)|eval)[[:space:]]+['\"]/\1 ; /g"
delete_command() {
  local text seg
  # One cut of the quotes, with the texts that are run opened first: `bash -c '…'`, `eval '…'`, `find -exec sh -c '…'`,
  # and `$(…)` or backticks inside double quotes. A newline is \001 until the end, so a text on a later line is read too.
  text=$(printf '%s' "$cmd_trim" | tr '\n' '\001' |
    sed -E \
      -e "$OPEN_SED" \
      -e "s/-exec(dir)?[[:space:]]+(ba|z)?sh[[:space:]]+-c[[:space:]]+['\"]/ ; /g" \
      -e 's/"[^"]*\$\(([^)]*)\)[^"]*"/ ; \1 ; /g' \
      -e 's/"[^"]*`([^`]*)`[^"]*"/ ; \1 ; /g' \
      -e "s/[\"'](rm|rmdir|unlink)[\"']/\1/g" \
      -e 's/\\(rm|rmdir|unlink)([[:space:]]|$)/\1\2/g' \
      -e 's/"[^"]*"//g' -e "s/'[^']*'//g" | tr '\001' ';')
  while IFS= read -r seg; do
    # A part with none of the four words starts no grep: a long heredoc must not start thousands of processes.
    case "$seg" in *rm* | *unlink* | *clean* | *-delete*) ;; *) continue ;; esac
    if grep -Eq "${CMD_START}${DEL_WRAP}(${DEL_WORD}|${DEL_FIND}|${DEL_XARGS})" <<<"$seg"; then return 0; fi
    if grep -Eq "${CMD_START}${DEL_WRAP}${DEL_GIT}" <<<"$seg"; then
      if grep -Eq "${CMD_START}${DEL_WRAP}git${GIT_OPTS}[[:space:]]+clean([[:space:]]|\$)" <<<"$seg" &&
        grep -Eq "$DEL_DRY" <<<"$seg"; then continue; fi
      return 0
    fi
  done < <(printf '%s\n' "$text" | tr ';&|(`' '\n\n\n\n\n')
  return 1
}
remember_delete() { # remember_delete <who> — one line for a command, none twice
  local dirp="$PROJECT_DIR/.claude/tmp" file="$PROJECT_DIR/.claude/tmp/delete-later.txt" one t w c
  # Only a real folder (or none yet) and a regular file (or none yet): a link would let a command text into another file,
  # and a pipe would hang this hook. Then the refusal happens without the list.
  [ -L "$dirp" ] && return 0
  [ -e "$dirp" ] && [ ! -d "$dirp" ] && return 0
  [ -L "$file" ] && return 0
  [ -e "$file" ] && [ ! -f "$file" ] && return 0
  one=${cmd//$'\n'/ }
  one=${one//$'\t'/ }
  one=${one:0:300}
  if [ -f "$file" ]; then
    while IFS=$'\t' read -r t w c; do
      [ "$c" = "$one" ] && return 0
    done <"$file"
  fi
  mkdir -p "$PROJECT_DIR/.claude/tmp"
  printf '%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$one" >>"$file"
}
case "$cmd" in
  *rm* | *unlink* | *clean* | *-delete*)
    del_who=""
    if [ -n "${AGENT_STACK_RUN:-}" ]; then
      del_who=role
    elif [ -n "$(printf '%s' "$HOOK_INPUT" | jq -r '.agent_id // empty')" ]; then
      del_who=$(printf '%s' "$HOOK_INPUT" | jq -r '.agent_type // empty')
      del_who=${del_who:-subagent}
    fi
    if [ -n "$del_who" ] && delete_command; then
      remember_delete "$del_who" 2>/dev/null || true
      echo 'Blocked: an agent does not delete; the deletion comes at the end, in one step by a human. A file in the project, a temporary one too: put "@deprecated delete: <reason>" on its first line (the second after "#!"); if it cannot hold a comment, name it in your report. A file outside the project: leave it. Then go on with the work.' >&2
      exit 2
    fi ;;
esac

# `agent-stack init`, `generate`, `update` and `sync` write the switchboard and the generated files, and `accept` writes the
# mark of a human on a run (`.agents/accepted/`): only a human runs them, in their own terminal. Forms: the bare name, `node bin/cli.mjs`, `dlx`, `exec`, after
# `cd … &&`, `;` or a pipe, also a package runner (npx, bunx, or a package manager with the name), `node_modules/.bin/agent-stack`,
# a flag before `dlx`, a command that ends at `>`, `<` or a backtick, and a line continued with a backslash. A text in
# quotes that only names the command is cut first, so it passes; a heredoc body that names the command stays
# refused. A quoted word with no space and no shell sign (`"agent-stack"`, `"$PWD/bin/cli.mjs"`) loses its
# quotes first; a quoted path with spaces that ends in `bin/cli.mjs` stays one word (its spaces become \002 until the message).
# `--dry-run` and `--help` only read, so they pass. A `bin/cli.mjs` word is ours when the package.json two levels above it is
# named agent-stack (also from another project, in a folder of any name), when the path itself holds `agent-stack/bin/cli.mjs`,
# or, when no package.json is found or the path has an unknown variable, when this project is agent-stack. Another project's own
# CLI (its package.json has another name) passes. A relative path is read from the project folder; in an agent-stack project
# it is refused for any bin/cli.mjs, also another package's. The text check looks at the whole part of the command (between
# ; & |), not only at the path word. Only the first bin/cli.mjs word of a part is judged.
# Options of a package manager that take a word (`-C .`, `--filter x`, `-p pkg`) come from PM_VALUE_FLAGS: the one list that the
# install check below reads too. A known gap: `$(which agent-stack)` and `xargs` hide the name, so no pattern here sees it.
PM_VALUE_FLAGS='|-C|--dir|--filter|-F|--prefix|--cwd|--workspace|-w|-p|--package|'
PM_VALUE_RE=${PM_VALUE_FLAGS#|}; PM_VALUE_RE=${PM_VALUE_RE%|}
MUTATE_FLAGS="((${PM_VALUE_RE})[[:space:]]+[^[:space:]]+[[:space:]]+|-[^[:space:]]+[[:space:]]+)*"
MUTATE_RUNNER="(((p?npm|yarn|bun)[[:space:]]+${MUTATE_FLAGS}((dlx|exec|x)[[:space:]]+${MUTATE_FLAGS})?|(bunx|p?npx)[[:space:]]+${MUTATE_FLAGS}))?"
MUTATE_NAME='([^[:space:];&|]*/)?(@[^[:space:];&|/]+/)?agent-stack(@[^[:space:];&|]*)?'
MUTATE_CLI='(([^[:space:];&|]*/)?node[[:space:]]+)?([^[:space:];&|]*/)?bin/cli\.mjs'
# `resume` is for anyone, but with `--allow-test` or `--accept-norm` it carries a decision of a human (an old test that may
# change, a code norm that is accepted): that form is refused like `accept`. A text in quotes is cut first, so a comment that
# only names the option passes.
MUTATE_END='[[:space:]]+((init|generate|update|sync|accept)([[:space:]);<>`]|$)|resume[[:space:]]([^;&|<>]*[[:space:]])?--(allow-test|accept-norm|more-usd|popup)([[:space:]=]|$))'
MUTATE_READONLY='[[:space:]](--dry-run|--help|-h)([[:space:]=]|$)'
# Options and assignments of `env` (`env -u CLAUDECODE agent-stack accept`, `env -i …`, `env --unset=X …`, `env -i A=1 …`) are
# skipped here, for these commands only: they must not hide a decision of a human. `-u NAME` is the one option with a word.
MUTATE_ENVOPTS='((-u|--unset)[[:space:]]+[A-Za-z_][A-Za-z0-9_]*[[:space:]]+|-[^[:space:]]+[[:space:]]+|[A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*'
STX=$'\002'
# expand_word <path word> — sets XP: ~, $HOME, $PWD, $(pwd) and $CLAUDE_PROJECT_DIR opened; STX back to a space. Another
# variable stays as it is (unknown).
expand_word() {
  XP=${1//$STX/ }
  case "$XP" in
    '~/'* | '$HOME/'* | '${HOME}/'*) XP="${HOME:-}/${XP#*/}" ;;
    '$PWD/'* | '${PWD}/'* | '$(pwd)/'* | '$CLAUDE_PROJECT_DIR/'* | '${CLAUDE_PROJECT_DIR}/'*) XP="$PROJECT_DIR/${XP#*/}" ;;
  esac
}
# Is this package.json named agent-stack, with or without a scope?
pkg_is_ours() {
  [ -f "$1" ] && [ -n "$(jq -r '.name // empty | select(test("^(@[^/]+/)?agent-stack$"))' "$1" 2>/dev/null)" ]
}
agent_stack_project() { pkg_is_ours "$PROJECT_DIR/package.json"; }
# cli_ours <segment> <matched text> — is the bin/cli.mjs word of this command the CLI of agent-stack?
cli_ours() {
  local seg=$1 m=$2 pre w pkgdir rel_form=""
  printf '%s' "$seg" | grep -Eq 'agent-stack/bin/cli\.mjs' && return 0
  pre=${m%bin/cli.mjs*}
  w=${pre##*[[:space:]]}bin/cli.mjs
  while case "$w" in '('* | '`'* | '"'* | "'"* | '{'*) true ;; *) false ;; esac; do w=${w:1}; done
  expand_word "$w"
  case "$XP" in
    /*) ;;
    *'$'* | *'`'* | '~'*) agent_stack_project; return ;;
    *) rel_form=1; XP="$PROJECT_DIR/$XP" ;;
  esac
  pkgdir=${XP%/*}
  pkgdir=${pkgdir%/*}
  if [ -f "$pkgdir/package.json" ]; then
    pkg_is_ours "$pkgdir/package.json" && return 0
    [ -n "$rel_form" ] && agent_stack_project
    return
  fi
  agent_stack_project
}
# The popup form (approve1): in the operator chat, `agent-stack accept <run-id> --popup` and `agent-stack resume <run-id> [options]
# --popup` are not refused but asked: Claude Code shows its permission popup, and a yes runs the command. The form is the whole
# command, read once here, word by word. A subagent (agent_id) or a role (a run variable) is refused first, with the old line and
# no word --popup. popup_try always ends the hook: exit 2 with a refusal, or `ask` and exit 0. It writes no file.
VERB_RE='[[:space:]](init|generate|update|sync|accept|resume)([[:space:])<>;`]|$)'
RUN_ID_RE='^r-[0-9]{8}-[0-9]{6}$'
PW_PLAIN='[^][:blank:]'"'"'"`$;&|<>(){}*?~#\\[]'
PW_DQ='"[^"$`\\]*"'
POPUP_WORD='^('"${PW_PLAIN}"'+|'"'"'[^'"'"']*'"'"'|'"${PW_DQ}"')(.*)$'
# Only the space and the tab part two words, as in the shell: a locale may count U+2003 as blank, the shell does not.
PW_GAP=$'^[ \t]+(.*)$'
P_LOADED=""
P_AGENT=""
P_MODE=""
P_CWD=""
popup_input() { # agent_id, permission_mode and cwd of the hook input, one jq call
  [ -n "$P_LOADED" ] && return 0
  local out
  out=$(printf '%s' "$HOOK_INPUT" | jq -r '[((.agent_id // "") | tostring), ((.permission_mode // "") | tostring), ((.cwd // "") | tostring)] | join("\u001f")' 2>/dev/null) || out=""
  IFS=$'\037' read -r P_AGENT P_MODE P_CWD <<<"$out" || true
  P_LOADED=1
}
popup_short() { # a word for a message: at most 40 characters
  if [ "${#1}" -gt 40 ]; then PS="${1:0:39}…"; else PS=$1; fi
}
popup_cut() { # a text of the human: at most 120 characters, the last one … (AC-15)
  if [ "${#1}" -gt 120 ]; then PC="${1:0:119}…"; else PC=$1; fi
}
popup_unq() { # the value of an option without its quotes
  UQ=$1
  case "$UQ" in
    \'*\') if [ "${#UQ}" -ge 2 ]; then UQ=${UQ:1:${#UQ}-2}; fi ;;
    \"*\") if [ "${#UQ}" -ge 2 ]; then UQ=${UQ:1:${#UQ}-2}; fi ;;
  esac
}
# The command for a terminal: without --popup and without each --rule-file.
popup_terminal_cmd() {
  local t
  t=$(printf '%s' "$cmd_trim" | sed -E \
    -e "s/[[:space:]]+--rule-file(=|[[:space:]]+)('[^']*'|\"[^\"]*\"|[^[:space:]]*)//g" \
    -e 's/[[:space:]]+--popup([[:space:]]|$)/\1/g')
  printf '%s' "${t//--popup/}"
}
popup_refuse() {
  echo "Blocked: a popup form is the whole command, with --popup as its last word: $1" >&2
  exit 2
}
popup_sign() { # refuse when the rest starts with a sign that a popup form never holds
  case "$1" in
    '&&'*) popup_refuse "it holds &&" ;;
    '||'*) popup_refuse "it holds ||" ;;
    ';'*) popup_refuse "it holds ;" ;;
    '|'*) popup_refuse "it holds |" ;;
    '&'*) popup_refuse "it holds &" ;;
    '$('*) popup_refuse 'it holds $(' ;;
    '`'*) popup_refuse "it holds a backtick" ;;
    '>'*|'<'*) popup_refuse "it holds a redirect" ;;
    '$'*) popup_refuse 'it holds $' ;;
  esac
}
popup_tokens() { # the words of the whole command into PW (a word keeps its quotes)
  local rest=$cmd_trim c
  case "$rest" in *$'\n'*) popup_refuse "it holds a newline" ;; esac
  PWN=0
  while :; do
    if [[ $rest =~ $PW_GAP ]]; then rest=${BASH_REMATCH[1]}; fi
    if [ -z "$rest" ]; then break; fi
    popup_sign "$rest"
    if [[ $rest =~ $POPUP_WORD ]]; then
      PW[$PWN]=${BASH_REMATCH[1]}
      PWN=$((PWN + 1))
      rest=${BASH_REMATCH[2]}
      c=${rest:0:1}
      case "$c" in '' | ' ' | $'\t' | ';' | '&' | '|' | '<' | '>' | '$' | '`') ;; *) popup_refuse "it holds a text that is not plain: ${rest:0:30}" ;; esac
    else
      popup_refuse "it holds a text that is not plain: ${rest:0:30}"
    fi
  done
}
popup_list() { # popup_list <a|r> <shown> <total> — sets PL: the shown paths, then "and N more"
  local k=$1 s=$2 t=$3 i=0 x more
  PL=""
  while [ "$i" -lt "$s" ]; do
    if [ "$k" = a ]; then x=${P_ALLOW[$i]}; else x=${P_RULE[$i]}; fi
    if [ "$i" -eq 0 ]; then PL=$x; else PL="$PL, $x"; fi
    i=$((i + 1))
  done
  more=$((t - s))
  if [ "$more" -gt 0 ]; then
    if [ "$s" -gt 0 ]; then PL="$PL and $more more"; else PL="$more more"; fi
  fi
}
popup_resume_reason() { # sets PR from the decisions and the shown counts
  PR="Resume run $P_ID."
  if [ "$nA" -gt 0 ]; then popup_list a "$sa" "$nA"; PR="$PR The run may change this old test: $PL."; fi
  if [ -n "$have_norm" ]; then PR="$PR The norms that .claude/bin/health finds broken now are accepted on this branch, with the reason: $P_NORM."; fi
  if [ -n "$have_usd" ]; then PR="$PR Yes adds \$$P_USD to the money limit."; fi
  if [ "$nR" -gt 0 ]; then popup_list r "$sr" "$nR"; PR="$PR The run goes on with this changed rule file: $PL."; fi
}
popup_ask() { # popup_ask <reason> — the popup
  jq -n --arg r "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r}}'
  exit 0
}
popup_mode_full() { # the checks of the permission mode (AC-8) for a form that asks
  case "$P_MODE" in
    default | acceptEdits | auto) ;;
    *)
      echo "Blocked: the popup asks only in the permission modes default, acceptEdits and auto; this chat is in ${P_MODE:-no mode}. Ask the human to run, in their own terminal: $(popup_terminal_cmd)" >&2
      exit 2 ;;
  esac
  if [ "$(gate_get '.mode')" = "autonomous" ]; then
    echo "Blocked: autonomous mode opens no popup. Record it under NEEDS HUMAN DECISION and move on." >&2
    exit 2
  fi
}
popup_op_has() { # is the word in run.operatorAnswers? (OPS holds the valid words, one per line)
  case $'\n'"$OPS"$'\n' in *$'\n'"$1"$'\n'*) return 0 ;; esac
  return 1
}
# Answers A2 and A3 of onloop1: sets CW to the words of the list that cover this form, in the order accept, allow-test,
# accept-norm, joined with ", "; CW is empty when the list does not cover it. accept: the word accept (the journal may still
# say no guarantees, see popup_try). resume: the word of each of --allow-test and --accept-norm that is given; never with
# --more-usd or --rule-file.
popup_cover_words() {
  CW=""
  OPS=$(gate_operator_answers)
  [ -n "$OPS" ] || return 0
  case "$verb" in
    accept)
      if popup_op_has accept; then CW=accept; fi ;;
    resume)
      if [ "$nR" -gt 0 ] || [ -n "$have_usd" ] || { [ "$nA" -eq 0 ] && [ -z "$have_norm" ]; }; then return 0; fi
      if [ "$nA" -gt 0 ]; then
        if popup_op_has allow-test; then CW=allow-test; else return 0; fi
      fi
      if [ -n "$have_norm" ]; then
        if popup_op_has accept-norm; then CW="${CW:+$CW, }accept-norm"; else CW=""; fi
      fi ;;
  esac
  return 0
}
# AC-14: a list holds for its own project only. The folder of the call and the project folder are compared as physical paths.
# No cwd in the hook input: the form counts as not covered, so the whole check of the mode runs and the popup asks.
popup_cover_cwd() {
  local here proj
  [ -n "$CW" ] || return 0
  if [ -z "$P_CWD" ]; then CW=""; popup_mode_full; return 0; fi
  here=$(canon_dir "$P_CWD") || here=""
  proj=$(canon_dir "$PROJECT_DIR") || proj=""
  if [ -z "$here" ] || [ "$here" != "$proj" ]; then
    echo "Blocked: the list of run.operatorAnswers holds only for $proj. Run the same command from that folder." >&2
    exit 2
  fi
}
popup_allow() { # popup_allow <reason> — the answer for a covered form: no popup (AC-1, AC-2)
  jq -n --arg r "$1 The operator answers: run.operatorAnswers in .claude/gates.json names $CW." \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "allow", permissionDecisionReason: $r}}'
  exit 0
}
popup_try() { # popup_try <part> — a part that names a command of the CLI and holds --popup
  local seg=$1 verb="" what i w v opt val j popup_end="" id out kind wf guar nq jfile
  P_ALLOW=() P_RULE=()
  nA=0 nR=0 have_norm="" have_usd="" P_NORM="" P_USD=""
  if [[ $seg =~ $VERB_RE ]]; then verb=${BASH_REMATCH[1]}; fi
  what="the switchboard and the generated files"
  case "$verb" in
    resume) what="a decision of a human on a stopped run (an old test that may change, or a code norm that is accepted)" ;;
    accept) what="the acceptance mark of a human" ;;
  esac
  # 1. Who acts (AC-7).
  popup_input
  if [ -n "$P_AGENT" ] || [ -n "${AGENT_STACK_RUN:-}" ] || [ -n "${AGENT_STACK_OWNER:-}" ]; then
    echo "Blocked: only a human runs this, in their own terminal: it writes $what. Ask the human to run: $(popup_terminal_cmd)" >&2
    exit 2
  fi
  # 2. The whole command (AC-13).
  popup_tokens
  w=${PW[0]:-}
  if [ "$w" = agent-stack ]; then
    i=1
  else
    popup_short "$w"
    popup_refuse "it starts with $PS"
  fi
  v=${PW[$i]:-}
  case "$v" in
    accept | resume) verb=$v ;;
    init | generate | update | sync)
      echo "Blocked: --popup is only for accept and resume" >&2
      exit 2 ;;
    *)
      popup_short "$v"
      popup_refuse "the word ${PS:-nothing} is not a command of a popup form" ;;
  esac
  id=${PW[$((i + 1))]:-}
  j=$((i + 2))
  if [ "$id" = --popup ]; then id=""; j=$((i + 1)); fi
  while [ "$j" -lt "$PWN" ]; do
    w=${PW[$j]}
    j=$((j + 1))
    if [ -n "$popup_end" ]; then popup_refuse "a word comes after --popup"; fi
    if [ "$w" = --popup ]; then popup_end=1; continue; fi
    opt="" val=""
    if [ "$verb" = resume ]; then
      case "$w" in
        --comment | --allow-test | --accept-norm | --more-usd | --rule-file)
          opt=$w
          if [ "$j" -lt "$PWN" ] && [ "${PW[$j]}" != --popup ]; then
            val=${PW[$j]}
            j=$((j + 1))
          else
            popup_refuse "the option $w has no value"
          fi ;;
        --comment=* | --allow-test=* | --accept-norm=* | --more-usd=* | --rule-file=*)
          opt=${w%%=*}
          val=${w#*=} ;;
      esac
    fi
    if [ -z "$opt" ]; then
      popup_short "$w"
      popup_refuse "the word $PS is not an option of $verb --popup"
    fi
    popup_unq "$val"
    case "$opt" in
      --allow-test) popup_cut "$UQ"; P_ALLOW[$nA]=$PC; nA=$((nA + 1)) ;;
      --rule-file) popup_cut "$UQ"; P_RULE[$nR]=$PC; nR=$((nR + 1)) ;;
      --accept-norm) popup_cut "$UQ"; P_NORM=$PC; have_norm=1 ;;
      --more-usd) P_USD=$UQ; have_usd=1 ;;
    esac
  done
  if [ -z "$popup_end" ]; then popup_refuse "the form does not end with --popup"; fi
  # 3. The mode (AC-8). A form that the list covers (AC-1, AC-2) opens no popup: only the mode plan is refused here.
  popup_cover_words
  if [ -z "$CW" ] || [ "$P_MODE" = plan ]; then popup_mode_full; fi
  # 4. A resume with no decision (AC-9).
  if [ "$verb" = resume ] && [ "$nA" -eq 0 ] && [ "$nR" -eq 0 ] && [ -z "$have_norm" ] && [ -z "$have_usd" ]; then
    echo "Blocked: this resume carries no decision of a human: run it without --popup" >&2
    exit 2
  fi
  # 5. The run id, and for accept the journal (AC-13).
  if ! [[ $id =~ $RUN_ID_RE ]]; then
    popup_short "$id"
    echo "Blocked: the run id $PS is not of the form r-<yyyymmdd>-<hhmmss>" >&2
    exit 2
  fi
  P_ID=$id
  if [ "$verb" = accept ]; then
    jfile="$PROJECT_DIR/.claude/tmp/workflow-runs/$id/journal.jsonl"
    if ! { [ -f "$jfile" ] && [ -r "$jfile" ]; }; then
      echo "Blocked: run $id has no journal that can be read: $jfile" >&2
      exit 2
    fi
    # The journal once, as src/runner/accept.ts reads it: a broken line is passed over.
    out=$(jq -R -s -r '
      split("\n") | map(fromjson? | select(type == "object")) as $l
      | ([$l[] | select(.type == "answer")] | last) as $a
      | [ (($a.kind // "") | tostring | gsub("[[:cntrl:]]"; " ")),
          (($a.workflow // "") | tostring | gsub("[[:cntrl:]]"; " ")),
          (if $a.guaranteed == false then "0" else "1" end),
          ([($a.warnings // [])[]? | strings | select(startswith("question for a human: "))] | unique | length | tostring)
        ] | join("\u001f")' "$jfile" 2>/dev/null) || out=""
    IFS=$'\037' read -r kind wf guar nq <<<"$out" || true
    if [ "$kind" != done ]; then
      echo "Blocked: run $id is not done (its last answer is ${kind:-missing}); only a done run can be accepted" >&2
      exit 2
    fi
    # A run with no guarantees is never covered: the whole check of the mode runs, then the popup asks.
    if [ "$guar" != 1 ] && [ -n "$CW" ]; then CW=""; popup_mode_full; fi
    popup_cover_cwd
    popup_cut "$wf"
    PR="Accept run $id of the workflow $PC."
    if [ "$guar" != 1 ]; then PR="$PR NO GUARANTEES."; fi
    if [ -n "$CW" ]; then popup_allow "$PR Open questions: ${nq:-0}."; fi
    PR="$PR Open questions: ${nq:-0}. Yes writes the acceptance mark: a workflow gated after this run may start."
    popup_ask "$PR"
  fi
  popup_cover_cwd
  # The reason of a resume (AC-2, AC-15): at most 10 paths of a kind; over 600 characters, the last rule files go first.
  sa=$nA sr=$nR
  if [ "$sa" -gt 10 ]; then sa=10; fi
  if [ "$sr" -gt 10 ]; then sr=10; fi
  popup_resume_reason
  while [ "${#PR}" -gt 600 ]; do
    if [ "$sr" -gt 0 ]; then sr=$((sr - 1)); elif [ "$sa" -gt 0 ]; then sa=$((sa - 1)); else break; fi
    popup_resume_reason
  done
  if [ -n "$CW" ]; then popup_allow "$PR"; fi
  popup_ask "$PR"
}
# A backslash at the end of a line joins it with the next one.
cmd_joined=${cmd_trim//$'\\\n'/ }
# The quote cut, one function for popup_closed and for the mutate loop. It reads the command on one line (\001 for a newline).
# First, a quoted path with spaces that ends in bin/cli.mjs keeps its spaces as \002 (two loops); then a quoted word with no
# space and no shell sign loses its quotes, and so does that path, because \002 is not a space. Then, with `drop`, every other
# quoted text is dropped (the text outside quotes); with `keep`, only the quote marks and the backslashes go (the text as the
# shell reads it, so `--pop"up"`, `--pop'up'` and `--pop\up` are the word --popup).
quote_cut() { # quote_cut <drop|keep>
  local last='s/["'"'"'\\]//g'
  if [ "$1" = drop ]; then last='s/"[^"]*"//g;s/'"'"'[^'"'"']*'"'"'//g;s/["'"'"']//g'; fi
  sed -E -e ':d' -e "s#\"([^\"' ;&|<>]*) ([^\"';&|<>]*bin/cli\.mjs)\"#\"\1${STX}\2\"#" -e 'td' \
    -e ':s' -e "s#'([^'\" ;&|<>]*) ([^'\";&|<>]*bin/cli\.mjs)'#'\1${STX}\2'#" -e 'ts' \
    -e "s/\"([^\"'[:space:];&|<>]*)\"/\1/g" -e "s/'([^'\"[:space:];&|<>]*)'/\1/g" \
    -e "$last"
}
# AC-16, the one closed rule (defect 250). popup_closed reads the command with its quote marks, its backslashes and its line
# joins taken out. If that text holds --popup and our CLI (the name of the program, with or without a path, a scope or a
# version; each bin/cli.mjs, if it is ours; in an agent-stack project, the word accept or resume), popup_try reads the WHOLE
# command: it asks for the exact popup form and refuses everything else. Only a command that names the form passes, and
# popup_names_only decides it with one cut. The cut reads the command from left to right, as the shell reads it: a text in
# single quotes, or a text in double quotes with no backslash, no $ and no backtick (PW_DQ), is one quoted word, and STX
# stands for it. One sed with one alternation of the two kinds makes the cut: two cuts one after the other read a quote
# mark inside the other kind, or in a shell comment, as a quote. Then, on what is left of the command:
# (b) it holds no quote mark, backslash, $, backtick, #, parenthesis, brace or <<; if it holds one, the hook cannot tell
#     what the shell runs, and popup_try decides;
# (a) it does not hold both --popup and our CLI;
# (c) each simple command starts with a word of POPUP_RUNS_RE; a simple command that starts with STX is not on the list.
# sort, git grep and rg are not on the list: --compress-program, -O (--open-files-in-pager) and --pre run a program that the
# command names.
POPUP_RUNS_RE='^[[:space:]]*(cd|echo|printf|cat|head|tail|wc|uniq|cut|ls|grep|git[[:space:]]+(add|commit|diff|log|show|status|tag)|agent-stack[[:space:]]+(start|story))([[:space:]]|$)'
popup_ours() { # popup_ours <text> — does the text hold our CLI?
  local t=$1 m
  # A name is found by its edges: a letter, a digit, _, . or - before it, or one of those and / after it, makes another word.
  if printf '%s' "$t" | grep -Eiq '(^|[^[:alnum:]_.-])agent-stack([^[:alnum:]_./-]|$)'; then return 0; fi
  case "$t" in
    *bin/cli.mjs*)
      while IFS= read -r m; do
        if [ -n "$m" ] && cli_ours "$t" "$m"; then return 0; fi
      done < <(printf '%s' "$t" | grep -oE "$MUTATE_CLI" || true) ;;
  esac
  agent_stack_project && printf '%s' "$t" | grep -Eq '(^|[^[:alnum:]_.-])(accept|resume)([^[:alnum:]_.-]|$)'
}
popup_names_only() { # (b), (a) and (c) of AC-16, on the whole command
  local left t seg
  left=$(printf '%s' "$cmd_joined" | tr '\n' '\001' | sed -E "s/('[^']*'|${PW_DQ})/${STX}/g" | tr '\001' ';')
  if printf '%s' "$left" | grep -Eq '["'"'"'\\$`#(){}]|<<'; then return 1; fi
  case "$left" in *--popup*) if popup_ours "$left"; then return 1; fi ;; esac
  t=$(printf '%s' "$left" | sed -E -e 's/[0-9]*[<>]+&[0-9-]*//g' -e 's/&>/>/g')
  t=${t//[;&|]/$'\n'}
  while IFS= read -r seg; do
    if [[ $seg =~ ^[[:space:]]*$ ]]; then continue; fi
    if ! [[ $seg =~ $POPUP_RUNS_RE ]]; then return 1; fi
  done <<<"$t"
  return 0
}
popup_closed() {
  local keep
  keep=$(printf '%s' "$cmd_joined" | tr '\n' '\001' | quote_cut keep | tr '\001' ';')
  case "$keep" in *--popup*) ;; *) return 0 ;; esac
  popup_ours "$keep" || return 0
  if popup_names_only; then return 0; fi
  popup_try "$cmd_trim"
}
# A backslash and a newline: the shell takes the pair out also inside a word (`acc\<newline>ept` is accept), and in a comment it
# ends the comment. cmd_joined has a space there, so the words are read apart. Only the letters, digits and hyphens of the
# command are looked at, in lower case; a command with no such pair starts no process.
popup_joined() {
  local letters
  case "$cmd_trim" in *$'\\\n'*) ;; *) return 0 ;; esac
  letters=$(printf '%s' "$cmd_trim" | LC_ALL=C tr -cd 'A-Za-z0-9-' | LC_ALL=C tr 'A-Z' 'a-z')
  case "$letters" in *--popup*) ;; *) return 0 ;; esac
  if [[ $letters == *agent-stack* ]] || { agent_stack_project && [[ $letters == *accept* || $letters == *resume* ]]; }; then
    if popup_names_only; then return 0; fi
    popup_try "$cmd_trim"
  fi
}
popup_joined
# The popup word is looked for with the quote marks and backslashes taken out: `--pop"up"` is the word --popup too.
cmd_plain=${cmd_joined//\"/}
cmd_plain=${cmd_plain//\'/}
cmd_plain=${cmd_plain//\\/}
if [[ $cmd_plain == *--popup* ]]; then popup_closed; fi

cmd_mutate=$(printf '%s' "$cmd_joined" | tr '\n' '\001' | quote_cut drop | tr '\001' ';')
while IFS= read -r seg; do
  hit="" by_name=""
  if printf '%s' "$seg" | grep -Eq "${CMD_START}${MUTATE_ENVOPTS}${MUTATE_RUNNER}${MUTATE_NAME}${MUTATE_END}"; then
    hit=1 by_name=1
  else
    case "$seg" in
      *bin/cli.mjs*)
        m=$(printf '%s' "$seg" | grep -oE "${CMD_START}${MUTATE_ENVOPTS}${MUTATE_RUNNER}${MUTATE_CLI}${MUTATE_END}" || true)
        if [ -n "$m" ] && cli_ours "$seg" "${m%%$'\n'*}"; then hit=1; fi ;;
    esac
  fi
  verb=""
  [ -n "$hit" ] && verb=$(printf '%s' "$seg" | grep -oE "$MUTATE_END" | head -1)
  # `--help` and `--dry-run` only read, so they pass; but a `resume` with `--allow-test` or `--accept-norm` is judged by its options.
  readonly_form=""
  case "$verb" in *resume*) ;; *) printf '%s' "$seg" | grep -Eq "$MUTATE_READONLY" && readonly_form=1 ;; esac
  if [ -n "$hit" ] && [ -z "$readonly_form" ]; then
    seg=${seg#"${seg%%[![:space:](]*}"}
    # A path with spaces was one word with \002 in it: show it in quotes, with its spaces back.
    case "$seg" in *"$STX"*) seg=$(printf '%s' "$seg" | sed -E "s/[^[:space:]]*${STX}[^[:space:]]*/\"&\"/g" | tr "$STX" ' ') ;; esac
    # One message per kind: `accept` writes a mark, the others write the switchboard and the generated files.
    what="the switchboard and the generated files"
    case "$verb" in
      *resume*) what="a decision of a human on a stopped run (an old test that may change, or a code norm that is accepted)" ;;
      *accept*) what="the acceptance mark of a human" ;;
    esac
    # In the operator chat (no agent_id, no run variable) `accept` and `resume` have a popup form: the line says so (AC-10); the hint is only for a hit of the name `agent-stack`.
    hint=""
    case "$verb" in
      *accept* | *resume*)
        popup_input
        if [ -n "$by_name" ] && [ -z "$P_AGENT" ] && [ -z "${AGENT_STACK_RUN:-}" ] && [ -z "${AGENT_STACK_OWNER:-}" ]; then
          hint=" or, in the operator chat, add --popup to the same command"
        fi ;;
    esac
    echo "Blocked: only a human runs this, in their own terminal: it writes $what. Ask the human to run: $seg$hint" >&2
    exit 2
  fi
done < <(printf '%s\n' "$cmd_mutate" | tr ';&|' '\n\n\n')

# Merging a PR/MR is the human's approval (a merged spec opens the spec-gate) — never the agent's.
if printf '%s' "$cmd" | grep -Eq "${CMD_START}((gh|glab)[[:space:]]+(pr|mr)[[:space:]]+merge|gh[[:space:]]+api[[:space:]].*/merge)"; then
  echo "Blocked: merging is the human's approval step — ask the human to review and merge." >&2
  exit 2
fi

# Foreign package managers (from gates.json).
forbidden=$(gate_list '.forbiddenPackageManagers' | paste -sd '|' -)
if [ -n "$forbidden" ] && printf '%s' "$cmd" | grep -Eq "${CMD_START}(${forbidden})([[:space:]]|\$)"; then
  echo "Blocked: this repo uses $(gate_get '.packageManager') only." >&2
  exit 2
fi

# Running code fetched from outside — a one-shot runner or a download piped into a shell — is an install
# that leaves no trace in the manifest. Fixed here, not in gates.json → installPatterns: `update` never
# touches gates.json, so a list there would not reach existing repos.
RUNNERS='(pnpx|uvx|pnpm[[:space:]]+dlx|yarn[[:space:]]+dlx|uv[[:space:]]+tool[[:space:]]+run|pipx[[:space:]]+run)([[:space:]]|$)'
REMOTE_RUN='(go[[:space:]]+run[[:space:]]+[^[:space:]]+@|deno[[:space:]]+run[[:space:]]+([^[:space:]]+[[:space:]]+)*https?://)'
# A shell, or python/node reading the program from stdin — `| python3 -m json.tool` reads data, not code.
PIPE_TO_SHELL='(curl|wget)[[:space:]][^|]*\|[[:space:]]*(sudo[[:space:]]+)?(((ba|z|da)?sh)([[:space:]]|$)|(python3?|node)([[:space:]]+-)?[[:space:]]*($|[;&|)]))'
# npx / bunx / npm exec also run a binary the project already installed — that is fine; a package that is
# not in node_modules/.bin (or carries a version or a scope) is a download.
JS_RUNNER='(npx|bunx|npm[[:space:]]+(exec|x)|bun[[:space:]]+x)([[:space:]]+-[^[:space:]]+)*[[:space:]]+[^[:space:];&|)]+'
remote_js=""
while IFS= read -r inv; do
  [ -z "$inv" ] && continue
  bin=${inv##*[[:space:]]}
  bin=${bin%%[\"\'\`]*}
  case "$bin" in
    ''|*@*|*/*) remote_js=1 ;;
    *) [ -x "$PROJECT_DIR/node_modules/.bin/$bin" ] || remote_js=1 ;;
  esac
done < <(printf '%s\n' "$cmd" | grep -oE "${CMD_START}${JS_RUNNER}" || true)
if [ -n "$remote_js" ] || printf '%s' "$cmd" | grep -Eq "${CMD_START}(${RUNNERS}|${REMOTE_RUN})" ||
  printf '%s' "$cmd" | grep -Eq "$PIPE_TO_SHELL"; then
  decide_ask "This command downloads code and runs it. A tool the project already has runs from node_modules/.bin or a package script without asking; otherwise confirm."
fi

# Reading a secret file through the shell — the Read hook's twin: cat .env, grep KEY .env, source .env.
# Only a part of the command (split on ; & | and newlines) that starts with a read verb is scanned, so
# `echo .env >> .gitignore && cat x` and a commit message that mentions .env pass; redirect targets are
# skipped. Extension-only names (*.key, *.pem) count only for an existing file: `grep "event.key" src`.
while IFS= read -r seg; do
  read -r -a words <<<"$seg" || true
  n=${#words[@]}
  i=0
  while [ "$i" -lt "$n" ]; do
    w=${words[$i]}
    w=${w#"${w%%[!\$\(\{\`\!]*}"}
    case "$w" in
      ''|env|command|exec|nohup|time|sudo|then|do|else|*=*) i=$((i + 1)) ;;
      *) break ;;
    esac
  done
  [ "$i" -lt "$n" ] || continue
  case "$w" in
    cat|less|more|head|tail|bat|nl|strings|xxd|od|base64|grep|egrep|rg|awk|sed|cut|sort|source|.) ;;
    *) continue ;;
  esac
  skip=""
  i=$((i + 1))
  while [ "$i" -lt "$n" ]; do
    w=${words[$i]}
    i=$((i + 1))
    case "$w" in
      '>'|'>>'|'2>'|'2>>'|'&>') skip=1; continue ;;
      '>'*|'2>'*) continue ;;
    esac
    [ -n "$skip" ] && { skip=""; continue; }
    # One character at a time: a bracket class inside ${//} is unreliable in bash 3.2.
    w=${w//\"/}; w=${w//\'/}; w=${w//\`/}; w=${w//</}; w=${w//\(/}; w=${w//\)/}
    [ -z "$w" ] && continue
    if is_secret_path "$w" word; then
      decide_ask "This command reads $w — it may hold secrets, and what the agent reads can leak. Use the .example copy, or confirm."
    fi
  done
done < <(printf '%s\n' "$cmd" | tr ';&|' '\n\n\n')

# JS package managers, read word by word (V17): a bare install (`install`, `i -w`, a bare `yarn`) adds whatever
# package.json names, also a package the agent just wrote there, and so does `update`/`up`. From the lockfile
# only nothing new comes in: --frozen-lockfile, --immutable (yarn only), `ci` (FROZEN_OK). Global flags
# (`-C dir`, `--filter x`), redirects (`2>&1`, `> log`) and `corepack` are skipped, so they hide nothing. The
# same in every repo and fixed here, not in installPatterns, so `update` brings it to existing repos.
JS_PMS='|pnpm|npm|yarn|bun|'
FROZEN_OK='|pnpm:lock|bun:lock|yarn:lock|yarn:immutable|'
BARE_MSG="A bare install may add packages that are not in the lockfile, such as one just written to package.json. Install from the lockfile: add --frozen-lockfile (yarn: --immutable; npm: use ci); a new package needs the human's yes."
ADD_MSG="This command installs or updates packages from outside the repo. Confirm first."
js_word() { # strip quotes, brackets and command-substitution marks around a word
  local w=$1
  w=${w#"${w%%[!\$\(\{\`\!]*}"}
  w=${w//\"/}; w=${w//\'/}; w=${w//\`/}; w=${w//\(/}; w=${w//\)/}
  printf '%s' "$w"
}
while IFS= read -r seg; do
  read -r -a words <<<"$seg" || true
  n=${#words[@]}
  i=0
  pm=""
  while [ "$i" -lt "$n" ]; do
    w=$(js_word "${words[$i]}")
    i=$((i + 1))
    case "$w" in
      ''|env|command|exec|nohup|time|sudo|then|do|else|corepack|*=*) continue ;;
      bash|sh|zsh) [ "$i" -lt "$n" ] && [ "${words[$i]}" = "-c" ] && i=$((i + 1)); continue ;;
    esac
    case "$JS_PMS" in *"|$w|"*) pm=$w ;; esac
    break
  done
  [ -n "$pm" ] || continue
  sub="" pkgs=0 frozen="" info=""
  while [ "$i" -lt "$n" ]; do
    w=$(js_word "${words[$i]}")
    i=$((i + 1))
    case "$w" in
      '') ;;
      '>'|'>>'|'<'|'2>'|'2>>'|'&>'|'&>>') i=$((i + 1)) ;;
      [0-9]'>'*|'>'*|'<'*|'&>'*) ;;
      --frozen-lockfile|--frozen-lockfile=true) frozen=lock ;;
      --immutable) frozen=immutable ;;
      -v|--version|-h|--help) info=1 ;;
      -*)
        # The value of a global flag (the list is PM_VALUE_FLAGS, above), unless it is the subcommand itself (`-w install`).
        # `-p` and `--package` name a package for a runner before the subcommand; after it they are no global flag.
        case "$PM_VALUE_FLAGS" in
          *"|$w|"*)
            if [ "$i" -lt "$n" ] && { [ -z "$sub" ] || { [ "$w" != -p ] && [ "$w" != --package ]; }; }; then
              case "$(js_word "${words[$i]}")" in install|i|add|up|update|upgrade|ci) ;; *) i=$((i + 1)) ;; esac
            fi ;;
        esac ;;
      *) if [ -z "$sub" ]; then sub=$w; else pkgs=$((pkgs + 1)); fi ;;
    esac
  done
  case "$sub" in
    add) if [ "$pkgs" -gt 0 ]; then decide_ask "$ADD_MSG"; fi ;;
    up|update|upgrade) decide_ask "$ADD_MSG" ;;
    install|i|'')
      # A bare word is only an install for yarn, and not `yarn -v` / `yarn --help`.
      if [ -z "$sub" ] && { [ "$pm" != yarn ] || [ -n "$info" ]; }; then continue; fi
      if [ "$pkgs" -gt 0 ]; then decide_ask "$ADD_MSG"; fi
      case "$FROZEN_OK" in
        *"|$pm:$frozen|"*) ;;
        *) decide_ask "$BARE_MSG" ;;
      esac ;;
  esac
# `(` and backticks split too, so `echo $(… install)` is its own command.
done < <(printf '%s\n' "$cmd" | tr ';&|(`' '\n\n\n\n\n')

# Redirects are not package names: `install --frozen-lockfile 2>&1 | tail` must not read `2` as one.
cmd_plain=$(printf '%s' "$cmd" | sed -E 's/[0-9]*(>>?|<|&>>?)(&[0-9-]+|[[:space:]]*[^[:space:];&|<>()]+)?//g')

# Installing anything from outside: ask in interactive mode, never in autonomous mode.
while IFS= read -r pat; do
  [ -z "$pat" ] && continue
  if printf '%s' "$cmd_plain" | grep -Eq "${CMD_START}(${pat})"; then
    if [ "$(gate_get '.mode')" = "autonomous" ]; then
      echo "Blocked: autonomous mode never installs anything. Record it under NEEDS HUMAN DECISION and move on." >&2
      exit 2
    fi
    jq -n '{
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: "This command installs something from outside the repo. Confirm first."
      }
    }'
    exit 0
  fi
done < <(gate_list '.installPatterns')

exit 0
