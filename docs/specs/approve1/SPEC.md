---
stage: approve1
---

# The human gives their yes in Claude Code, also from the phone

## Purpose

Goal (the Owner, 23/12/2026): when they are away from the computer, they must be able to confirm from the phone
through Remote Control. A yes that only a terminal accepts is not acceptable. Accepted for release 0.7.4.

**Now.** Five decisions of a human work only in a terminal of the human: `accept`, `resume --allow-test`,
`resume --accept-norm`, `resume --more-usd`, and a resume after a rule file changed. Three locks of our own do this:

- the hook `templates/claude/hooks/guard-bash.sh:137,215` refuses `accept`, `--allow-test` and `--accept-norm`
  (not `--more-usd`);
- `src/guards/human.ts:4` refuses when `CLAUDECODE`, `AGENT_STACK_OWNER` or `AGENT_STACK_RUN` is set; callers:
  `src/runner/accept.ts:94`, `src/runner/resume-checks.ts:109` (it covers `--more-usd` since limit1, line 106),
  `src/commands/resume.ts:62`;
- the commands want a terminal: `src/commands/accept.ts:26` (`Type yes:` or `--yes`), `src/commands/resume.ts:63`,
  `src/runner/resume-checks.ts:110`.

The sandbox of Claude Code is a fourth wall: Bash cannot write `.agents/accepted/` or `.claude/tmp/workflow-runs`
(`src/claude/sandbox.ts:37`), and `generate` writes no `excludedCommands` (`src/claude/sandbox.ts:92`).

**After.** The operator chat runs the popup form of the command, for example
`agent-stack accept r-20261223-101500 --popup`. guard-bash answers `ask` instead of a refusal. Claude Code shows its
permission popup, also on the phone. A yes runs the command outside the sandbox; a no changes nothing. The reason in
the popup says in plain words which run, which file, norm or amount, and what the yes allows. A role of a run and a
subagent are still refused, and no refusal line of guard-bash tells them about `--popup` (four texts name the popup form to
every caller; see `onloop2`). The mark or the journal says how the yes
came: `popup` or `terminal`. The terminal way keeps working.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0005](../../adr/0005-operator-closes-gates.md) | 2026-11-27 | The operator never gives a hard-stop yes itself; when the human is away it writes one short question for the phone |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | A decision of a human lives in `.agents/accepted/`, never in the state of a run |

The Owner decided on 2026-12-23: **Q1 — the popup, not the buttons**; **Q2 — `sandbox.excludedCommands` with the
exact popup forms only**. The docs task records both in ADR 0022. Decided here, each with its reason:

- **An explicit flag `--popup`, not a silent change of the old form.** The hook asks only for a form it can read
  whole. The program then knows how the yes came and writes it down. The old form inside Claude Code stays refused,
  so no old path opens by accident.
- **The popup form is the whole command, nothing else.** Like the release push (`guard-bash.sh:25`, `RELEASE_PUSH`):
  no `;`, `&&`, `|`, newline, `$(…)`, backtick, redirect or prefix. The human then approves exactly what the popup
  shows.
- **The hook asks only in an allow list of permission modes.** A mode that is not on the list, or no mode in the hook
  input, is a refusal. So a mode with no permission questions never runs the command without a human (weak point 3).
- **A rule-file yes names the files in the command.** The hook cannot compute which rule files changed. So the program
  refuses a popup resume until the command names each changed file with `--rule-file`; the hook puts these names into
  the popup. A yes for an old list does not count.
- **The hook reads the journal of the run for the popup of `accept`.** The human on the phone does not see the card of
  `accept` before the yes. So the reason carries its main facts: the workflow, `NO GUARANTEES`, the open questions.
- **Only guard-bash tells about `--popup`.** guard-bash knows a subagent (`agent_id`) and a role (a run variable); the
  program sees only `CLAUDECODE`, the same for a subagent and the operator chat. So the refusal lines of the program
  for `CLAUDECODE` stay as they are, and guard-bash adds the `--popup` words only for the operator chat.
  *Changed by `onloop2`:* four texts name the popup form to every caller, because the program and guard-file cannot tell
  the operator chat from a role. AC-7 stays: a refusal of guard-bash says no word `--popup` to a subagent or a role, and a
  popup form of a role is refused.
