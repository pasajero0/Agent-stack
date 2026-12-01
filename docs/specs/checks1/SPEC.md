---
stage: checks1
---

# Harness checks: skill-file test, run environment, portability skill, run modes

## Purpose

Four small checks of the harness in one stage (roadmap 0.6.5, items 1–4).

Over budget: about 205 lines; the ten grill decisions, the human's later decisions, four parts and the test-fixture constraints need their own lines (the human allowed it).

1. A test checks the shipped skill and agent files under `templates/claude/` (names, sizes, frontmatter, links).
   Today nothing checks them; a broken frontmatter is found only when Claude Code ignores the file.
2. The run file records the run environment, so a run can be compared across machines. Today it has none.
3. A new skill `portability` is the one place for the macOS/Linux rules. Today the same list is in
   `templates/claude/agents/implementer.md:28-37` and `code-reviewer.md:73-82` (cause `rule-in-two-places`).
4. The `drive` skill names the run mode at the start of a run. Today it knows only the HITL marker
   (`drive/SKILL.md:28-34`). The glossary gets the word **Owner**.

What exists: `loadSkillRules` (`src/run/prompts.ts:55-65`) loads a skill body with a `need` check;
`implementPrompt` and `reviewPrompt` (`prompts.ts:227-324`) load only their agent. `toRunFile`
(`src/run/run-file.ts:218-267`) reads optional fields. `toolVersion()` (`src/claude/update-plan.ts:202`) gives the
agent-stack version.

## Decisions

No ADR. The human decided these in the grill (2026-12-01):
- **This stage only names the mode.** Drive rule 2 gets one sentence: "In human on the loop, the Owner chose this
  mode at the start; the operator still never merges, pushes or opens a PR." Which gates the operator may close
  alone is a separate backlog item.
- **The Owner picks the mode** when they start `/drive`; human in the loop is the default. The operator never
  switches mode on its own; only the Owner's words switch it.
- **The mode is its own line** right before the first status line. Both HITL forms stay byte-for-byte the same.
- **Owner only where the role is the Owner's** (push, merge, tag, editing `gates.json`, intent and policy).
  "The human" stays where it means whoever answers a gate.
- **A quoted frontmatter value must end with its own quote.** `spec/SKILL.md` is not edited: its line 3 is
  already one fully quoted value.

