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
  `src/runner/accept.ts:94`, `src/runner/resume-checks.ts:109`, `src/commands/resume.ts:62`;
- the commands want a terminal: `src/commands/accept.ts:26` (`Type yes:` or `--yes`), `src/commands/resume.ts:63`,
  `src/runner/resume-checks.ts:110`.

**After.** The operator chat runs the popup form of the command, for example
`agent-stack accept r-20261223-101500 --popup`. guard-bash answers `ask` instead of a refusal. Claude Code shows its
permission popup, also on the phone. A yes runs the command; a no changes nothing. The reason in the popup says in
plain words which run, which file, norm or amount, and what the yes allows. A role of a run and a subagent are still
refused. The mark or the journal says how the yes came: `popup` or `terminal`. The terminal way keeps working.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0005](../../adr/0005-operator-closes-gates.md) | 2026-11-27 | The operator never gives a hard-stop yes itself; when the human is away it writes one short question for the phone |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | A decision of a human lives in `.agents/accepted/`, never in the state of a run |

No new ADR yet: Open question Q1 becomes ADR 0022 when the Owner answers it. Decided here, each with its reason:

- **An explicit flag `--popup`, not a silent change of the old form.** The hook asks only for a form it can read
  whole. The program then knows how the yes came and writes it down. The old form inside Claude Code stays refused,
  so no old path opens by accident.
- **The popup form is the whole command, nothing else.** Like the release push (`guard-bash.sh`, `RELEASE_PUSH`): no
  `;`, `&&`, `|`, newline, `$(…)`, backtick, redirect or prefix. The human then approves exactly what the popup shows.
- **The hook asks only in an allow list of permission modes.** A mode that is not on the list, or no mode in the hook
  input, is a refusal. So a mode with no permission questions never runs the command without a human (weak point 3).
- **A rule-file yes names the files in the command.** The hook cannot compute which rule files changed. So the program
  refuses a popup resume until the command names each changed file with `--rule-file`; the hook puts these names into
  the popup. A yes for an old list does not count.
- **The hook reads the journal of the run for the popup of `accept`.** The human on the phone does not see the card of
  `accept` before the yes. So the reason carries its main facts: the workflow, `NO GUARANTEES`, the open questions.

### Weak points

1. **The hook becomes the only lock against the chat in the program.** The program cannot see the popup: a
   `--popup` call with `CLAUDECODE` set looks the same with or without a yes. guard-bash has known gaps
   (`guard-bash.sh:127`): `xargs`, a command in a variable, a script file that calls the command. A second lock may
   come from the sandbox: `.agents/accepted/` and `.claude/tmp/workflow-runs` are closed to Bash
   (`src/claude/sandbox.ts:37`), and `allowUnsandboxedCommands` is `false` (`src/claude/sandbox.ts:95`). If only the
   exact popup form may leave the sandbox (Q2, probe P3), a hidden form stays inside it and cannot write. Where the
   sandbox is off, the hook is the only lock. The stronger form is compared in Q1.
2. **An open popup may hold the chat.** At night nobody answers it, and the operator may wait for hours (probe P4).
   Two rules: in `gates.json` → `mode: autonomous` the hook asks nothing (AC-8). In interactive mode the operator
   opens no popup at night unless the human said that they are near (an operator rule, see Documents; no test proves
   it).
3. **A mode with no permission questions.** Covered by the allow list of modes (AC-7).

### Live probe before the plan

These facts are not checked. The plan does not start before the operator checks them on the Mac and on the phone.

- **P1.** Does an `ask` from a PreToolUse hook show the popup in `default` and in `auto` mode, in the terminal and on
  the phone through Remote Control? Does the hook input carry `permission_mode`, and with which values? Known so far:
  for `rm` a popup comes from `permissions.ask` in the settings (checked live 2026-12-06); that is not a hook `ask`.
  `auto` goes on the allow list only if the popup reaches the human in it.
