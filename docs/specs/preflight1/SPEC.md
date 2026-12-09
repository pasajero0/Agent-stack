---
stage: preflight1
---

# Preflight items as data in gates.json

## Purpose

Goal (the task, verbatim): "the preflight items are data in .claude/gates.json, not code, so the Owner adds or
removes an item with one line."

What exists today (commit a5b40cf):
- `scripts/preflight.mjs:65-85` hard-codes ten items: release version, typecheck, build, test:fast,
  defects --check, commitlint, test:slow, and on a `release/<version>` branch CHANGELOG.md heading, retro and
  evals row. The last three are JS functions in the same file (`:32-49`).
- It prints one line per item (`ok      <name>` or `failed  <name>: <reason>`) and a summary, and exits 1 on any
  failure and 2 on an unknown option (`:51-100`). Commitlint uses the fixed range `main..HEAD` (`:74`).
- `pnpm preflight` is this repo's tool only; it is not shipped (`CHANGELOG.md:5`).

After this stage, the Owner edits `.claude/gates.json → preflight` to add or remove an item. The script only runs
that list.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0008](../../adr/0008-flat-gates-json-with-schema.md) | 2026-11-30 | `preflight` is one more top-level key, and the schema describes it |

The human decided in the grill (2026-12-08):
- **No default list in the harness.** `generate` and `update` write no `preflight` key; no runner is shipped. The
  schema describes the key. A shipped runner with a default list is a later stage.
- **The Owner pastes this repo's list.** guard-file blocks the agent from `.claude/gates.json`
  (`.claude/hooks/guard-file.sh:42`), and `/.claude/` is not in git (`.gitignore:10`). The exact list is in
  Contract below. Until the Owner pastes it, `pnpm preflight` says "no items" and exits 0. A test checks that
  the pasted list is valid (AC-12), not that it equals the spec's list.
- **Commands run through `sh -c`**, so `&&`, `test -f` and `$(...)` work, and a value from git never runs as code.
- **`{base}` is a placeholder** filled from `baseBranch`, so no `main` is hard-coded in code or data.
- **One script for the release checks**, `scripts/release-items.mjs`, keeps today's reason texts.

### Minor decisions

- m1: item shape `{name, command, scope?: "all"|"release", slow?: boolean}`; a missing scope means `all`.
- m2: a bad `preflight` value prints one line that names the item and exits 2 before any item runs.
- m3: `preflight: []` acts like a missing key: "preflight: no items in .claude/gates.json", exit 0.
- m4: off a release branch, release items print no line; the summary says "N skipped (not a release branch)".
- m5: a `scope: all` item with `{version}` off a release branch fails with "{version} needs a release/<version>
  branch" and does not run.
- m6: with `--skip-slow`, the summary names every skipped slow item: "; skipped (--skip-slow): test:slow".
- m7: "running <name>" comes before each item, the ok or failed line after it: two lines per item.
- m8: the release version item is `node scripts/release-version-check.mjs {branch}`, the script CI runs. CI is
  unchanged.
- m9: no timeout per item; items run one after another from the repo root. Ctrl-C works as Node gives it (Out of
  scope).
- m10: "preflight item", "scope" and "slow flag" are `(local)`; docs/GLOSSARY.md does not change.

Author decision after review (the human confirms it at spec approval): the grill said "shell-quote every
substituted value". The spec passes each value as a shell argument behind `"$1"` instead of pasting it in single
quotes. Reason: pasted single quotes let a branch such as `$(id)` run when the Owner writes `"{branch}"`; an
argument is never parsed. The grill's goal holds: `x;rm -rf .`-style names stay one argument (AC-3).

## Terms

- **Owner** — the human whose repository it is (docs/GLOSSARY.md).
- **Preflight item** (local): one entry of `gates.json → preflight`: a name, a command, an optional scope and an
  optional slow flag.
- **Scope** (local): where a preflight item runs: `all` (every branch, the default) or `release` (only on a
  release branch).
- **Slow flag** (local): `slow: true` on a preflight item; `--skip-slow` skips such an item.
- **Release check** (local): one of the three checks of `scripts/release-items.mjs`: `changelog`, `retro`, `evals`.
- **Release branch** (local): a branch whose whole name matches `release/<X.Y.Z>`, digits only; `<X.Y.Z>` is the
  version.
