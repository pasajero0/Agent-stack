---
stage: allow1
---

# The driver runs only check commands from the allow list

## Purpose

Goal (the task, verbatim): "The driver runs only the commands a human listed: a check command that is not on the
list is not run." Full task: `.claude/tmp/task-0.6-allowed-commands.txt`.

Why: since 30/11 the operator chat starts the driver outside the OS sandbox, also at night. The driver runs each
plan task's verify (written by the plan role, a model) and the config commands with the human's rights. Today a
verify passes guard-bash (`templates/claude/bin/verify:61-76`), a list of what is forbidden; everything else runs.

What exists today:
- `driverCheck` (`src/run/engine/context.ts:203`) runs every check command: base-check (`commands.test`), the
  checks step (`.claude/bin/verify <id>`, or `commands.test` in quick mode, plus lint), the start check
  (`verify --dry`), the final check, and `.claude/bin/trace --terms <stage>` in the spec step.
- The driver loads its run config at the start of a run and at `--resume` (`src/run/engine/index.ts:158`, `:268`).
- gate:plan-approve shows each verify (`src/run/engine/steps-plan.ts:140`); v04 AC-77 only adds a note for
  command substitution.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, a program, holds the rule; a role is only told the list |
| [0002](../../adr/0002-allow-list-for-checks.md) | 2026-11-30 | Allow list, prefix of whole words, one bash matcher, config commands not allowed on their own |

The human decided in the grill (2026-11-30), recorded in ADR-0002: an entry is a prefix of whole words; one matcher,
`.claude/bin/allowed`; config commands must match the list. Also:
- **Known limit, not closed here:** an allowed command still runs code a role wrote (test files, `package.json`
  scripts behind `pnpm test`, a vitest config, the git hooks the driver's commit runs).
- **This repo's list** is wider than its default (Contract). `grep` only reads files, so it is in every default.
  `awk` stays refused (it can run programs); command substitution is always refused.

### Minor decisions

- m1: the setting is `run.allowedCommands: string[]`; `[]` allows nothing, so a non-empty `commands.test` is refused
  at the start.
- m2 (overridden): when the setting is absent, the default comes from `commands` only, not from `packageManager`.
  Why: the package manager alone would be a bare `pnpm` entry (main answer 1). `update` does not add the setting.
- m3: allowed redirects: `>/dev/null`, `2>&1`, `<` from a path inside the repo, `>` to a path inside the repo.
  Refused: an absolute target (not `/dev/null`), `..`, a leading `~`. Added: a target under `.claude/` or `.git/`,
  and a target with a quote or a glob character, are refused too.
- m4: always refused: `$(...)`, backticks, an unquoted `$` or a `$` in double quotes, `<(...)`, `( )`, `{ }`,
  background `&`, a newline character outside quotes. A newline is refused, not read as `;`: a verify is one line.
- m5: `&&`, `||`, `;`, `|` inside quotes do not split; a quote without its pair refuses the whole command.
- m6: the fixed refusals live in the matcher (Contract), widened by the wrappers that run another command
  (`timeout`, `nice`, `pnpm exec` …). `awk` and `sed` are refused only when not listed.
- m7: a leading `./` is removed from the command word of both the entry and the part; a `VAR=x cmd` part matches
  only an entry with the same `VAR=x`.
- m8: the start check puts `'./f'` in place of `{file}`; each expanded lint command is checked again before it runs.
- m9: gate:limit gets the reason `refused-command`; a retry reads gates.json and tasks.json again and counts no
  attempt.
- m10: the plan card lists each refused verify with its task and offers only reject-with-comment and cancel; an
  approve is not taken.

Added by this spec (for the human to confirm):
- **A backslash outside single quotes is refused.** It can hide a quote or an operator from the splitter.
- **A glob or brace (`*` `?` `[` `{` `}`) or a tab outside quotes is refused.** The shell would expand them after
  the check: a file named `-c` turns `bash -?` into `bash -c`. None of the 34 verifies in the Contract uses them.
- **An entry of only a package manager or an interpreter (`pnpm`, `node`, `bash`) is bad.** `pnpm <name>` runs
  any program named `<name>`, as `pnpm exec` does.
- **`true` is in every default** and in this repo's list: the plan skill gives a docs-only task the verify `true`.
- **The driver's own commands are checked at the start**: `.claude/bin/verify T1` and `.claude/bin/trace --terms x`
  (task mode). So a list without them stops at the start, not at night.
- **`verify` exits 3** when a requested verify is refused, so the driver tells a refusal from a red check.
- **`generate` takes the default from the matcher** (`allowed --list`); when the script cannot run there, it writes
  no setting and warns. The driver then uses the same default.
- **`run --stats` counts `refused-command`** as a ninth limit reason; its JSON goes to `version: 3`.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): driver, run, verify, gate, limit gate, role, plan,
step, guards (guard-bash, guard-file), allow list, refused command, run stats.

