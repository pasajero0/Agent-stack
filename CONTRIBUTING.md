# Contributing

How branches, commits, pull requests and tags are named. commitlint checks the commit rules (husky `commit-msg`
and CI); the rest is by hand.

## Versions

- The second number is a theme: 0.4.x is the driver, 0.5.x is security and isolation.
- Each release inside a theme raises the third number: 0.4.1, 0.4.2, … New findings stay in the open theme.
- A caret range (`^0.4.0`) installs any 0.4.x by itself. So a release that needs a manual step says so first,
  under "Upgrading from …" in `CHANGELOG.md`.

## Branches

One branch per release: `release/<version>`, from `main`. Example: `release/0.4.2`.

Do not name a branch like a tag (`v0.4.2`): git then cannot tell them apart.

A **hotfix** — an urgent fix of a released version — gets its own branch from that version's tag:
`hotfix/<next version>`, e.g. `git switch -c hotfix/0.4.4 v0.4.3`. It holds only the fix (spec change, test,
code, release commit), one PR, a merge commit, tag. Other work waits for the next release.

CI runs on every commit sent to `main`, `release/**` and `hotfix/**`, and on every pull request.

## Commits

[Conventional Commits](https://www.conventionalcommits.org): `type(scope): what changed`. The scope is required.

| Scope | For |
|---|---|
| `run` | the runner: `src/runner/`, `guards/`, `checks/`, `roles/`, `switchboard/`, `journal/`, `adapters/` |
| `hooks` | `templates/claude/hooks/` |
| `harness` | the rest of the deployed harness: skills, agents, `bin/`, settings |
| `cli` | commands, detect, mcp, usage: `src/commands/`, `src/detect/`, `src/mcp/`, `src/usage/`, `src/claude/` |
| `ci`, `deps` | CI workflows; dependency bumps |
| `release` | the version bump and the release title |
| `readme`, `changelog`, `glossary`, `adr`, `contributing` | that document |
| `<spec>-<version>` | a spec change, before the code: `docs(driverout1-0.7.3): …` |
| `<stage>` | a commit for a stage with a folder in `docs/specs/`: `feat(c1): …` |
| `task` | one change with no spec: `fix(task): …` |
| `quick` | an old scope: new commits do not use it. It stays so commits made before ADR 0015 still pass |

Tests take the scope of the code they test: `test(hooks): …`.

Examples:

```
docs(driverout1-0.7.3): a stop prints the next command
feat(run): a stop prints the next command
fix(hooks): a bare install asks first
chore(release): 0.4.2 — readable gates
```

Two release headers, on purpose: the version bump inside the branch is `chore(release): …`; the PR title, which
becomes the one commit on `main`, is `feat(release): …` (see Pull requests).

## Tests

Development needs Node 22.13 or later (tsup 9, vitest 5 and commitlint 21 need Node 22), bash, git and jq.

Two groups (`vitest.config.ts`):

- **fast** — no outside process, about 2 s: `pnpm test:fast`;
- **slow** — spawns bash and git in temp repos (hooks, e2e, the runner, git): `pnpm test:slow`.

`pnpm test` runs fast, then slow. CI runs slow in 2 processes, since many at once on a loaded runner made
unrelated tests fail; locally `vitest.config.ts` caps every run at 4 processes. A new test file that spawns bash or git goes into the `SLOW` list. A shell test prints the
tool's exit and output when it fails, so a CI failure says why.

`pnpm test:durations [project] [--top N]` runs one group (default `slow`) and lists its test files, longest first.

A rename layer lowers `tests/docs/glossary-words.baseline.json`; the rename of ADR 0015 is done when every count is 0.

Some lines must name an old word, for example code that reads a legacy file. A new old-word line needs an entry in
the allow list of `tests/docs/glossary-words.test.ts`: the file, an exact part of the line, and the reason. The guard
does not count that line. If an entry matches no old-word line any more, the test fails: remove the entry.

## Code checks

Four standard tools check the code. Each keeps its known findings in its own file; a new finding fails the command.

| Command | Tool | What it checks | Known findings |
| --- | --- | --- | --- |
| `pnpm check:deps` | dependency-cruiser | layer rules and import cycles (`.dependency-cruiser.cjs`) | none |
| `pnpm check:clones` | jscpd | copied code in the runner folders and `src/adapters/` (`.jscpd.json`) | `.jscpd-baseline.json` |
| `pnpm check:dead` | knip | unused files, exports, types and dependencies (`knip.json`) | `.knip-suppressions.json` |
| `pnpm lint` | ESLint | complexity and size of functions (`eslint.config.mjs`) | `eslint-suppressions.json` |

`pnpm arch-scan`, `pnpm audit:release` and `pnpm test` (`tests/arch/tools-gate.test.ts`) run all four.

If you removed a known finding, shrink the tool's file: `pnpm exec eslint src --prune-suppressions`,
`pnpm exec knip --prune-suppressions`, `pnpm exec jscpd --baseline .jscpd-baseline.json --update-baseline`.
The checks fail until you do: a known finding that is gone must leave the file. Do not use these commands to accept a
new finding: fix the code. If a finding must stay, say why in the pull request.

## Evals

`evals/` holds a regression task set for the runner; it is not shipped. Each `evals/tasks/<id>/` has a
`task.json` (a description, a `check` command and a `runner` object) and a tiny
`fixture/` repo. Spec: [docs/specs/evals1/SPEC.md](docs/specs/evals1/SPEC.md).

```text
pnpm build
node scripts/eval.mjs [--k 3] [--task <id>]…
```

The eval script copies each fixture to a temp folder, deploys the harness, and k times runs
`agent-stack start <workflow> "<description>"` with the **real** `claude`, on a branch `work` (`main` stays the fixture
commit, and the switchboard is committed in it). Then it runs the `check`. The `runner` object of `task.json` names the
`workflow`, the expected outcome (`done` or `stop <name>`) and, if needed, its own `check`. The outcome is read from
the journal of the run. A try passes only when the outcome and the `check` both fit; a refusal, an abort, no journal or
an exit code that does not fit the answer is an error. The script prints pass@1 and pass^k per task and in total, with
the cost, and writes `evals/results/<date>-<time>.json`; commit that file. A full run costs money, so it asks first.
Run it after a change to the prompts, the roles or the checks, and compare with the last results file. The option
`--runner` is accepted and changes nothing. The tests (`tests/eval/`) use the fake `claude` only.

`evals/story/` holds the story sample of the release check: `sample.json` (the texts of a spec and a plan) and a tiny
`fixture/` project. The eval runner does not read it; it reads only the folders of `evals/tasks/`.

For a release, raise the version in `package.json` first, then run the evals: the results file records
`agentStack` from `package.json` next to the commit, and the README quotes that file (defect #48).

**Release order** (the results file must say `dirty: false`):

1. First commit: the version in `package.json`, `CHANGELOG.md` and the defect rows. Before this commit, sort the open
   findings by the rule of the error budget (`docs/GLOSSARY.md`, Ideas, Error budget). Repair each blocker, or ask the
   Owner to accept it by name. Write the known limits into the places that the rule names. For a blocker found after
   this step, do the same; after a repair that changes code, start again at step 2.
2. Run `pnpm build`, then `node scripts/release-check.mjs` in your own terminal, not in Claude Code. It asks nothing.
   It runs two parts with the real `claude`, one after the other:
   - Part `story`: in a temp project it makes a spec, a plan of two small tasks, and runs `agent-stack story`. Then it
     checks the result.
   - Part `evals`: the eval set, `node scripts/eval.mjs --runner --keep --yes`. It starts only when part `story` passed.
     It passes only when every try passed.

   The result file is `.claude/tmp/release-check/result.json`, the log `.claude/tmp/release-check/log.txt`. Exit codes:
   0 both parts pass; 1 refused before any paid command, nothing was spent; 2 a part failed, money may have been
   spent; 128 + n a signal. A second call on the same commit runs only the parts that did not pass; `--again` runs
   both. `--limit-usd <n>` sets the limit of part `story` (default $5.00). When part `evals` fails, its results file
   moves to `.claude/tmp/release-check/`. If you accept a result with failed tries, move that file back to
   `evals/results/` by hand. The eval results file is still committed in step 3.
3. Second commit: the eval results file and the README eval line. The line names the version and the short commit
   (first 7 characters) of the first commit.
4. Run `pnpm evals:check`. It exits 1, with one line per problem, if the README version is not the file's
   `agentStack`, the file has `dirty: true`, the README does not name the short commit, the file's `agentStack` has
   another major.minor than `package.json`, or its task count differs from the number of folders in `evals/tasks/`.
   It also exits 1 if `package.json` or `evals/tasks/` is missing next to the README. The publish workflow
   runs it before `pnpm pack`. `pnpm test` does not run it: the README changes only at release.
5. Retro: `docs/retro/<version>.md`, before the merge. It answers four questions with numbers that name their
   source: the numbers (wall time, commits, runs, cost, red CI pushes, evals, run speed, `health`), what went well,
   what went badly, and what to improve and how each improvement is measured. Example: `docs/retro/0.6.8.md`. The
   retro also gives the state of the error budget.
6. Before the push, run `pnpm preflight`. Its items come from `.claude/gates.json → preflight`: each has a `name`
   and a `command`. A command may use three placeholders: `{branch}` (the current branch), `{version}` (from a
   `release/<version>` branch) and `{base}` (the merge base of `HEAD` and `origin/<baseBranch>`, else
   `baseBranch`). An item with `scope` `"release"` runs only on a `release/<version>` branch.
   `pnpm preflight --skip-slow` leaves out the items marked `slow`. It runs every other item, prints the result of
   each, and exits 1 if an item failed. It proves your OS and Node version only: CI still checks Linux.
7. Audit: run `pnpm audit:release`. It writes `docs/audit/<version>.md` and exits 1 if a count is above its baseline, a tool check fails or `CODEMAP.md` is stale.
   Add `pnpm audit:release` to `.claude/gates.json → preflight` as the item `audit` (Owner).

## Defects

Every defect gets one row in [docs/defects.md](docs/defects.md): what broke, who found it, its class, its cause,
whether it escaped into a release, what closed it, and whether a test now guards it. Write the row when the defect
is found, not when it is fixed.

- **Classes:** `dup` (a rule written in several places drifted), `unverified` (an assumption about the platform or
  the model, not checked live), `slip` (an execution error: a command, an order, a wording), `design` (a hole in
  the design), `env` (a test's result depends on the machine it runs on: the OS, installed tools, the load, files
  that are not in git), `process` (release, review or communication).
- **A fixed defect gets a regression test**, unless it is a slip with nothing to test; then the row says `—`.
- **Every row names its cause.** The rule is in [docs/GLOSSARY.md → Cause](docs/GLOSSARY.md). `pnpm defects`
  counts the rows by cause.
- `agent-stack stats` counts runs, not defects: the log stays human-written. A defect it shows still gets its row here.

## Pull requests

- One PR per release branch, into `main`.
- **A train**, when several release branches wait: each branch merges into the branch before it, and the oldest
  into `main`. Example: `release/0.7.2` → `release/0.7.1` → `release/0.7.0` → `main`. The push after each merge runs
  the full check on the branch that received it, so the oldest branch proves the whole before it goes into `main`.
  One tag, for the highest version. For this reason CI accepts a `package.json` version later than the version in
  the branch name; an earlier one still fails.
- **Merge commit, no squash** (Owner 23/12). Each commit keeps its own name and its id: the acceptance marks in
  `.agents/accepted/` name commit ids. The PR title is the first line of the merge commit:
  `feat(release): <version> — <title>`. Example: `feat(release): 0.4.2 — readable gates (#4)`. Every PR of a train
  needs such a title too: the next PR of the train lints that commit (defect #233).
- **The title states a fact a user can check**: what they get or what changed (`Node 22 and current
  dependencies`, `published from a tag`). No vague words (`better`, `checks that prove something`), no claim about
  how good the work is. The same title heads the release in `CHANGELOG.md`.
- The description has four parts: what changed, upgrading, what is not covered, and how it was verified
  (commands and their results).
- **Before the merge**, check the release once more (defect #48). A fix found after the merge is a separate
  `docs:` or `fix:` commit on `main`; the tag stays on the release commit.
  1. The version in `package.json` is raised, and the release evals ran after that.
  2. The evals results file the README quotes says the new version, a commit of the release branch, and the same
     `totals` as the README.
  3. Read the start of the README and its tables as a new reader: nothing in them contradicts the new numbers or
     the Limits section.

## Tags

`v<version>`, annotated, on the merge commit on `main`: `git tag -a v0.4.2 <sha> -m "0.4.2 — <title>"`.

`git push` is manual: the maintainer pushes the branch and the tag.