- **The popup forms leave the sandbox, nothing wider.** `generate` and `update` write two `excludedCommands` entries
  that end in `--popup` (AC-5). A hidden form (`xargs`, a variable, a script) does not start with an entry, so it stays
  inside the sandbox and cannot write. This changes one rule of `docs/specs/sandbox1/SPEC.md`: until now the block
  held no `excludedCommands` of its own.
- **One popup for all old tests** (an operator rule; no test proves it). Before the popup for `--allow-test`, the
  operator runs the test groups that the change touches. Then it names every old test file that must change in one
  command, so the human answers one time.
- **No popup at night** (an operator rule; no test proves it). In interactive mode the operator opens no popup at night
  unless the human said that they are near. In `gates.json` → `mode: autonomous` guard-bash asks nothing (AC-8).

### Weak points

1. **The hook is the lock against the exact form in the chat.** The program cannot see the popup: a `--popup` call with
   `CLAUDECODE` set looks the same with or without a yes. The sandbox is the second lock for a hidden form
   (`guard-bash.sh:127` names the gaps: `xargs`, a command in a variable; also a script file). A role or a subagent that
   runs the exact form leaves the sandbox; guard-bash (AC-7) and the program (AC-11) refuse it. Where the sandbox is
   off, the hook is the only lock. The hook knew the commands from a list of forms, and everyday forms were not on it
   (defect 250), so AC-16 turns the rule round: what is not the exact form is refused.
2. **An open popup may hold the chat.** P4 is open. Covered by the rule "no popup at night" and by AC-8.
3. **A mode with no permission questions.** Covered by the allow list of modes (AC-8).

### Live probes

- **P1 — checked live 2026-12-23.** An `ask` from guard-bash showed the popup in `auto` mode on the phone of the Owner,
  through Remote Control. A yes ran the command after 4 s. A no did not run the command and ended the turn of the
  chat; the chat then waits for a message of the human. So `auto` is an allowed mode.
  **Not checked:** whether the hook input carries `permission_mode`. The first task of the plan checks it; while it
  is missing, guard-bash refuses every popup form (AC-8). Not checked live either: the popup in `default` and
  `acceptEdits` mode.
- **P2 — not needed.** The Owner chose the popup (Q1), so a question with buttons is not used.
- **P3 — partly checked.** In this repository `.claude/settings.local.json` holds `excludedCommands` entries for
  `start`, `story` and `resume` of the published runner (`pnpm dlx @pasajero_0/agent-stack@0.7.3 … *`); these commands
  left the sandbox. A command with a backtick or an angle bracket in its text did not leave it. **Not checked:**
  `accept` outside the sandbox; an entry with `*` in the middle (`… accept * --popup`). If such an entry does not
  match, the popup command stays inside the sandbox and cannot write the mark; then nothing is written, and the story
  stops for a decision of the Owner.
- **P4 — open.** Does an open popup end by itself after some time? Not needed for the code: no popup at night.

## Terms

- **Operator chat** — the main Claude Code chat of the human (glossary). Not a subagent, not a role of a run.
- **Acceptance mark** — `.agents/accepted/<run-id>.json` (glossary).
- **Popup** (local) — the permission question that Claude Code shows when a PreToolUse hook answers `ask`; in the
  terminal and, through Remote Control, on the phone.
- **Popup form** (local) — `agent-stack accept <run-id> --popup` or `agent-stack resume <run-id> [options] --popup`
  as the whole command, with `--popup` as the last word. Only `agent-stack` names a popup form; `node bin/cli.mjs` does not
  (`onloop2`).