- **P2.** Does a hook get the answer of a question with buttons (AskUserQuestion), and does that question reach the
  phone? Needed only for the stronger form of Q1.
- **P3.** Can `accept` write `.agents/accepted/` inside the sandbox of Claude Code? Reading the code says no
  (`src/claude/sandbox.ts:37,95`); `resume` already refuses there (`src/runner/lock.ts:215`). If not: does
  `sandbox.excludedCommands` let exactly the popup form run outside the sandbox, and nothing else?
- **P4.** Does an open popup stop the chat, and does it end by itself after some time?

## Terms

- **Operator chat** — the main Claude Code chat of the human (glossary). Not a subagent, not a role of a run.
- **Acceptance mark** — `.agents/accepted/<run-id>.json` (glossary).
- **Popup** (local) — the permission question that Claude Code shows when a PreToolUse hook answers `ask`; in the
  terminal and, through Remote Control, on the phone.
- **Popup form** (local) — `agent-stack accept <run-id> --popup` or `agent-stack resume <run-id> [options] --popup`
  as the whole command; `node bin/cli.mjs` instead of `agent-stack` only in an agent-stack project.
- **Popup yes** (local) — a yes that the human gave in the popup for a popup form.
- **Yes line** (local) — one journal line `{ "type": "yes" }` that `resume` writes after a decision of a human.
- **Allowed mode** (local) — a permission mode in which guard-bash asks: `default` and `acceptEdits`; `auto` only
  after P1.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| popup form in the operator chat | guard-bash, allowed mode, interactive | popup open | AC-1, AC-2 |
| popup open | human says yes | command runs with `--popup` | AC-3, AC-4 |
| popup open | human says no | nothing changed | AC-12 |
| popup form from a role or a subagent | guard-bash | refused, no popup | AC-6 |
| popup form, mode not allowed or autonomous | guard-bash | refused, terminal command named | AC-7, AC-8 |
| `--popup` call | program, run variable set or no `CLAUDECODE` | refused, nothing written | AC-10 |
| popup resume, rule files changed | program, list does not match | refused, exact command printed | AC-5 |

## Contract

- `agent-stack accept <run-id> --popup`: no `Type yes:`, no terminal needed. Refused unless `CLAUDECODE` is set.
- `agent-stack resume <run-id> [--comment …] [--allow-test <path>]… [--accept-norm <reason>] [--more-usd <n>]
  [--rule-file <path>]… --popup`. `--rule-file` is repeatable and only valid with `--popup`.
- The acceptance mark gets `"by": "popup" | "terminal"`. A mark without `by` (before 0.7.4) is still read.
- The yes line: `{ "type": "yes", "time", "run", "by": "popup" | "terminal", "decisions": [ … ] }`. Each decision
  is one of `{ "allowTest": [paths] }`, `{ "acceptNorm": reason }`, `{ "moreUsd": n }`, `{ "ruleFiles": [paths] }`.
- guard-bash prints `{ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask",
  permissionDecisionReason } }` on stdout with exit 0, or a refusal on stderr with exit 2.

## Constraints

- **Must not:** add a dependency or a new hook file; change the settings only as the answer to Q2 says. Check:
  review, `pnpm check:deps`.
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
- **AC-2:** WHEN the operator chat runs a popup form of `resume`, THE SYSTEM (guard-bash) SHALL answer `ask` with a reason that names the run id and, for each option given, what the yes allows: each `--allow-test` path ("may change this old test"), the `--accept-norm` reason ("the norms that `.claude/bin/health` finds broken now are accepted on this branch"), the `--more-usd` amount ("adds $n to the money limit"), each `--rule-file` path ("goes on with this changed rule file").
- **AC-3:** WHEN `accept <run-id> --popup` runs with `CLAUDECODE` set and no run variable, THE SYSTEM SHALL write the acceptance mark with `"by": "popup"` without asking `Type yes:` and without a terminal; WHEN `accept` runs in a terminal (`Type yes:` or `--yes`), THE SYSTEM SHALL write `"by": "terminal"`.
- **AC-4:** WHEN `resume … --popup` runs with `CLAUDECODE` set and no run variable, THE SYSTEM SHALL write the decisions as a terminal resume does and add one yes line with `"by": "popup"` and each decision; a terminal resume with a decision SHALL add the same line with `"by": "terminal"`; a resume with no decision SHALL add no yes line.