- **Allow list** — as in the glossary (added in this change): `gates.json → run.allowedCommands`, or the default.
- **Refused command** — as in the glossary (added in this change): the gate:limit reason `refused-command`.
- **Check command** (local): a command the driver runs through `driverCheck`, or `verify` runs for a task.
- **Config commands** (local): `commands.test`, `commands.lint`, `commands.testFile` of gates.json.
- **Effective list** (local): the allow list that holds now: the setting, or the default when it is absent.
- **Entry** (local): one string of the allow list, such as `pnpm vitest run`.
- **Part** (local): one simple command of a check command, between `&&`, `||`, `;` or `|`.
- **Command word** (local): the first word of a part that is not `NAME=value`, with a leading `./` removed.
- **Driver's commands** (local): exactly `.claude/bin/verify T1` and `.claude/bin/trace --terms x`, checked at start.
- **Start check** (local): the check of config and driver's commands at the start of a run or `--resume` (AC-7).
- **Card source** (local): the data a gate card is built from; a change in it rebuilds the card (v04).
- **Fixed refusal** (local): a refusal that holds whatever the allow list says (Contract, "Refusals").
- **Refusal line** (local): what `allowed` prints for a refused command: `refused: <reason>: <text>`.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| a run starts | a config or driver command is refused | exit 1; no run folder, no lock | AC-7 |
| a run resumes | the same | exit 1; run file and lock unchanged | AC-7 |
| gate:plan-approve | `a` while a verify is refused | gate:plan-approve (card again) | AC-9 |
| a step that runs a check (spec, base-check, implement, checks, gate:accept) | the command is refused | gate:limit, `refused-command`, `returnTo` = that step | AC-10 |
| gate:limit (`refused-command`) | `r` | `returnTo`, attempts unchanged | AC-11 |

`base-check → limit` and `gate:accept → limit` are new rows of `src/run/engine/transitions.ts` (`spec → limit` exists).

## Contract

**`.claude/bin/allowed`** (new, bash 3.2, `templates/claude/bin/allowed`; reads `.claude/gates.json` with jq):

```text
.claude/bin/allowed <command>   exit 0 allowed · 1 refused (one refusal line on stdout) · 2 the list cannot be read
.claude/bin/allowed --list      the effective list, one entry per line · exit 0, or 2
```

On exit 2 it prints one line to stderr: `allowed: <why>` (gates.json missing or not JSON, `run.allowedCommands`
not an array of strings, entry `<n>` is bad, jq not found).