- **Popup yes** (local) — a yes that the human gave in the popup for a popup form.
- **Yes line** (local) — one journal line `{ "type": "yes" }` that `resume` writes after a decision of a human.
- **Allowed mode** (local) — a permission mode in which guard-bash asks: `default`, `acceptEdits` and `auto`.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| popup form in the operator chat | guard-bash, allowed mode, interactive | popup open | AC-1, AC-2 |
| popup open | human says yes | command runs with `--popup`, outside the sandbox | AC-3, AC-4, AC-5 |
| popup open | human says no | nothing changed; the turn ends, the chat waits for the human | AC-12 |
| popup form from a role or a subagent | guard-bash | refused, no popup, no `--popup` in the line | AC-7 |
| popup form, mode not allowed or autonomous | guard-bash | refused, terminal command named | AC-8 |
| popup resume with no decision | guard-bash | refused, no popup | AC-9 |
| `--popup` call | program, run variable set or no `CLAUDECODE` | refused, nothing written | AC-11 |
| popup resume, rule files changed | program, list does not match | refused, exact command printed | AC-6 |

## Contract

- `agent-stack accept <run-id> --popup`: no `Type yes:`, no terminal needed. Refused unless `CLAUDECODE` is set.
- `agent-stack resume <run-id> [--comment …] [--allow-test <path>]… [--accept-norm <reason>] [--more-usd <n>]
  [--rule-file <path>]… --popup`. `--rule-file` is repeatable and only valid with `--popup`.
- The acceptance mark gets `"by": "popup" | "terminal"`. A mark without `by` (before 0.7.4) is still read.
- The yes line: `{ "type": "yes", "time", "run", "by": "popup" | "terminal", "decisions": [ … ] }`. Each decision
  is one of `{ "allowTest": [paths] }`, `{ "acceptNorm": reason, "norms": [measures] }`, `{ "moreUsd": n }`, `{ "ruleFiles": [paths] }`. A yes line of version
  0.7.3 has no `norms` and is still read (`onloop2`).
- guard-bash prints `{ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask",
  permissionDecisionReason } }` on stdout with exit 0, or a refusal on stderr with exit 2.
- The sandbox block (`src/claude/sandbox.ts:84,92`) gets `excludedCommands` as its last harness key, after `network`:
  `["agent-stack accept * --popup", "agent-stack resume * --popup"]`, the same in each project (`onloop2`). The user's entries follow, each once,
  and `customSettings` reports each one as `sandbox.excludedCommands: <entry>`, as for `denyRead`. A user value that
  is not a list is replaced by the harness entries, with one `replaced …: it was not a list` line
  (`src/claude/sandbox-merge.ts:37`, the rule of sandbox1 AC-13); an entry that is not a string is kept and reported
  as JSON, as `mergeList` does (`src/claude/sandbox-merge.ts:41`).

## Constraints

- **Must not:** add a dependency or a new hook file; change the sandbox block beyond the `excludedCommands` entries
  of the Contract (`allowUnsandboxedCommands` stays `false`). Check: review, `pnpm check:deps`.
- **Must not:** open `.agents/accepted/` or `.claude/tmp/workflow-runs` to Edit, Write or a role. Check:
  `tests/hooks/accepted-guard.test.ts` and the sandbox tests stay green.
- **Must keep:** the terminal way (`Type yes:`, `--yes`) as it is; `accept --yes` of the release check. Check: the
  old tests below stay green.