### Unhappy path

- **AC-5:** IF a popup resume finds changed rule files, and the `--rule-file` paths are not exactly that set, THEN THE SYSTEM SHALL refuse, write nothing, and print the exact command with one `--rule-file` per changed file; with exactly that set it SHALL go on (partner of AC-4).
- **AC-6:** IF the hook input has `agent_id`, or `AGENT_STACK_RUN` or `AGENT_STACK_OWNER` is set, THEN guard-bash SHALL refuse a popup form with exit 2 and the old line "only a human runs this, in their own terminal", without `--popup` in the text (partner of AC-1, AC-2).
- **AC-7:** IF `permission_mode` in the hook input is missing or not an allowed mode (`bypassPermissions`, `dontAsk`, an unknown word), THEN guard-bash SHALL refuse a popup form with exit 2 and a line that names the mode and the command without `--popup` for a terminal (partner of AC-1, AC-2).
- **AC-8:** IF `gates.json` → `mode` is `autonomous`, THEN guard-bash SHALL refuse a popup form with exit 2 and a line that names the command for a terminal and NEEDS HUMAN DECISION (partner of AC-1, AC-2).
- **AC-9:** IF the operator chat runs `accept` or a `resume` with `--allow-test`, `--accept-norm` or `--more-usd` without `--popup`, THEN guard-bash SHALL refuse with exit 2 and the old line, and add "or, in the operator chat, add --popup to the same command" (partner of AC-1, AC-2).
- **AC-10:** IF a `--popup` call runs with `AGENT_STACK_RUN` or `AGENT_STACK_OWNER` set, or without `CLAUDECODE`, THEN THE SYSTEM SHALL refuse with exit 1 and write no mark, no decision file and no journal line; the line for no `CLAUDECODE` says that `--popup` is for the operator chat (partner of AC-3, AC-4).
- **AC-11:** IF `CLAUDECODE` is set and `--popup` is not given, THEN `accept` and `resume` SHALL refuse as today, and the refusal line for `CLAUDECODE` (only for it) SHALL add "or, in the operator chat, add --popup to the same command".

### Edge cases

- **AC-12:** WHEN guard-bash answers `ask`, THE SYSTEM SHALL leave `.agents/accepted/` and `.claude/tmp/workflow-runs/` byte for byte as they were, so a no in the popup changes nothing of ours.
- **AC-13:** IF a popup form is not the whole command (any `;`, `&&`, `||`, `|`, newline, `$(…)`, backtick, redirect, or a prefix such as `env` or `bash -c`), or `init`, `generate`, `update` or `sync` carries `--popup`, THEN guard-bash SHALL refuse with exit 2.
- **AC-14:** IF the run id of a popup `accept` is not of the form `r-<yyyymmdd>-<hhmmss>`, or its journal is missing, cannot be read, or its last answer is not `done`, THEN guard-bash SHALL refuse with exit 2 and name the reason; no popup opens.
- **AC-15:** WHEN the popup reason is built, THE SYSTEM SHALL cut each text of the human (a path, the norm reason) to 120 characters with `…`, list at most 10 paths of a kind and then "and N more", and keep the whole reason at most 600 characters.

## Non-functional requirements

- guard-bash takes at most 300 ms more for a popup form than for a refusal, on the Mac of the Owner (median of 20
  calls).
- No new process per word of the command: the popup check reads the command once and the journal once.

## Out of scope

- The stronger form with buttons (Q1), unless the Owner picks it.
- How the popup command leaves the sandbox (Q2): a change of the sandbox block comes after P3, in this story or the
  next, as the Owner says.