The human decided these after the first draft (2026-12-01):
- **`startRun` checks the portability skill before the first step**, next to `requireHarness`, before the run
  folder and the lock. It stops with the same update hint, so no paid step runs on an old harness. The harness
  floor stays 0.6.0 (`HARNESS_FLOOR`). The start check uses `loadSkillRules` with the m2 `need`, so an old copy
  without the heading also stops at the start (author's addition: one check, the same two messages as AC-7).
- **The agent loads first, then the skill.** A missing or old agent still gives the agent error it gives today.
- **The mode rule is a new drive rule 6**, apart from rule 5: the mode line says which mode the run is in, not
  whether the human is needed now.
- **The glossary sentence "The operator chat closes the gates." stays as it is.** Its conflict with drive rule 2
  is the backlog item.
- **A mode switch in the middle of a run gets a new mode line.** When the Owner's words switch the mode, the
  operator writes the new `Run mode: …` line before its next status line.
- **The skill table keeps only what a machine showed.** The operator checked macOS 27.2.1 on 01/12: `sed -i
  's/a/b/' f` fails without a suffix; `stat -c` and `date -d` give "illegal option"; the file system is
  case-insensitive; `readlink -f` works. So `readlink -f` is not in the table.

### Minor decisions

- m1: A deployed harness with no portability skill stops implement and review with `skill not found … (run <cmd> update)`, exit 1. A new run stops earlier, at the start (Decisions); the call-time check stays for a resumed run.
- m2: The driver loads the skill with `loadSkillRules` and `need` = the heading `## Known differences`; an old copy without it stops the run.
- m3: The helper is `src/run/env.ts`, `runEnv()` → `RunEnv`; it uses `os.platform()`, `os.release()`, `process.version`, `toolVersion()`. Evals do not change now.
- m4: The claude binary is `AGENT_STACK_CLAUDE`, else `claude`; `execFileSync`, timeout 5000 ms, `SIGKILL`. The field is the first stdout line, trimmed. Not `provider.ts` `detect()`.
- m5: `startRun` writes `env` once. A resume keeps it and does not overwrite it.
- m6: No `env` → the run file is valid; a malformed `env` → `Malformed(env)`.
- m7: The test reads the raw files under `templates/claude`, lives in `tests/claude/skill-files.test.ts`, and parses the frontmatter itself; no YAML dependency.
- m8: The link check skips URL schemes, `#` anchors, code spans and fenced blocks; it removes a `#fragment` and resolves from the SKILL.md folder.
- m9: The code-reviewer pointer keeps the severity (text in AC-5).
- m10: The skill cites #53, #54, #66, #86 (checked in `docs/defects.md`: rows 53, 54, 66, 86 exist). The glossary gets "Run environment"; not the skill name.

## Terms

- **Owner** — see `docs/GLOSSARY.md` (added in this change).
- **Run environment** — see `docs/GLOSSARY.md` (added in this change).
- **Run modes** — see `docs/GLOSSARY.md`.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| run file: no `env` | `startRun` writes the run file | `env` set (`claude` a string or null) | AC-3, AC-4 |
| `env` set | resume | `env` unchanged | AC-3 |
| old run file: no `env` | resume | still no `env`; valid | AC-4 |
| operator chat: no mode line | the Owner starts `/drive` and names a mode | that mode line, then the first status line | AC-6 |
| operator chat: no mode line | the Owner starts `/drive` and names no mode | `Run mode: human in the loop …` | AC-8 |
| a mode | anything but the Owner's words | the same mode | AC-8 |
| a mode | the Owner's words switch it in the middle of a run | a new mode line before the next status line | AC-6 |

## Contract

```ts
// src/run/env.ts
export interface RunEnv { platform: string; release: string; node: string; agentStack: string; claude: string | null }
export function runEnv(extra?: Record<string, string>, timeoutMs?: number): RunEnv; // timeoutMs default 5000
// src/run/types.ts — RunFile
env?: RunEnv; // optional, like cleanups
```

`extra` is the engine's extra environment (`EngineOptions.env`); `AGENT_STACK_CLAUDE` is read from it first, then
from `process.env`. Example: `{ "platform": "darwin", "release": "27.2.0", "node": "v22.11.0", "agentStack":
"0.6.5", "claude": "2.1.0 (Claude Code)" }`.

Prompts: right after the `loadAgent(…)` body and its empty line, before the `dataNotice(…)` line,
`implementPrompt` and `reviewPrompt` add the line `Portability rules (.claude/skills/portability/SKILL.md):`, an
empty line, the skill body and an empty line. `loadAgent` runs before `loadSkillRules`.

Drive skill, the mode line: `Run mode: human in the loop (docs/GLOSSARY.md → Run modes)` or
`Run mode: human on the loop (docs/GLOSSARY.md → Run modes)`.

## Constraints

- **Must not:** add a dependency (no YAML parser); change `scripts/eval*` or the evals result; change
  `HARNESS_FLOOR`; change the two HITL forms; edit `templates/claude/skills/spec/SKILL.md`; change the glossary
  sentence "The operator chat closes the gates.". Check: review, `git diff
  --stat`, `tests/docs/hitl-docs.test.ts` stays green unchanged.
- **Must keep:** an old run file without `env` reads as before (v04 run-file contract). Existing test assertions
  stay. The fixture helpers in `tests/run/prompts.test.ts`, `prompts-data-tags.test.ts` and `q1-test-file.test.ts`
  get the shipped portability skill, because the prompts now need it; this adds a fixture and weakens nothing.
  `tests/run/fake-claude.mjs` (run directly through its shebang, as `callClaude` runs it with `execa(bin, …)`)
  answers `--version` with `fake-claude 0.0.0` and exit 0 at its start, before it reads stdin, writes
  `FAKE_CLAUDE_LOG` or reads its script: no response is taken, the counter and the log do not change, so scripted
  engine tests keep their order. The `--version` child gets `{ ...process.env, ...extra }`, as `callClaude` merges
  it (`src/run/claude.ts:328`). Check: review, `pnpm test`; the
  AC-3 engine test asserts `claude: "fake-claude 0.0.0"`.
- **When goals conflict:** a run that goes on > a complete env record > speed of the start.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `pnpm test` runs, THE SYSTEM SHALL check every `templates/claude/skills/*/SKILL.md` and every
  `templates/claude/agents/*.md`, and pass on the files of this change:
  - a skill folder name matches `^[a-z0-9]+(-[a-z0-9]+)*$`;
  - the file has a frontmatter with a non-empty `description` of at most 1024 characters; the file has at most
    500 lines and at most 17500 characters;
  - an agent's `name` equals its file name without `.md`;
  - each frontmatter line is `<key>: <value>`; no key repeats; an unquoted value has no `": "` and does not start
    with one of `` -?:,[]{}#&*!|>%@` ``; a value that starts with `"` or `'` ends with the same quote;
  - each relative markdown link in a SKILL.md points to an existing file (rules of m8). Other files of a skill
    folder are not checked.
- **AC-3:** WHEN a run starts, THE SYSTEM SHALL write `env` (Contract) into `run.json` with the values of
  `os.platform()`, `os.release()`, `process.version`, `toolVersion()` and the first line of `claude --version`.
  - A resume keeps the `env` from the start unchanged.
- **AC-5:** WHEN the driver builds an implement or a review prompt, THE SYSTEM SHALL put the body of
  `.claude/skills/portability/SKILL.md` into it, after the agent rules and before the task data. The skill:
  - has the sections `## When to use` (paths, temp folders, processes, shell commands, `tar`, `sed`, file
    watchers, Node version), `## Known differences` (a table: temp folder, `tar`, `mktemp`, sandbox tools, `ps -E`,
    `sed -i`, `stat`/`date`, file name case), `## Check the diff` and `## Rules`. Each table row names its source:
    the defect row that saw it (#53, #54, #66, #86, or the `tar` part of #86), or, for `sed -i`, `stat`/`date` and
    file name case, `macOS checked 01/12; Linux side not checked on a machine`. No row and no check names
    `readlink`;
  - holds the sentence `A mock never proves another OS.`;
  - is the only place of the macOS/Linux list: `implementer.md` rule 6 (today lines 28-37, opened by
    `6. **macOS and Linux differ.**`, the last numbered rule) becomes one line, `6. **macOS and Linux
    differ.** Code and tests must work on both: follow the portability skill (.claude/skills/portability/SKILL.md).`;
    `code-reviewer.md` has one line, `- macOS and Linux differ: check the diff with the portability skill
    (.claude/skills/portability/SKILL.md); a hit is a **warning** unless the code handles both.`; neither agent
    holds `bsdtar` or `sed -i ''`; `README.md:88` lists `portability`.
- **AC-6:** WHEN the Owner starts `/drive` and names a mode, THE SYSTEM SHALL have
  `templates/claude/skills/drive/SKILL.md` rule 6 tell the operator to write that mode line (Contract) right before
  the first status line of the run, and `docs/GLOSSARY.md` hold the new words:
  - WHEN the Owner's words switch the mode in the middle of a run, rule 6 tells the operator to write the new mode
    line before its next status line;
  - the skill names human in the loop (the human answers the gates) and human on the loop, points to
    `docs/GLOSSARY.md → Run modes`, and holds neither `semi-autonomous` nor `fully autonomous`; rule 2 has the
    sentence from Decisions;
  - the glossary has `**Owner**` and `**Run environment**` entries; "the human's" push and merge (Ideas), the
    policy and the merge in Run modes, and who sets the Emergency exit say "the Owner"; HITL and Gate keep "the human".

### Unhappy path

- **AC-2:** IF a file breaks a rule of AC-1, THEN THE SYSTEM SHALL fail the test with a message that names the
  file and the rule (partner of AC-1). The test proves it by running its check on one bad sample per rule.
- **AC-4:** IF `claude --version` exits non-zero, runs longer than the timeout, is not found, or prints nothing,
  THEN THE SYSTEM SHALL write `claude: null` and go on with the run (partner of AC-3).
  - IF `run.json` has no `env`, THEN `toRunFile` reads it as valid and without `env`; IF `env` is not an object,
    or a field has the wrong type, THEN it throws `Malformed(env)`.
- **AC-7:** IF `.claude/skills/portability/SKILL.md` is missing, THEN `startRun`, and implement and review of a
  resumed run, SHALL stop with exit 1 and `skill not found: <file> (run <cmd> update)`; IF it has no
  `## Known differences` heading, THEN they SHALL stop with `skill <file> is out of date: no "## Known differences"
  section (run <cmd> update --force, or add it)` (partner of AC-5).
  - `startRun` stops before the run folder and the lock exist: no `run.json`, no lock, no claude call.
  - A missing agent still gives `agent not found` first in implement and review.
- **AC-8:** IF the Owner names no mode, THEN the drive skill SHALL tell the operator to write `Run mode: human in
  the loop …`; IF the Owner's words do not switch the mode, THEN the operator SHALL keep it (partner of AC-6). The
  test checks the skill says the default and that the operator never switches mode on its own.

## Non-functional requirements

- The env record adds at most 5 s to the start of a run (the `claude --version` timeout).
- The skill-file test runs in under 2 s on the 13 shipped files.

## Out of scope

- The evals result using `runEnv()`; `run --status`, `--stats` and the metrics tables showing `env`.
- Which gates the operator may close alone in human on the loop (backlog).
- Raising `HARNESS_FLOOR`; a check of links in non-SKILL.md files of a skill folder.
- The operator's memory note `mac-linux-differences` (outside the repo).
- Not checked here: the Linux side of the `sed -i`, `stat`/`date` and file name case rows on a machine; the skill
  says so in each such row. The tests of this stage run on Linux in CI (`.github/workflows/ci.yml:24`, `ubuntu-latest`).

## How to verify

```bash
pnpm test -- -t "checks1 AC-"
pnpm test
pnpm typecheck
.claude/bin/trace --terms checks1
```

## Changes