- **Placeholder** (local): `{branch}`, `{version}` or `{base}` in a command; the script replaces it with a quoted
  shell parameter (`"$1"`, `"$2"`, `"$3"`) and passes the value as an argument.
- **Item state** (local): where one preflight item is in a run: listed, skipped, running, ok or failed.

## Model and state transitions

One preflight item in one run. The script checks the rows from the top; the first row that matches wins.

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| listed | scope `release`, not a release branch | skipped, no line | AC-6 |
| listed | slow flag and `--skip-slow` | skipped, no line | AC-7 |
| listed | a placeholder it uses has no value | failed, not run | AC-4 |
| listed | every placeholder it uses has a value | running | AC-1 |
| running | command exits 0 | ok | AC-1 |
| running | command exits non-zero or cannot start | failed | AC-2 |

## Contract

**Item shape** (`.claude/gates.json → preflight`, an array):

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | non-empty string, unique in the list | yes | the name on the output lines |
| `command` | non-empty string | yes | run as `sh -c <command>` after substitution |
| `scope` | `"all"` or `"release"` | no, default `"all"` | where the item runs |
| `slow` | boolean | no, default `false` | `--skip-slow` skips the item |

Fields not in this table are ignored.

**Placeholders.** The script never pastes a value into the command text. It replaces `{branch}`, `{version}` and
`{base}` with the quoted shell parameters `"$1"`, `"$2"` and `"$3"`, and passes the values as arguments:
`run("sh", ["-c", <command>, "sh", <branch>, <version>, <base>])` (an empty string for a value the item does not
use). The shell never parses a value, so no position of a placeholder (bare, inside `"…"` or inside `'…'`) lets a
branch name run code. Inside `'…'` the item gets the text `"$1"`, not the value; the Owner writes placeholders bare.
- `{branch}` — the trimmed output of `git rev-parse --abbrev-ref HEAD` when git exits 0. On a detached HEAD this is `HEAD`,
  which is not a release branch. When git exits non-zero, `{branch}` has no value.
- `{version}` — `<X.Y.Z>` of a release branch.
- `{base}` — the trimmed output of `git merge-base origin/<baseBranch> HEAD`; if that git call fails,
  `<baseBranch>`. `baseBranch` comes from the same gates.json, default `main`. The script calls `git merge-base`
  only when an item that is not skipped uses `{base}`.

**Output.** For each item that is not skipped: `running <name>`, then `ok      <name>` or `failed  <name>: <reason>`. If the
command uses `{base}`, `<name>` on the ok or failed line is followed by ` (base <b>)`; `<b>` is the first 7
characters of the merge-base commit, or `<baseBranch>` when the script fell back to it. The reason is as today:
`exit <code>: <line>` or `did not run: <line>`, where `<line>` is picked by `reasonOf` (`scripts/preflight.mjs:14-23`).
The summary is `preflight: <ok> ok, <failed> failed`, then `; <n> skipped (not a release branch)` if n > 0, then
`; skipped (--skip-slow): <name>, <name>` if any slow item was skipped. An item with `scope: release` and
`slow: true` off a release branch counts only as `not a release branch`: the scope skip comes first.

**Exit codes:** 0 every item that was not skipped is ok, or there are no items (gates.json missing included); 1 any
item failed (AC-2 or AC-4); 2 unknown option, a gates.json that exists but cannot be read or parsed, or a bad value
(AC-9).

**Check order** before any item runs; the first check that fails decides: options → read and parse gates.json
(missing file: AC-8) → the file is an object → `baseBranch` → `preflight` missing or `[]` (AC-8) → `preflight` is
a list → each item in list order, each field in the order of AC-9. So `{"baseBranch": 5}` with no `preflight` exits
2, and a file that is `[]` exits 2.

**Code interface** (tests use it): `preflight({ root, argv, run, log })` stays exported. It reads
`<root>/.claude/gates.json`. It calls `run("sh", ["-c", <command>, "sh", <branch>, <version>, <base>])` for an item
and `run("git", [...])` for the branch and the merge base. A second export, `validateConfig(parsed)`, returns
null or the AC-9 line for a parsed gates.json; `preflight` and the AC-12 test both use it.

**Release checks:** `node scripts/release-items.mjs <changelog|retro|evals> <version>`, run from the repo root.
Exit 0 when the check passes; 1 with the reason on one line; 2 with a usage line on a bad subcommand or a version
that is not `X.Y.Z`.