- **Must keep:** hook scripts bash 3.2 compatible. Check: `tests/hooks/` (portability skill).
- **Must keep:** readers of the journal (`accept`, `stats`) ignore the yes line. Check: their tests stay green.
- **When goals conflict:** no yes without a human > the yes from the phone > short popup text.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN the operator chat runs `agent-stack accept <run-id> --popup` in an allowed mode and interactive mode, and the last answer line of the run is `done`, THE SYSTEM (guard-bash) SHALL answer `ask` with a reason that names the run id, its workflow, `NO GUARANTEES` when `guaranteed` is false, the number of open questions, and the sentence "Yes writes the acceptance mark: a workflow gated after this run may start."
- **AC-2:** WHEN the operator chat runs a popup form of `resume` with at least one decision, THE SYSTEM (guard-bash) SHALL answer `ask` with a reason that names the run id and, for each option given, what the yes allows: each `--allow-test` path ("may change this old test"), the `--accept-norm` reason ("the norms that `.claude/bin/health` finds broken now are accepted on this branch"), the `--more-usd` amount ("adds $n to the money limit"), each `--rule-file` path ("goes on with this changed rule file").
- **AC-3:** WHEN `accept <run-id> --popup` runs with `CLAUDECODE` set and no run variable, THE SYSTEM SHALL write the acceptance mark with `"by": "popup"` without asking `Type yes:` and without a terminal; WHEN `accept` runs in a terminal (`Type yes:` or `--yes`), THE SYSTEM SHALL write `"by": "terminal"`.
- **AC-4:** WHEN `resume … --popup` runs with `CLAUDECODE` set and no run variable, THE SYSTEM SHALL write the decisions as a terminal resume does and add one yes line with `"by": "popup"` and each decision; a terminal resume with a decision SHALL add the same line with `"by": "terminal"`; a resume with no decision SHALL add no yes line.
- **AC-5:** WHEN `generate` or `update` writes `.claude/settings.json`, THE SYSTEM SHALL write `sandbox.excludedCommands` as the Contract says: the two popup-form entries of this project first, then each entry of the user once, and no other entry of its own (partner: AC-14).

### Unhappy path

- **AC-6:** IF a popup resume finds changed rule files, and the `--rule-file` paths are not exactly that set, THEN THE SYSTEM SHALL refuse with exit 1, write nothing, and print the exact command with one `--rule-file` per changed file; with exactly that set it SHALL go on (partner of AC-4).
- **AC-7:** IF the hook input has `agent_id`, or `AGENT_STACK_RUN` or `AGENT_STACK_OWNER` is set, THEN guard-bash SHALL refuse a popup form with exit 2 and the old line "only a human runs this, in their own terminal"; this check SHALL come before the checks of AC-8, AC-9 and AC-13, and no refusal line of guard-bash for `accept` or `resume` SHALL then hold the word `--popup` (partner of AC-1, AC-2).
- **AC-8:** IF `permission_mode` in the hook input is missing or not an allowed mode (`bypassPermissions`, `dontAsk`, `plan`, an unknown word), or `gates.json` → `mode` is `autonomous`, THEN guard-bash SHALL refuse a popup form with exit 2 and a line that names the command without `--popup` for a terminal and the mode, or NEEDS HUMAN DECISION for `autonomous` (partner of AC-1, AC-2).
- **AC-9:** IF a popup form of `resume` has none of `--allow-test`, `--accept-norm`, `--more-usd` and `--rule-file`, THEN guard-bash SHALL refuse with exit 2, open no popup, and say "this resume carries no decision of a human: run it without --popup" (partner of AC-2).
- **AC-10:** IF the operator chat runs `accept` or a `resume` with `--allow-test`, `--accept-norm` or `--more-usd` without `--popup`, THEN guard-bash SHALL refuse with exit 2 and the old line, and add "or, in the operator chat, add --popup to the same command" only when the hook input has no `agent_id` and no run variable is set (partner of AC-1, AC-2).
- **AC-11:** IF a `--popup` call runs with `AGENT_STACK_RUN` or `AGENT_STACK_OWNER` set, or without `CLAUDECODE`, or `resume` gets `--rule-file` without `--popup`, THEN THE SYSTEM SHALL refuse with exit 1 and write no mark, no decision file and no journal line; with a run variable the line is the old line of `src/guards/human.ts:17`, without the word `--popup`; with no `CLAUDECODE` the line says that `--popup` is for the operator chat; for `--rule-file` the line says that it goes only with `--popup` (partner of AC-3, AC-4).
- **AC-16:** IF the text of a command, read with its quote marks and its line joins taken out, holds the word `--popup` and our CLI (the name `agent-stack`, with or without a path, a scope or a version; a `bin/cli.mjs` that is ours, each one in the command and not only the first; or, in an agent-stack project, the word `accept` or `resume`; the name counts in upper and lower case, and a name or a word counts when no letter, digit, `_`, `.` or `-` stands directly before or after it, and no `/` after the name), and the whole command is not the popup form, THEN guard-bash SHALL refuse it with exit 2 and open no popup, unless the command only names the form. To see that, guard-bash reads the command from left to right, as the shell does: a text in single quotes, or a text in double quotes with no backslash, no `$` and no backtick in it, counts as one quoted word. A command only names the form, and SHALL pass as before (partner of AC-1, AC-2), when all of these hold for the rest of it: (a) the rest does not hold both the word `--popup` and our CLI; (b) the rest holds no quote mark, no backslash, no `$`, no backtick, no `#`, no parenthesis, no brace and no `<<`; (c) each simple command in the rest starts with one of `cd`, `git add`, `git commit`, `git diff`, `git log`, `git show`, `git status`, `git tag`, `echo`, `printf`, `cat`, `head`, `tail`, `wc`, `uniq`, `cut`, `ls`, `grep`, `agent-stack start`, `agent-stack story`. `sort`, `git grep` and `rg` are not in (c): `--compress-program`, `-O` and `--pre` run a program that the command names. So guard-bash needs no list of the ways to run a text: what it cannot read exactly, or what is not in (c), is refused, for example `/bin/bash -c`, `bash --norc -c`, `xargs -I{} sh -c`, `echo '…' | bash`, `bash <<< '…'`, `python3 -c`. The refusal for a subagent and a role stays the one of AC-7. guard-bash cannot see a word that is put together at run time (`P=--pop; … ${P}up`) or a command in a script file; the proof for the program itself is in the backlog.