**Entry form.** Trimmed, not empty; words split by runs of spaces; none of `;` `&` `|` `<` `>` `(` `)` `{` `}` `$`
`"` `'` `\` `*` `?` `[`, a backtick, a tab, a newline. Bad: an entry that `allowed` would refuse as a part for a
fixed refusal (`eval`, `timeout 5`, `bash -c`); a `cd` entry that is not `cd <one relative path with no .. and no
leading ~ or ->`; an entry of one word that is a package manager or an interpreter (`pnpm` `npm` `yarn` `bun` `deno`
`sh` `bash` `zsh` `dash` `ksh` `node` `python` `python3` `perl` `ruby`): such an entry would allow nearly anything.

**Effective list.** `run.allowedCommands` when present; else the default, in this order, without repeats:
1. each part of `commands.test`, then `commands.lint` (`{file}` replaced by `'./f'`), then `commands.testFile`
   (`{file}` the same), as its words up to the first
   word with a quote, redirects left out; a word list that is not a valid entry is left out (AC-7 then names it);
2. `test`, `true`, `grep`, `.claude/bin/verify`, `.claude/bin/trace`, `.claude/bin/health`.
`generate` writes `allowed --list` into `run.allowedCommands`; `update` never adds it.

**Matching.** Step 1 runs over the whole command first, its reasons in the order listed; then step 2, and so on.
`<text>` is trimmed, as written, each control character as `?`, cut to 500 characters with `…`.
1. Whole command (`<text>` = the command): `too long` (over 4000 characters); `a newline` (a newline character
   outside quotes); `a quote without its pair`; `a backslash outside single quotes`; `command substitution` (`$(`
   or a backtick outside single quotes); `a $ outside single quotes`; `a tab outside quotes`; `a glob or brace
   outside quotes` (any `*` `?` `[` `{` `}` outside quotes, after `{file}` is replaced: a file a role creates, such as
   `-c`, could turn `bash -?` into `bash -c`).
2. Operators (`<text>` = the command): outside quotes, one run of the characters `&` `|` `;` `<` `>` `(` `)` with no
   space between them, plus a digit just before it, is one operator, wherever it stands (`a>b`, `x&rm`). Allowed
   runs: `&&`, `||`, `;`, `|` (they split parts) and the redirects `[n]>`, `[n]>>`, `[n]<`, `&>`, `&>>`,
   `[n]>&<digit>` (the digit after `&` ends the run). Any other run gives `a refused operator (<run>)`: `|&`, `>|`,
   `<<`, `<(`, `(`, `&` alone (`pnpm test &`, `pnpm test&rm x`), `;;`. A splitting operator (`&&` `||` `;` `|`) at
   the start or end of the command, or two splitting operators with only spaces between, gives `an empty part`.
   Redirects go on to step 3.
3. Redirects (`<text>` = the part): the target is the rest of its word, or the next word. A redirect with no target
   gives `a redirect with no target`. `&<digit>` and `/dev/null` pass. A target with a quote, an absolute path, a
   `..` segment or a leading `~` gives
   `a redirect outside the repository`. After a leading `./` and repeated `/` are removed, a target that starts with
   `.claude/` or `.git/`, in any letter case, gives `a redirect into .claude/ or .git/`. In a part after a `cd` part,
   any `>` gives `a redirect outside the repository`. Redirects are then taken out; an empty part: `an empty part`.
4. Each part (`<text>` = the part): no fixed refusal (`a refused command (<name>)`), and its words start with the
   words of one entry (`not on the list`); a `cd` part has exactly its entry's words. Words are compared as written,
   quotes included; both command words lose a leading `./`.

**Refusals** (fixed; `<name>` as written here). Read on the command word's base name: `eval`, `exec`, `source`, `.`,
`xargs`, `env`, `command`, `builtin`, `sudo`, `timeout`, `nice`, `nohup`, `npx`, `bunx`, `find`, `pnpm exec`,
`pnpm dlx`, `pnpm x`, `npm exec`, `yarn dlx`, `deno eval`. For `pnpm`, `npm`, `yarn`, the subcommand is the first
word after the command word that does not start with `-` and is not the value of `--dir`, `-C` or `--filter`
(`pnpm --dir . exec x` is `pnpm exec`). Read on every word (quotes removed, base name), with a later word: `sh` `bash`
`zsh` `dash` `ksh` with a single-dash option holding `c`; `node` with `--eval`, `--print`, `--import`, `--require`,
`--loader` (also with `=`) or a single-dash option holding `e`, `p` or `r`; `python` `python3` with one holding `c`;
`perl` with `e` or `E`; `ruby` with `e`.

**`.claude/bin/verify`.** For each task, before guard-bash: `allowed <cmd>`. Refused: no run; it prints
`FAIL <id> — verify command refused by the allow list (<reason>: <text>): <cmd>`; the log gets
`--- <id> (refused): <cmd>`; `passes` becomes false, `fails` does not change (with `--dry` nothing is written).
Exit 3 when any requested verify is refused (before 1). When `allowed` exits 2 or cannot run, verify prints
`verify: the allow list cannot be read: <line>` and exits 2, running no task.

**The driver** calls `allowed` with spawnSync (no shell, 10 s limit):
- At the start of `run quick`, `run task` and `--resume`, right after `loadRunConfig`: the script must exist; then
  each non-empty config command, and in task mode `.claude/bin/verify T1` and `.claude/bin/trace --terms x`.
  Refused: `gates.json <what> is refused by the allow list (<reason>: <text>): <cmd>. Add an entry to
  run.allowedCommands in .claude/gates.json, or change the command. Allowed: <e1> · <e2> · …` (`<what>`:
  `commands.test`, `commands.lint`, `commands.testFile`, `the driver's command`). Missing script:
  `The harness has no .claude/bin/allowed: run <cmd> update, then commit .claude/.` Exit 1.
- In `driverCheck`, before each command runs; for `.claude/bin/verify [--dry] [ids]` also the verify of each task it
  will run, read from tasks.json on disk. The implement step checks the task's verify before every implement call,
  so a refused verify never reaches implement's `--allowedTools`. A refusal, or a verify check that exits 3, is never
  rerun; nothing after it in that step runs; the run goes to gate:limit with `limitReason: "refused-command"` and
  `returnTo` = the step (`checks:T1`, `implement:T1`, `base-check`, `gate:accept`, `spec`).
- The plan step passes `allowed --list` to the plan role's prompt.
- When `allowed` exits 2, fails to start, passes 10 s, or exits with another code (at the start, in a check, at the
  plan step or card): exit 1 with `The allow list check failed: <why>. Fix it, then run again.`; a running run
  keeps `next` and the hint is `<resume hint>`.

**Run file:** optional `refused: { what: string, cmd: string, why: string }` (`what`: `T3 verify`,
`commands.test`, `commands.lint`, `final verify`, `trace`; `why`: `<reason>: <text>`; `cmd` cleaned as `<text>`),
removed by retry and cancel. `<cmd>` in the start message and on the card is cleaned the same way. A bad
value is `run.json is malformed: refused`. A plan reject's gate record gains optional `refused: string[]`; a
retry's gate record has `reason: "refused-command"`.

**gate:limit card** (`refused-command`): `Stopped before <returnTo>.`, `Refused: <what>: <cmd>`, `Why: <why>`,
`Allowed (.claude/gates.json → run.allowedCommands | default): <e1> · <e2> · …`, `To go on: change the command
(tasks.json or commands.* in gates.json) or add an entry to run.allowedCommands, by hand; then retry.` Answers:
`r` (retry: gates.json and tasks.json are read again; no attempt is counted), `c`. A retry at `spec` runs the spec
step again, as a `decision` retry does today.

**gate:plan-approve card.** The card source adds the effective list. Under each refused task:
`refused: <reason>: <text>`; one fact `<n> verify command(s) are refused by the allow list; the plan cannot be
approved.` Answers: `r` (reject, a comment follows), `c`. An `a` on a card with refused verifies prints
`This plan has refused verify commands: answer r (reject, then a comment) or c (cancel).` and is not taken; under
`--answer` it is refused as an invalid answer is today. The plan role gets the comment and
`Refused by the allow list: <id>: <reason>: <text>; …`.

**`run --stats`:** `limit stops:` gains `refused-command <n>` before `unknown` (nine reasons, always all nine); JSON
`version: 3`, with the key in `stopsByReason`.

**This repo's list** (the human adds it to `.claude/gates.json`; a role cannot): `pnpm test`, `pnpm typecheck`,
`pnpm vitest run`, `pnpm test:procs`, `pnpm test:fast`, `pnpm test:slow`, `pnpm build`, `test`, `true`, `grep`,
`.claude/bin/verify`, `.claude/bin/trace`, `.claude/bin/health`. Under it:

| Plan | Verifies | Refused (the refusal line) |
| --- | --- | --- |
| `.claude/tmp/stop1/tasks.json` | 14 | T14: `refused: not on the list: awk 'END{exit NR>400}' src/run/leftovers.ts` |
| `.claude/tmp/grill1/tasks.json` | 10 | T10: `refused: command substitution: <its whole verify>` (`test $(wc -l < …) -le 400`) |
| `.claude/tmp/watch1/tasks.json` | 10 | none (`grep -q`, `grep -sq`, `pnpm build` are listed) |

Under this repo's default (no setting) `pnpm typecheck` would be refused in most verifies; that is why it gets a list.

## Constraints

- **Must not:** add a dependency, a step, a gate or a status; put matching rules or the default rule into TS. New
  files only: `templates/claude/bin/allowed`, `src/run/allow-list.ts` (the spawn wrapper), tests. Check: review.
- **Must not:** remove or weaken guard-bash, or change the version in `package.json`. Check: review.
- **Existing tests:** fixtures may gain `run.allowedCommands`; every fixture command that hits a fixed refusal, a
  `$` or a `.git/` redirect moves into a script file the fixture lists (known: `engine-resume.test.ts:162`,
  `engine-watch.test.ts:150,363,588,672`, `engine-check-rerun.test.ts:36`); the guard-bash tests
  (`tests/hooks/gates.test.ts:305-313`) list their command, so guard-bash still refuses it. No expected result
  changes, except: the stats JSON `version` (2 → 3), the `limit stops:` line, and the v04 AC-77 card test
  (`engine-cards.test.ts:53`, `test "$(cat …)"`), which now expects the refused card of AC-8. Check: review of
  the test diff.
- **Must keep:** bash 3.2 in `allowed` and `verify` (no `declare -A`, no `${x,,}`, no `mapfile`). Check: the
  `tests/hooks/` run with `/bin/bash` on macOS; review.
- **Must keep:** an old gates.json (no `run.allowedCommands`) and an old run file (no `refused`) work. Check: AC-4,
  AC-11.
- **When goals conflict:** refuse a harmless command > run a harmful one; then a clear message > fewer stops.
  Check: review.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN each part of a command starts with the words of an entry and has only allowed redirects, THE
  SYSTEM SHALL exit 0 from `allowed` (ADR-0002). Cases: `pnpm vitest run tests/x.test.ts -t "AC-(3|12):"` with
  entry `pnpm vitest run`; `test -f a && grep -q 'x$' b`, `true` and `grep -c x < tests/a.ts > out.txt` with the
  entries of the default's item 2; `./.claude/bin/verify T1` with entry `.claude/bin/verify`; `CI=1 pnpm test` with
  entry `CI=1 pnpm test`; `pnpm test >/dev/null 2>&1` and `pnpm test -- -t x` with entry `pnpm test`.
- **AC-4:** WHEN `run.allowedCommands` is absent, THE SYSTEM SHALL use the Contract's default in `allowed --list`
  and in the driver; `generate` SHALL write `allowed --list` into a new gates.json. Tests: a quick run on an old
  gates.json without the setting reaches gate:accept; with `commands.test` `pnpm test:fast && pnpm test:slow` and
  lint `cd web && pnpm eslint {file}` the default is `pnpm test:fast`, `pnpm test:slow`, `cd web`, `pnpm eslint`,
  then item 2; `generate` with jq missing writes no setting and prints a warning.
- **AC-6:** WHEN `.claude/bin/verify` (also `--dry`) runs a task, THE SYSTEM SHALL call `allowed` before guard-bash
  and act as the Contract says for a refusal (exit 3) and for exit 2; an allowed command SHALL still be refused by
  guard-bash where it is today (test: `git push` on the list).
- **AC-7:** WHEN a run starts or resumes, THE SYSTEM SHALL check the config commands (lint with `'./f'`) and the
  driver's commands before any step; a refused one, or a missing `.claude/bin/allowed`, SHALL exit 1 with the
  Contract's message, as the state table says. A resumed run at gate:limit SHALL show the gate once this passes.
- **AC-8:** WHEN gate:plan-approve shows a plan with a refused verify, THE SYSTEM SHALL name each refused task with
  its refusal under it, and offer only `r` and `c`.
- **AC-10:** WHEN a check command is refused at a check, THE SYSTEM SHALL not run it, rerun nothing, and stop at
  gate:limit with `refused-command`, the Contract's `returnTo` and card. Tests: a task verify changed in tasks.json
  after approve (at `checks:T1`, and at `implement:T1`, where implement is not called); the list narrowed during
  the run so that `commands.test` (base-check), the final verify or the spec step's trace is refused; an expanded
  lint command for a file whose name holds `'` (`a backslash outside single quotes`); `verify` exiting 3.

### Unhappy path

- **AC-2:** IF a command breaks a whole-command, operator or redirect rule, THEN `allowed` SHALL exit 1 with that
  refusal line, whatever the list says (partner of AC-1). One test per case: `test $(wc -l < f) -le 4`,
  `` test `id` ``, `grep "$HOME" f`, `pnpm test &` and `pnpm test&rm x` (`a refused operator (&)`), a newline character between two commands,
  `grep 'x f`, `pnpm test \; x`, a tab between two words; `{ pnpm test; }`, `true *.ts`, `true -?` (`a glob or
  brace outside quotes`); `(pnpm test)` (`(`), `diff <(a) b` (`<(`), `cat <<E` (`<<`), `pnpm test |& grep x` (`|&`),
  `pnpm test >|x` (`>|`) as `a refused operator (<run>)`; `pnpm test &&` and `; true` (`an empty part`);
  `pnpm test >` (`a redirect with no target`); `pnpm test > /tmp/x`, `true > '/tmp/x'`,
  `pnpm vitest run a>/tmp/x`, `> ../x`, `> ~/x`, `cd web && true > x`; `> .claude/gates.json`,
  `> ./.Claude//bin/allowed`, `> .git/hooks/pre-commit`. `<text>` cases: a 4001-character command gives `too long`
  with `<text>` cut to 500 characters and `…`; an escape character in a refused part shows as `?`.
- **AC-3:** IF a part holds a fixed refusal, THEN `allowed` SHALL exit 1 with `a refused command (<name>)`, before
  the list match, also when the list holds `bash scripts/x.sh`, `node scripts/x.mjs`, `python3 -m x`, `pnpm test`
  and `pnpm node` (partner of AC-1). Tests: `eval x`, `env x`, `xargs rm`,
  `. ./x`, `source x`, `exec x`, `timeout 5 x`, `pnpm exec x`, `pnpm dlx x`, `npx x`, `find . -name x`, `bash -lc x`,
  `bash '-c' x`, `/bin/sh -c x`, `node -e x`, `node "--eval" x`, `node --eval=x`, `node --import=x`, `node -r x`,
  `pnpm node -e x`, `pnpm x y`, `pnpm --dir . exec y`, `python3 -c x`, `perl -E x`, `ruby -e x`, `deno eval x`; and
  `awk '…'` refused as `not on the list` with no `awk` entry, allowed with one.
- **AC-5:** IF `run.allowedCommands` is not an array of strings, or an entry is bad (`eval`, `bash -c`, `a;b`,
  `cd ..`, `timeout 5`, `pnpm`, `node`, `x*`), THEN `allowed` SHALL exit 2 with its stderr line, and the driver
  SHALL exit 1 as the Contract says. IF it is `[]`, THEN every command SHALL be refused `not on the list`. IF
  `allowed` exits 2, does not start, runs over 10 s or exits with another code during a check, at the plan step or
  at the card, THEN the driver SHALL exit 1 with `The allow list check failed: <why>`, keep `next` and print the
  resume hint; tests use a stub script for each case (partner of AC-4).
- **AC-9:** IF `a` arrives on a card with a refused verify, THEN THE SYSTEM SHALL record no approve and act as the
  Contract says. An entry added while the gate waits changes the card source: the next `a` SHALL show the rebuilt
  card, and an `a` on that card SHALL approve. WHEN the human rejects, the plan role's prompt SHALL hold the comment
  and the `Refused by the allow list:` line (partner of AC-8).
- **AC-11:** IF the human answers `r` at gate:limit `refused-command`, THEN THE SYSTEM SHALL load gates.json and
  read tasks.json again, count no attempt, clear `refused`, and go to `returnTo`; a command still refused SHALL stop
  there again; a gates.json that cannot be loaded SHALL exit 1 with `next` kept. A cancel there SHALL remove
  `refused`; a run file with a bad `refused` SHALL fail with `run.json is malformed: refused` (partner of AC-10).
- **AC-13:** IF a role edits `.claude/gates.json` with Edit or Write, THEN guard-file SHALL block it (a test in
  `tests/hooks/`, beside an edit of another file that passes). The plan role's prompt SHALL hold the effective
  list; `templates/claude/skills/plan/SKILL.md` SHALL hold the rule (every verify from the allowed commands only;
  no `$`, no backslash) and the command `.claude/bin/allowed --list`.

### Edge cases

- **AC-12:** WHEN a run file holds a `gate:limit` stop or a retry record with `refused-command`, THE SYSTEM SHALL
  count it in `run --stats` as the Contract says; a run file without one SHALL show `refused-command 0`.
- **AC-14:** THE SYSTEM SHALL give, under this repo's list, exactly the Contract's table for the 34 verifies of the
  three plans: 32 allowed, stop1 T14 and grill1 T10 refused with those lines. The test holds the 34 strings and the
  list verbatim as a fixture; it never reads `.claude/` (ignored by git).
- **AC-15:** THE SYSTEM SHALL update the docs: README.md (the setting, and one example of adding a command);
  docs/GLOSSARY.md (**Allow list**, and the **Refused command** reason under Limit gate); CODEMAP.md
  (`allow-list.ts`, `bin/allowed`); CHANGELOG.md section `## 0.6.0 — ` (the allow list, stats `version: 3`). It
  SHALL edit merged specs in place, each with a `## Changes` entry: v04 (`limitReason` gains `refused-command`;
  AC-19, AC-31, AC-63 and AC-12 name the allow list; AC-77 says a verify with command substitution is refused);
  stats1 (nine reasons, `version: 3`); evals1 (the `expect` reasons). A test looks for `run.allowedCommands` in
  README.md, CODEMAP.md and CHANGELOG.md, `.claude/bin/allowed` in CODEMAP.md, `refused-command` in the glossary
  and in each of the three specs; `.claude/bin/trace` passes for v04, stats1 and evals1.

## Non-functional requirements

- One `allowed <command>` call on a 1000-character command, with this repo's 13-entry list, takes at most 300 ms on
  the human's Mac (measured by hand). A test pins only that 20 calls end within 30 s.
- A refusal line is at most 600 characters.

## Out of scope

- An OS sandbox for checks; what an allowed command runs (the known limit).
- A Bash write to `.claude/gates.json` by a role: guard-file covers Edit and Write only. It gives no more power than
  a test file that `pnpm test` runs.
- A redirect target inside the repo that is a symlink to a path outside it.
- `test` and `grep` may read any file the human can read; with `grep` the lines reach verify.log and feedback.
- The commands a role runs in its own Bash (its permission list); the process cleanup; other models.
- Checking verifies in the plan step itself (the plan role's own retry); only gate:plan-approve checks them.

## How to verify

```bash
pnpm typecheck
pnpm vitest run -t "allow1 AC-"
pnpm test
.claude/bin/trace --terms allow1
.claude/bin/trace allow1
.claude/bin/trace v04 && .claude/bin/trace stats1 && .claude/bin/trace evals1
# Manual, once, on the human's machine: add this repo's list to .claude/gates.json, run `agent-stack update`, then
#   .claude/bin/allowed "$(jq -r '.tasks[13].verify' .claude/tmp/stop1/tasks.json)"   → exit 1, the awk line
#   time .claude/bin/allowed "<a 1000-character pnpm vitest run command>"              → under 300 ms
```

## Changes

First version.

Over budget: 355 lines (budget 300); 15 criteria. Why: the matcher's rules are the stage; each refusal needs its exact text for tests.