**This repo's list** — the starting list; the Owner pastes it into `.claude/gates.json` as the key `preflight`.
After that, gates.json is the only source: the Owner edits it there, not here.

```json
[
  { "name": "release version", "command": "node scripts/release-version-check.mjs {branch}" },
  { "name": "typecheck", "command": "pnpm typecheck" },
  { "name": "build", "command": "pnpm build" },
  { "name": "test:fast", "command": "pnpm test:fast" },
  { "name": "defects --check", "command": "pnpm defects --check" },
  { "name": "commitlint", "command": "pnpm exec commitlint --from {base} --to HEAD" },
  { "name": "test:slow", "command": "pnpm test:slow", "slow": true },
  { "name": "CHANGELOG.md heading", "command": "node scripts/release-items.mjs changelog {version}", "scope": "release" },
  { "name": "retro", "command": "node scripts/release-items.mjs retro {version}", "scope": "release" },
  { "name": "evals row", "command": "node scripts/release-items.mjs evals {version}", "scope": "release" }
]
```

## Constraints

- **Must not:** add a dependency; change `src/` (the generator, `update`, `GatesConfig`); write a `preflight` key
  from `generate` or `update`; change `.github/workflows/ci.yml`; push. Check: `git diff --stat origin/main...HEAD`
  shows none of `src/`, `pnpm-lock.yaml`, `.github/`; guard-bash blocks `git push` for the agent, and a
  push of `release/<name>` goes to the human's permission ask (`.claude/hooks/guard-bash.sh:10-16`).
- **Must keep:** `package.json → scripts.preflight` is `node scripts/preflight.mjs`; the line formats and exit codes
  in Contract; the commitlint reason "input: …; <rule>". Check: `tests/scripts/preflight.test.ts`.
- **Must keep:** the schema test that schema keys are exactly the keys the generator writes or the code reads
  (`tests/claude/q1-gates-schema.test.ts` Q1 AC-4). Its `readKeys` learns to find `preflight` in
  `scripts/preflight.mjs`; it does not get a bare exception. Check: review of that diff.
- **When goals conflict:** a safe command (no shell injection from a branch name) > the same output as today >
  fewer lines of code.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `pnpm preflight` runs and `.claude/gates.json → preflight` is a valid non-empty list, THE SYSTEM
  SHALL run each item in list order with `sh -c` from the repo root, print `running <name>` before it and its ok or
  failed line after it, print the summary, and exit 0 when every item that was not skipped is ok.
- **AC-3:** WHEN a command holds `{branch}`, `{version}` or `{base}`, THE SYSTEM SHALL replace it with `"$1"`, `"$2"`
  or `"$3"` and pass the values as arguments after `sh`, so that the value reaches the command as one argument and
  the shell never parses it. A bare placeholder gives one argument; inside `"…"` the value is split and globbed,
  which branch names and commit hashes survive (git forbids spaces, `*`, `?` and `[` in them).
  - Branch `x;$(id)` gives `run("sh", ["-c", "node scripts/release-version-check.mjs \"$1\"", "sh", "x;$(id)", "", ""])`.
  - Real run: an item `printf %s {branch} > out` on branch `x;$(id)'"` writes exactly `x;$(id)'"`; the same with
    `"{branch}"` in the command.
- **AC-5:** WHEN a command holds `{base}`, THE SYSTEM SHALL use `git merge-base origin/<baseBranch> HEAD`, and name
  the base on the item line: `ok      commitlint (base 1a2b3c4)`.
  - IF that git call fails, THEN THE SYSTEM SHALL use `<baseBranch>` itself and print `(base main)`.
  - IF gates.json has no `baseBranch`, THEN THE SYSTEM SHALL use `main`.
- **AC-6:** WHILE the branch is a release branch, THE SYSTEM SHALL run items with scope `release`; WHILE it is not,
  THE SYSTEM SHALL skip them, print no line for them, and add `; <n> skipped (not a release branch)` to the summary.
  - A branch that git cannot name (`git rev-parse` exits non-zero) and a detached HEAD (`HEAD`) count as not a
    release branch.
- **AC-7:** WHERE `--skip-slow` is given, THE SYSTEM SHALL skip every item with `slow: true`, print no line for it,
  and add `; skipped (--skip-slow): <names, comma-separated>` to the summary. Without the option, slow items run.