### Edge cases

- **AC-12:** WHEN guard-bash answers `ask`, THE SYSTEM SHALL leave `.agents/accepted/` and `.claude/tmp/workflow-runs/` byte for byte as they were, so a no in the popup changes nothing of ours.
- **AC-13:** IF a popup form is not the whole command (any `;`, `&&`, `||`, `|`, newline, `$(…)`, backtick, redirect, a prefix such as `env` or `bash -c`, or a word after `--popup`), or `init`, `generate`, `update` or `sync` carries `--popup`, or the run id of a popup `accept` is not of the form `r-<yyyymmdd>-<hhmmss>`, or its journal is missing, cannot be read, or its last answer is not `done`, THEN guard-bash SHALL refuse with exit 2 and name the reason; no popup opens.
- **AC-14:** IF `sandbox.excludedCommands` in `.claude/settings.json` is present and not a list (a string, `null`, an object, a number), THEN `generate` and `update` SHALL write the two harness entries only and print one line `replaced sandbox.excludedCommands in .claude/settings.json: it was not a list`, as for `denyRead` (sandbox1 AC-13); IF the list holds an entry that is not a string, THEN they SHALL keep it once after the harness entries and report it as `sandbox.excludedCommands: <the entry as JSON>`, as for `denyRead` (partner of AC-5).
- **AC-15:** WHEN the popup reason is built, THE SYSTEM (guard-bash) SHALL cut each text of the human (a path, the norm reason, the workflow name) to 120 characters, the last one `…`, and list at most 10 paths of a kind, then "and N more"; IF the reason is still over 600 characters, THEN it SHALL remove the last shown path, from the last kind back (`--rule-file`, then `--allow-test`), one at a time, and count it in "and N more" of its kind, until the reason is at most 600 characters; the run id, the norm reason, the amount and each sentence of what the yes allows SHALL stay.

## Non-functional requirements

- guard-bash takes at most 300 ms more for a popup form than for a refusal, on the Mac of the Owner (median of 20
  calls).
- No new process per word of the command: the popup check reads the command once and the journal once.

## Out of scope

- The form with buttons (Q1: the Owner chose the popup).
- Removing an `excludedCommands` entry that an older harness wrote: the user removes it by hand. Exception (`onloop2`): in the project of agent-stack `update` takes the two old entries
  `node bin/cli.mjs accept * --popup` and `node bin/cli.mjs resume * --popup` out.
