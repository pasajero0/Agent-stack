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

# The driver must be the bare command: joined with | && ; or a redirect, it runs inside the OS sandbox,
# where it cannot see its processes. Only a command that starts the driver is checked (a mention passes).
DRIVER='(agent-stack|(node[[:space:]]+)?[^[:space:];&|]*bin/cli\.mjs)[[:space:]]+run([[:space:]]|$)'
# Quotes are cut on one line (newline -> \001), then a newline counts as a join (;).
cmd_trim=$cmd
while [ "${cmd_trim%$'\n'}" != "$cmd_trim" ]; do cmd_trim=${cmd_trim%$'\n'}; done
cmd_unquoted=$(printf '%s' "$cmd_trim" | tr '\n' '\001' | sed -E "s/\"[^\"]*\"//g; s/'[^']*'//g" | tr '\001' ';')
# A subagent (agent_id in the hook input) or a role of the driver or the runner (AGENT_STACK_RUN) does not delete: it marks the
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
delete_command() {
  local text seg soh=$'\001'
  # One cut of the quotes, as cmd_unquoted, with the texts that are run opened first: `bash -c '…'`, `eval '…'`, `find -exec sh -c '…'`,
  # and `$(…)` or backticks inside double quotes. A newline is \001 until the end, so a text on a later line is read too.
  text=$(printf '%s' "$cmd_trim" | tr '\n' '\001' |
    sed -E \
      -e "s/(^|[;&|({\`${soh}])[[:space:]]*(sudo[[:space:]]+(-[^[:space:]]+[[:space:]]+)*)?(((ba|z)?sh[[:space:]]+-[a-zA-Z]*c)|eval)[[:space:]]+['\"]/\1 ; /g" \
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

# Read-only forms start no run (--status, --stats, --watch): they may be piped. --resume starts one.
DRIVER_READONLY='[[:space:]]--(status|stats|watch)([[:space:]=]|$|[;&|<>])'
driver_readonly() {
  printf '%s' "$1" | grep -Eq "${DRIVER_READONLY}" &&
    ! printf '%s' "$1" | grep -Eq '[[:space:]]--resume([[:space:]=]|$|[;&|<>])'
}
if printf '%s' "$cmd_unquoted" | grep -Eq "${CMD_START}${DRIVER}" &&
  ! driver_readonly "$cmd_unquoted" &&
  { printf '%s' "$cmd_unquoted" | grep -Eq "${DRIVER}.*[|;&<>]" ||
    printf '%s' "$cmd_unquoted" | grep -Eq "[|;&][[:space:]]*${DRIVER}"; }; then
  echo "Blocked: the driver is joined with |, &&, ;, a redirect or & — such a command runs inside the OS sandbox, where the driver cannot see its processes. Run the driver as the bare command: agent-stack run <stage> ..." >&2
  exit 2
fi

# `agent-stack init`, `generate`, `update` and `sync` write the switchboard and the generated files, and `accept` writes the
# mark of a human on a run (`.agents/accepted/`): only a human runs them, in their own terminal. Same forms as the driver (the bare name, `node bin/cli.mjs`, `dlx`, `exec`, after
# `cd … &&`, `;` or a pipe), also a package runner (npx, bunx, or a package manager with the name), `node_modules/.bin/agent-stack`,
# a flag before `dlx`, a command that ends at `>`, `<` or a backtick, and a line continued with a backslash. A text in
# quotes that only names the command is cut first, so it passes; a heredoc body that names the command stays refused,
# as for the driver rule above. A quoted word with no space and no shell sign (`"agent-stack"`, `"$PWD/bin/cli.mjs"`) loses its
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
MUTATE_END='[[:space:]]+((init|generate|update|sync|accept)([[:space:]);<>`]|$)|resume[[:space:]]([^;&|<>]*[[:space:]])?--(allow-test|accept-norm)([[:space:]=]|$))'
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
# A backslash at the end of a line joins it with the next one. Before the quote cut, a quoted path with spaces that ends in
# bin/cli.mjs keeps its spaces as \002 (two loops); then a quoted word with no space and no shell sign loses its quotes,
# and so does that path, because \002 is not a space.
cmd_joined=${cmd_trim//$'\\\n'/ }
cmd_mutate=$(printf '%s' "$cmd_joined" | tr '\n' '\001' |
  sed -E -e ':d' -e "s#\"([^\"' ;&|<>]*) ([^\"';&|<>]*bin/cli\.mjs)\"#\"\1${STX}\2\"#" -e 'td' \
    -e ':s' -e "s#'([^'\" ;&|<>]*) ([^'\";&|<>]*bin/cli\.mjs)'#'\1${STX}\2'#" -e 'ts' \
    -e "s/\"([^\"'[:space:];&|<>]*)\"/\1/g" -e "s/'([^'\"[:space:];&|<>]*)'/\1/g" \
    -e "s/\"[^\"]*\"//g" -e "s/'[^']*'//g" |
  tr '\001' ';')
while IFS= read -r seg; do
  hit=""
  if printf '%s' "$seg" | grep -Eq "${CMD_START}${MUTATE_ENVOPTS}${MUTATE_RUNNER}${MUTATE_NAME}${MUTATE_END}"; then
    hit=1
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
    echo "Blocked: only a human runs this, in their own terminal: it writes $what. Ask the human to run: $seg" >&2
    exit 2
  fi
done < <(printf '%s\n' "$cmd_mutate" | tr ';&|' '\n\n\n')

# An absolute cli.mjs path (also ~ or $VAR) does not match the sandbox exclusion, so that driver runs inside
# the sandbox too. Only a path inside the project is refused: there the relative form works. A checkout outside
# the project (agent-stack run on another repo) has no relative form, so it passes.
# Before the quote cut, a quoted path loses its quotes, and its spaces become \002 so it stays one word.
cmd_paths=$(printf '%s' "$cmd_trim" | tr '\n' '\001' |
  sed -E -e ':d' -e "s#\"([/~\$][^\" ]*) ([^\"]*bin/cli\.mjs)\"#\"\1${STX}\2\"#" -e 'td' \
    -e ':s' -e "s#'(/[^' ]*) ([^']*bin/cli\.mjs)'#'\1${STX}\2'#" -e 'ts' \
    -e "s#\"([/~\$][^\" ]*)\"/#\1/#g" \
    -e "s#\"([/~\$][^\"]*bin/cli\.mjs)\"#\1#g" -e "s#'(/[^']*bin/cli\.mjs)'#\1#g" \
    -e "s/\"[^\"]*\"//g" -e "s/'[^']*'//g" |
  tr '\001' ';')
DRIVER_ABSOLUTE='(([^[:space:];&|]*/)?node[[:space:]]+)?[/~$][^[:space:];&|]*bin/cli\.mjs[[:space:]]+run([[:space:]]|$)'
# in_project <path word> — true for an absolute path inside the project (expand_word opens ~, $HOME, $PWD, $(pwd) and
# $CLAUDE_PROJECT_DIR; another variable is unknown and does not count).
in_project() {
  expand_word "$1"
  case "$XP" in /*) ;; *) return 1 ;; esac
  case "$(rel_path "$XP")" in /*) return 1 ;; esac
}
if ! driver_readonly "$cmd_paths"; then
  while IFS= read -r path_word; do
    if [ -n "$path_word" ] && in_project "$path_word"; then
      echo "Blocked: an absolute cli.mjs path inside this project runs the driver inside the OS sandbox. Use the relative form: node bin/cli.mjs run ... (installed bin: agent-stack run ...)." >&2
      exit 2
    fi
  done < <(printf '%s\n' "$cmd_paths" | grep -oE "${CMD_START}${DRIVER_ABSOLUTE}" |
    grep -oE '[/~$][^[:space:];&|]*bin/cli\.mjs' || true)
fi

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