- **AC-10:** WHEN `node scripts/release-items.mjs <changelog|retro|evals> <version>` runs from the repo root and the
  check passes, THE SYSTEM SHALL exit 0. The checks: `CHANGELOG.md` has a line that matches
  `^## +<version>(?![\w.-])` (as today, `scripts/preflight.mjs:34`): `## 1.2.3 — Title` and `## 1.2.3 (unreleased)`
  pass, `## 1.2.30` does not; `docs/retro/<version>.md` exists; `docs/metrics/evals.csv` has a row whose
  `release` column is the version (CRLF line ends work).
- **AC-12:** IF this repo's `.claude/gates.json` has a `preflight` key, THEN THE SYSTEM SHALL accept it with the
  same validation as AC-9, and each `node scripts/<file>` in its commands SHALL name a file that exists.
  - The test checks only this. It never compares the list with the list in this spec, so the Owner adds or
    removes an item with one line and no spec edit.
  - IF the key is missing (for example in CI, where `/.claude/` is not in git), THEN the test passes with nothing
    to check.
  - The test is `AC-12` in `tests/scripts/preflight.test.ts`; it calls the script's exported validation.
- **AC-13:** THE SYSTEM SHALL describe `preflight` in `templates/claude/gates.schema.json`: an array of items with
  `name` and `command` required, `scope` enum `all`/`release` with default `all`, `slow` boolean with default
  `false`, extra item fields allowed, `x-group` "commands and checks", and a description that contains the words
  `the harness does not run` (the test asserts that text).
  - The README settings tables have a `preflight` row with that description (Q1 AC-5).
  - `generate` output has no `preflight` key in `.claude/gates.json` (a `preflight1 AC-13` case in
    `tests/claude/q1-gates-schema.test.ts`).
  - The `baseBranch` description also says it gives the base of `{base}` in preflight.

### Unhappy path

- **AC-2:** IF an item's command exits non-zero or cannot start, THEN THE SYSTEM SHALL print
  `failed  <name>: <reason>`, run the remaining items, count it in the summary and exit 1 (partner of AC-1).
  - commitlint output gives `failed  commitlint (base …): exit 1: input: bad message; subject may not be empty
    [subject-empty]`.
  - A missing program gives `exit 127: …not found` from `sh`, not `did not run`.
- **AC-4:** IF an item that AC-6 and AC-7 did not skip uses a placeholder that has no value, THEN THE SYSTEM SHALL
  not run it, print `running <name>` and a failed line, count it and exit 1 (partner of AC-3).
  - `{version}` off a release branch: `failed  <name>: {version} needs a release/<version> branch`.
  - `{branch}` when `git rev-parse` exits non-zero: `failed  <name>: no branch name: <reason>`.
  - A `scope: release` item with `{version}` off a release branch is skipped (AC-6), not failed.
- **AC-8:** IF `.claude/gates.json` does not exist, has no `preflight` key, or has `preflight: []`, THEN THE SYSTEM
  SHALL print `preflight: no items in .claude/gates.json`, run no item and exit 0 (partner of AC-1).
- **AC-9:** IF the options or the config are bad, THEN THE SYSTEM SHALL print one line that names the problem (plus
  the usage line for an unknown option), run no item and exit 2 (partner of AC-1 and AC-7):
  - an unknown option: `preflight: unknown option <opt>` and `usage: pnpm preflight [--skip-slow]`, as today;
  - gates.json exists but cannot be read (for example EACCES) or is not valid JSON:
    `preflight: cannot read .claude/gates.json: <message>`;
  - gates.json is valid JSON but not an object (`null`, `[]`, `"x"`):
    `preflight: .claude/gates.json must be an object`;
  - `baseBranch` is present and not a non-empty string:
    `preflight: .claude/gates.json → baseBranch must be a non-empty string`;
  - `preflight` is not an array: `preflight: .claude/gates.json → preflight must be a list`;
  - a bad item: `preflight: bad item <n> (<name>): <problem>`, where `<n>` counts from 1, `<name>` is `no name` when
    `name` is not a non-empty string, and `<problem>` is the first that applies, in this order: `not an object`, `name must be a non-empty string`,
    `command must be a non-empty string`, `scope must be "all" or "release"`, `slow must be true or false`,
    `name repeats item <m>`. For a repeated name, `<n>` is the later item and `<m>` the earlier one. Only the first
    bad item is named.