- The list of files of a run in the popup of `accept`: the operator shows the card (`.claude/tmp/workflow-runs/`).
- A popup for `init`, `generate`, `update`, `sync`, push or merge.
- A push message or another channel to the phone.

**Stays as it is:** the terminal way of all five decisions; the refusal for a role and a subagent; the refusal lines
of the program when `CLAUDECODE` is set and `--popup` is not given (`src/guards/human.ts:17`); the plain resume in the
chat; the closed `.agents/accepted/` and run folder; the release check with `accept --yes`.

## Old tests

Read: every test that calls `accept`, `resume`, `notAHuman`, `ownTerminal` or `buildSandboxBlock`, sets `CLAUDECODE`
or `tty: false`, or reads `sandbox.excludedCommands`.

- **Changes** (AC-5 adds harness entries to `excludedCommands`):
  - `tests/claude/sandbox-generate.test.ts` → "sandbox1 AC-1: settings.json holds the exact Contract block for pnpm +
    gh" (the block gains the entries; the line count changes), "sandbox1 AC-1: sandbox sits between permissions and
    hooks, keys in the Contract order" (the key list ends with `excludedCommands`), "sandbox1 AC-1: the secret folders
    and the block builder follow the Contract" (the builder object gains the key).
  - `tests/claude/sandbox-merge.test.ts` → "sandbox1 AC-8: other keys follow the harness keys at their place and are
    reported" and "sandbox1 AC-13: a wrong-typed filesystem or network is replaced; the user's other keys stay"
    (`excludedCommands` is the harness entries, then the user's; the reported line becomes
    `sandbox.excludedCommands: <entry>`).