- The list of files of a run in the popup of `accept`: the operator shows the card (`.claude/tmp/workflow-runs/`).
- A popup for `init`, `generate`, `update`, `sync`, push or merge.
- A push message or another channel to the phone.

**Stays as it is:** the terminal way of all five decisions; the refusal for a role and a subagent; the plain resume in
the chat; the closed `.agents/accepted/` and run folder; the release check with `accept --yes`.

## Old tests

Read: every test that calls `accept`, `resume`, `notAHuman` or `ownTerminal`, or sets `CLAUDECODE` or `tty: false`.

- **Changes:** `tests/runner/accept.test.ts` → "B1: inside Claude Code (CLAUDECODE in the environment) it says where
  to run it, and writes nothing". It expects the exact line; AC-11 adds the popup words to it.
- **Stay as they are** (they check with `toContain`, or a form this story does not touch):
  `tests/guards/human.test.ts`; `tests/hooks/resume-guard.test.ts` (each "blocks" form has no `--popup`; "says what
  these options are" keeps "Ask the human to run:"); `tests/hooks/accepted-guard.test.ts`;
  `tests/hooks/guard-commands.test.ts`; `tests/hooks/mutate-option-value.test.ts`; `tests/runner/accept-fixes.test.ts`;
  `tests/runner/resume-checks.test.ts`; `tests/runner/resume-trust.test.ts`; `tests/runner/limit1-resume.test.ts`;
  `tests/runner/resume-marks.test.ts`; `tests/runner/resume-rule-marks.test.ts`; `tests/runner/local-settings.test.ts`;
  `tests/guards/accepted-norms-read.test.ts`; `tests/runner/code-is-no-human-built.test.ts`;
  `tests/eval/release-check.test.ts`; `tests/runner/sandbox-refusal.test.ts`.

## How to verify

```bash
pnpm test -- -t "approve1 AC-"
pnpm test
pnpm typecheck
```

The live part (P1–P4 and one popup yes from the phone) is checked by the operator, with the Owner, on the Mac and the
phone. The report names the host, the Node version, and what was not checked.

## Documents

- `docs/GLOSSARY.md`: **Acceptance mark** — written after a yes in a terminal or a popup yes, with `by`. **Run modes** —
  the runner keeps the five decisions for a human, in a terminal or in a popup; at night the operator opens no popup
  unless the human said that they are near. New entries **Popup yes** and **Yes line**.
- `README.md`: the `--popup` form of `accept` and `resume`, `--rule-file`, what the popup shows, where it is refused.
- `CHANGELOG.md`: the 0.7.4 entry for the popup yes, and that `--more-usd` without `--popup` is now refused by
  guard-bash too.
- `docs/roadmap.md`: the item "The yes of the human in Claude Code" names `approve1`.
- `docs/adr/0022-<name>.md`: the answer of the Owner to Q1, with the rejected form.

## Open questions

- **Q1. Popup or buttons?** Popup (this spec): guard-bash answers `ask`; the program trusts `--popup` with
  `CLAUDECODE`. Cost: small, one hook and two commands. Weak: a form the hook does not see (xargs, a variable, a
  script) can pass, unless the sandbox stops it (Q2). Buttons: the operator asks a question with buttons; a hook reads
  the answer and writes a one-time permission into `.agents/accepted/`; the command goes on only with it. Strong: a
  hidden form finds no permission, because the chat cannot write there. Cost: two more hooks, a permission format, its
  one-time use, and probe P2; and the operator writes the question text, so a hook must check it. **Recommendation:
  popup**, if P3 shows that only the exact popup form leaves the sandbox, so the sandbox is the second lock; buttons,
  if it does not.
- **Q2. How does the popup command write outside the sandbox?** By reading the code it cannot write inside it (P3).
  **Recommendation:** `sandbox.excludedCommands` with the popup forms only, written by `generate` and `update`, if P3
  shows this matches nothing wider. If P3 shows no narrow way, the popup yes cannot work, and the story stops before
  its plan.

## Changes