- **AC-11:** IF a release check fails, THEN `scripts/release-items.mjs` SHALL print the reason on one line and exit 1
  (partner of AC-10), with today's texts:
  - `no heading for 1.2.3`; `docs/retro/1.2.3.md does not exist`; `docs/metrics/evals.csv has no row for 1.2.3`;
    `docs/metrics/evals.csv has no release column`;
  - a missing `CHANGELOG.md` or `evals.csv` gives a reason with `ENOENT`, not a stack trace;
  - IF the subcommand is unknown or the version is not `X.Y.Z`, THEN it prints
    `usage: node scripts/release-items.mjs <changelog|retro|evals> <X.Y.Z>` and exits 2.
  - Through preflight, the item line reads `failed  retro: exit 1: docs/retro/1.2.3.md does not exist`.

### Docs and CI

- **AC-14:** THE SYSTEM SHALL describe the new form in the docs:
  - `CONTRIBUTING.md` release order step 6 says the items come from `.claude/gates.json → preflight`, names the
    three placeholders, the scope and `--skip-slow`; it no longer lists the items as built in.
  - The `CHANGELOG.md` 0.6.12 line on `pnpm preflight` says the items come from `gates.json`.
  - The test in `tests/scripts/preflight.test.ts` that `CONTRIBUTING.md` names `pnpm preflight` in the release
    order (today `:130-135`) stays and gets the id `AC-14`. It also checks that step 6 names `gates.json`,
    `{branch}`, `{version}`, `{base}`, `scope` and `--skip-slow`, and does not name `pnpm test:slow` or
    `docs/metrics/evals.csv` (today's built-in list); and that the `pnpm preflight` line in the `## 0.6.12` section of
    `CHANGELOG.md` names `gates.json`.
- **AC-15:** THE SYSTEM SHALL leave CI as it is: `.github/workflows/ci.yml` has no change in this branch, and CI
  still runs `release-version-check.mjs` and commitlint itself.

## Non-functional requirements

- With a list of 10 items whose command is `true`, `node scripts/preflight.mjs` finishes in under 2 s on the
  Owner's machine (today's items take minutes; the script must not add to that). Check: a test `NFR: 10 items in
  under 2 s` runs the script on a temp repo with the real `spawnSync` and asserts the time.
- `scripts/preflight.mjs` and `scripts/release-items.mjs` each stay under 300 lines (`slo.maxFileLines`,
  `.claude/gates.json:172`). Check: `wc -l scripts/preflight.mjs scripts/release-items.mjs`.
- The 2 s limit holds in CI too; the test uses the same limit there.

## Out of scope

- A default list from `generate` or `update`, and a shipped preflight runner for target repos (a later stage).
- This repo's `.claude/gates.schema.json` copy: `agent-stack update` refreshes it from the template.
- A timeout per item, parallel items, and output streaming: output stays captured, one line per item.
- Placeholders other than the three: any other `{word}` stays as written. A placeholder inside `'…'` or written as
  `${branch}` gives a wrong but safe command; the Owner writes placeholders bare. A command that evaluates a value
  again (`eval {branch}`, a nested `sh -c`) is the Owner's choice. A literal `$1`, `$2` or `$3` gets the value
  only when the command also uses that placeholder; otherwise it is empty.
- A `baseBranch` with spaces or glob characters, used as the `{base}` fallback inside `"…"`: it splits.
- Ctrl-C: it works as Node and `spawnSync` give it; no handler is added.
- Rejecting unknown fields in an item (a typo such as `slwo` is ignored).
- Running preflight in CI or from the driver; the allow list (ADR-0002) is not involved.

## How to verify

```bash
pnpm vitest run tests/scripts/preflight.test.ts tests/scripts/release-items.test.ts -t "AC-|NFR"
pnpm vitest run tests/claude/q1-gates-schema.test.ts   # Q1 AC-4, AC-5 and preflight1 AC-13
pnpm typecheck
git diff --stat origin/main...HEAD -- src .github pnpm-lock.yaml   # empty
```

Manual, after the Owner pastes the list: `pnpm preflight --skip-slow` on this branch prints two lines per item that
is not skipped and ends with `; skipped (--skip-slow): test:slow`.

## Changes

None yet (first version).

Over budget: 308 lines of 300 — the exact AC-9 texts, the check order and the safe-substitution rules came from review.