- **Stay as they are** (they check with `toContain`, compare with `buildSandboxBlock`, or a form this story does not
  touch): `tests/runner/accept.test.ts` (B1 keeps its exact line); `tests/guards/human.test.ts`;
  `tests/hooks/resume-guard.test.ts` (each "blocks" form has no `--popup`; "says what these options are" keeps "Ask
  the human to run:"); `tests/hooks/accepted-guard.test.ts`; `tests/hooks/guard-commands.test.ts`;
  `tests/hooks/mutate-option-value.test.ts`; `tests/runner/accept-fixes.test.ts`; `tests/runner/resume-checks.test.ts`;
  `tests/runner/resume-trust.test.ts`; `tests/runner/limit1-resume.test.ts`; `tests/runner/limit1-story.test.ts`;
  `tests/runner/resume-marks.test.ts`; `tests/runner/resume-rule-marks.test.ts`; `tests/runner/local-settings.test.ts`;
  `tests/guards/accepted-norms-read.test.ts`; `tests/runner/code-is-no-human-built.test.ts`;
  `tests/eval/release-check.test.ts`; `tests/runner/sandbox-refusal.test.ts`; `tests/claude/sandbox-lists.test.ts`;
  `tests/claude/sandbox-update.test.ts`; `tests/claude/sandbox-deny-write.test.ts`; `tests/claude/docs-sandbox1.test.ts`.

## How to verify

```bash
pnpm test -- -t "approve1 AC-"
pnpm test
pnpm typecheck
```

The live part is checked by the operator, with the Owner, on the Mac and the phone: whether the hook input carries
`permission_mode`, one popup `accept` and one popup `resume` from the phone (they also check P3: `accept` outside the
sandbox and the `*` in the middle of an entry). The report names the host, the Node version, and what was not checked.

## Documents

- `docs/GLOSSARY.md`: **Acceptance mark** — written after a yes in a terminal or a popup yes, with `by`. **Run modes** —
  the runner keeps the five decisions for a human, in a terminal or in a popup; at night the operator opens no popup
  unless the human said that they are near. **Allowed old test** — before the popup, the operator runs the test groups
  that the change touches and names every old test file in one command. New entries **Popup yes** and **Yes line**.
- `README.md`: the `--popup` form of `accept` and `resume`, `--rule-file`, what the popup shows, where it is refused,
  and the two `excludedCommands` entries that `generate` and `update` write.
- `CHANGELOG.md`: the 0.7.4 entry for the popup yes, the `excludedCommands` entries, and that `--more-usd` without
  `--popup` is now refused by guard-bash too.
- `docs/roadmap.md`: the item "The yes of the human in Claude Code" names `approve1`.
- `docs/adr/0022-<name>.md`: the answers of the Owner to Q1 (the popup; the buttons rejected) and Q2
  (`excludedCommands` with the exact popup forms; a wider entry rejected).

## Open questions

- **Q3. The popup form in this repository.** Closed by `onloop2`: the popup form accepts only `agent-stack`, so the
  operator of this repository uses the installed program. The local build `node bin/cli.mjs … --popup` is no popup form.

## Changes

- 2026-12-23 — The probes and the decisions of the Owner. P1 checked live (`auto` is allowed); P2 not needed; P3
  partly checked; P4 open, with the rule "no popup at night". Q1: the popup; Q2: `excludedCommands` with the exact
  forms, now in scope (new AC-5, and two old sandbox test files change). Review findings closed: only guard-bash tells
  about `--popup`, never to a role or a subagent (AC-7, AC-10; the old AC-11 with the program hint is removed, so
  `tests/runner/accept.test.ts` B1 stays); `--rule-file` without `--popup` is refused (AC-11); the cut over 600
  characters (AC-15); a popup resume with no decision opens no popup (AC-9). New operator rule: one popup for all old
  tests. The old AC-7 and AC-8 are now AC-8; the old AC-5, AC-6, AC-9 and AC-10 are now AC-6, AC-7, AC-10 and AC-11.
  Paths and line numbers checked after the merge of limit1.
- 2026-12-23 — Review: a wrong-typed `excludedCommands` and a non-string entry follow the rule of `denyRead`
  (new AC-14, the partner of AC-5). The old AC-14 (the run id and the journal of a popup `accept`) is now part of
  AC-13, so the spec keeps 15 criteria.
- 2026-12-23, after the story — New AC-16, defect 250: a security check after the push found that a redirect hides a popup
  form from guard-bash. A trial of the hook alone, with made-up input, then found `timeout`, `caffeinate`, `nice`, `xargs`,
  `"$(…)"` and a variable. A plain task run builds it; the release 0.7.4 waits for it.
- 2026-12-23, after the first run of AC-16 (`c848528c`) — AC-16 names what may pass, a short list of commands that only read or
  keep a text, in place of the ways to run a text: 7 of the 69 forms of the trial still passed, and only the first `bin/cli.mjs` of
  a command was judged.
- 2026-12-23, during the second run of AC-16 — (b) is one rule now: what guard-bash cannot read exactly is refused. The drafts still
  let pass a quote mark in a comment, a double quote mark inside single quotes, `git grep -O` and `sort --compress-program`.
- 2026-12-23, after the second run of AC-16 (`60e23cd8`) — `rg` leaves (c), defect 254: `rg --pre sh . x` runs the file `x`. Task 1 of
  `onloop1` takes it off the list of the hook. The same task gives the edge of a name one rule, defect 255:
  `{agent-stack,accept,<id>,--popup}` passed, and in a project of a user `agent-stack>/dev/null accept …` too.
- 2026-12-23, after a review of four readers — a line join inside a word (`--pop\<newline>up`) passed, defect 258; Task 8 of
  `onloop1` closes it. What stays open, because the hook reads a text and does not run it: a script file; a word that the shell
  builds (`$'\x61gent-stack'`, `agent${x}-stack`, a glob); in a project of a user a path to the built file of our package
  (`…/agent-stack/dist/index.js`), and another spelling of the path to `bin/cli.mjs`: `bin//cli.mjs`, a line join inside it, or
  `cd …/agent-stack/bin && node cli.mjs`. Each of them runs inside the sandbox, which closes `.agents/accepted/` for writing. The repair
  of the whole class is a proof that the program itself checks; it is in the backlog.
