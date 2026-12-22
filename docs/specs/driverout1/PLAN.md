Goal (the Owner's words): "сначала перенос логично наших общих файлов, а потом удаление" (first the move of our shared files, then the removal).

# Plan of driverout1, phase A

Spec: [SPEC.md](SPEC.md). This plan covers only phase A of D1: criterion AC-1, the table "Homes, phase A", the
dependency-cruiser rule for `src/adapters`, and the test helpers that the Contract places in phase A.
Phase B (the removal commit, AC-2 to AC-15, the `## Documents` lines) waits for the Owner's yes and gets its own plan later.

Six tasks, all of workflow `task`, all for AC-1. Each task is one commit. It moves whole files with `git mv` and changes
only import paths and helper paths. No behaviour changes. The chat with subagents builds these tasks (ADR 0020 point 5).
A run of the runner cannot build them: its config guard (`src/guards/configs.ts:15-32`) stops a task that edits
`.dependency-cruiser.cjs`, `knip.json` or `vitest.config.ts`.

No task needs a hand step of the Owner: no task changes `.agents/switchboard/`, `.claude/gates.json`, the settings,
`.claude/hooks/`, `.claude/agents/` or `.claude/skills/`.

## Needs a human decision (needsHumanDecision)

Until the Owner says otherwise, the tasks follow the answer after each arrow.

1. **Four files of the table "Homes, phase A" cannot move in phase A.** → They wait for phase B. In phase B the Owner
   amends the spec table by his word; this plan does not change the spec.
   - `src/run/core/rules/time.ts` (home `src/shared/`): it has `import type { RunFile, StepTime } from "../types/types.js"`
     (`time.ts:5`). In `src/shared/` this line becomes `from "../run/core/types/types.js"`. The layer rule "shared kernel
     takes only helpers" of `.claude/gates.json:120` forbids `"../run/` in `src/shared/*`, also in a type import. An agent
     may not get around that rule (by a tool that writes past the hook or otherwise) and does not edit
     `.claude/gates.json`. Phase B cuts `core/types/types.ts` first.
   - `src/run/adapters/process/leftovers.ts` (home `src/adapters/process/`): it imports `clock` of `time.ts` at run time
     (`leftovers.ts:7`). From `src/adapters/` that import breaks the new rule.
   - `src/run/adapters/process/process-watch.ts` (home `src/adapters/process/`): it imports `procKey` and `protectedPids` of
     `leftovers.ts` at run time (`process-watch.ts:7`).
   - `src/run/core/config/gates-raw.ts` (home `src/shared/`): `tests/run/gates-raw.test.ts:61-63` asserts that the one
     reader of gates.json is `src/run/core/config/gates-raw.ts`. After the move this assertion fails, and AC-1 allows only
     import-path changes in an old test. `LINE_FILES` and `tests/runner/layers.test.ts:135` also name the old path.
2. **A test of a moved file that also tests a file that stays in `src/run/` stays in `tests/run/` in phase A.** → Only its
   import and helper paths change; phase B moves it or removes it. These are `tests/run/process-group.test.ts` (also
   `runCheck`), `load-guard.test.ts`, `progress.test.ts`, `q1-tool-loop.test.ts`, `q1-test-file.test.ts`,
   `skill-tool.test.ts`, `scout-call.test.ts`, `engine-network.test.ts`, `prompts.test.ts`, `prompts-data-tags.test.ts`,
   `workers-prompts.test.ts`. AC-1 says "in the mirror folder"; these reach it only in phase B, and the Owner amends
   AC-1 there by his word.
3. **The mirror folders are flat:** `tests/adapters/` for `src/adapters/**` and `tests/shared/` for `src/shared/`, one
   level deep as `tests/run/`. → So `../child-env.js`, `join(dirname(...), "..", "..")` (`tests/run/git.test.ts:29`) and
   `new URL("../../templates/...", import.meta.url)` stay right without a change.
4. **`tests/run/engine-fixture.ts` waits for phase B.** → It imports the driver engine (`src/run/flows/runner/index.ts`,
   `core/run-file/store.ts`, `core/types/types.ts`), and only driver tests and 8 files of `tests/eval/` use it. Phase B
   decides it with those files, and the Owner amends the Contract line by his word. The other four helpers of the
   Contract move in phase A.
5. **AC-1 gets named tests.** → Each task writes one new test file `tests/arch/driverout1-<piece>.test.ts` with tests named
   `driverout1 AC-1: ...`. Task 1 also writes the shared helper `tests/helpers/moved-paths.ts`, whole: later tasks only use it.
6. **`Verify:` is one command** (plan rule: no `&&`): `pnpm vitest run` with the new test file and the moved test files at
   their new paths. → Before the task none of these files exists, so vitest finds no test file and exits 1. `pnpm typecheck`
   and the layer check run in the checks of "The way of every task". `pnpm exec depcruise` is not in
   `run.allowedCommands`; `pnpm check:deps` runs the same command (`depcruise src --config .dependency-cruiser.cjs`).
7. **Files that the spec does not name also change:** `eslint-suppressions.json` (its keys are file paths, so the
   suppressions follow the file), `.jscpd-baseline.json` and the `clones` number of `scripts/arch-baseline.json` (when a
   clone leaves the scanned folder `src/run`). → Each commit body names each such number before and after.

## The way of every task

The tool is `scripts/move-layers.mjs` (in the repo, tested by `tests/scripts/move-layers.test.ts`). It runs `git mv`. It
rewrites the relative specifiers of `from`, `import`, `import()`, `vi.mock`, `vi.doMock` and `vi.importActual` in
`src/`, `tests/` and `scripts/`. It also rewrites quoted repo paths in `tests/` and `scripts/` (JSON too). It does not
rewrite `new URL("./x.mjs", import.meta.url)`, `join(..., "tests", "run", "x.mjs")` or files at the repo root.

Precondition, not a task: the chat commits this `PLAN.md` before Task 1 starts. move-layers refuses a tree that is not
clean (`move-layers.mjs:46`). For the same reason the chat commits each task before the next task starts.

1. Make a fresh temp folder outside the repo (`mktemp -d`). Do not use `rm`. The git tree must be clean.
2. Title list before: `pnpm vitest list <old paths of the test files that move>` into `<temp>/before.txt`. A task that
   moves no test file (Tasks 1 and 5) skips this step: never run `pnpm vitest list` with no file.
3. Write the map of the task to `<temp>/map.json`: `{ "<old path>": "<new path>" }`. Never write `null` (null deletes).
   Run `node scripts/move-layers.mjs <temp>/map.json`, read the four counts, then run it again with `--write`.
4. Make the hand edits that the task lists. Change only paths.
5. If `git status` shows a change under `tests/fixtures/`, put it back: `git restore -- <that file>`. The fixtures are input
   data and keep their bytes (spec, "Other files that name the driver").
6. Run `pnpm codemap` (it writes `CODEMAP.md`; never edit it by hand).
7. Write the new test file of the task (see each task). Each test is named `driverout1 AC-1: <behaviour>`. A test that makes
   a temp folder removes it in `afterEach` with `rmSync`, else `tests/arch/arch-scan.test.ts` counts a new leaking file.
   Then stage the work: `git add -A -- <the changed and new paths>`. The implementer may stage; only the chat commits.
   Steps 8 and 9 read the staged diff.
8. Checks, in this order; each exits 0:
   - `pnpm typecheck`
   - `pnpm check:deps` (the layer check: `depcruise src --config .dependency-cruiser.cjs`)
   - `pnpm lint` and `pnpm check:dead`
   - the `Verify:` of the task
   - `pnpm vitest run tests/arch/old-scanners.test.ts tests/arch/arch-scan.test.ts tests/arch/codemap.test.ts tests/arch/taskplan1-card.test.ts tests/arch/tools-gate.test.ts tests/runner/layers.test.ts`
   - each changed test file of the fast group, by name (`git diff --cached --name-only -- tests`), and the slow test of a
     moved file that the task names (`tests/run/process-group.test.ts` in Task 1, `tests/run/progress.test.ts` in Task 5).
   - `pnpm vitest list <the changed slow and procs test files>` exits 0: it loads every import and runs no test.
     `pnpm typecheck` does not read `tests/` (`tsconfig.json:18-19`). The new AC-1 test checks their string paths. The
     slow and procs files run on CI after the Owner's push.
   - If `tests/arch/old-scanners.test.ts` says `lower "clones" ... to <n>`, set `clones` in `scripts/arch-baseline.json`
     to n. If `tests/arch/tools-gate.test.ts` says a clone is gone, run
     `pnpm exec jscpd --baseline .jscpd-baseline.json --update-baseline` and keep `.jscpd-baseline.json`.
9. Proof that the move changed nothing:
   - Only for a task that moves test files: `pnpm vitest list <new paths>` into `<temp>/after.txt`. Remove the project tag
     and the file path from each line of both lists, sort them, and compare: the two lists are equal.
   - `git diff --cached -M --stat` (no pathspec) shows each moved file as a rename.
     `git diff --cached -M -U0 -- <old paths> <new paths>` (both paths of each moved file, so git sees the rename) shows
     only lines of import paths and helper paths.
10. One commit: `refactor(driverout1): <title of the task>`. The body names the moved files count, the importers count, the
    two proofs of step 9, and each baseline number before and after.

## Order and the import graph (grep, 22/12/2026)

Run-time imports between the files of phase A (a type-only import is free in every rule of `.dependency-cruiser.cjs`):

| File | Imports at run time (local) | Task |
| --- | --- | --- |
| `adapters/process/process-group.ts`, `proc-list.ts`, `outer-sandbox.ts`, `adapters/load/load-source.ts` | nothing local (`proc-list.ts` has a type import of `core/types/types.ts`) | 1 |
| `core/rules/errors.ts` | nothing | 2 |
| `core/config/command.ts` | `errors.ts`, `src/shared/tool-version.ts` | 2 |
| `adapters/git/git.ts` | `errors.ts` | 3 |
| `adapters/git/git-index.ts` | `git.ts` | 3 |
| `adapters/env/deprecated.ts` | `git.ts` | 4 |
| `adapters/prompts/prompt-load.ts` | `errors.ts`, `command.ts` | 4 |
| `core/types/types-call.ts`, `adapters/claude/test-permissions.ts` | nothing | 5 |
| `core/rules/call-result.ts`, `adapters/claude/result.ts`, `stream-lines.ts` | `src/utils/is-record.ts` (`call-result.ts` has a type import of `types-call.ts`) | 5 |
| `adapters/claude/types.ts` | nothing (type import of `core/types/types.ts`) | 6 |
| `adapters/claude/args.ts` | `test-permissions.ts` (type imports of `types.ts` and `core/types/types.ts`) | 6 |
| `adapters/claude/claude.ts` | `stream-lines.ts`, `args.ts`, `result.ts`, `call-result.ts`, `outer-sandbox.ts`, `process-group.ts`, npm `execa` | 6 |

So no file of `src/adapters/` or `src/shared/` imports `src/run/` at run time after any task. Type imports of
`src/run/core/types/types.ts` stay in `proc-list.ts`, `types.ts` and `args.ts` until phase B cuts that file.

## Task 1: the process and load adapters move to src/adapters, and dependency-cruiser gets the rule for src/adapters
Workflow: task
Criteria: AC-1
Text: Move four adapters that import nothing local at run time, add the layer rule of `src/adapters`, and write the shared test helper of phase A. Follow "The way of every task" of this plan.
  Map (5 moved files): `src/run/adapters/process/process-group.ts` → `src/adapters/process/process-group.ts`; `src/run/adapters/process/proc-list.ts` → `src/adapters/process/proc-list.ts`; `src/run/adapters/process/outer-sandbox.ts` → `src/adapters/process/outer-sandbox.ts`; `src/run/adapters/load/load-source.ts` → `src/adapters/load/load-source.ts`; `tests/run/ts-loader.mjs` → `tests/helpers/ts-loader.mjs`. No test file moves: each test of these files also tests a file that stays (see decision 2).
  Importers that move-layers rewrites (22 files): `src/run/adapters/claude/claude.ts`, `src/run/adapters/process/{signals,leftovers,process-watch}.ts`, `src/run/blocks/check/checks.ts`, `src/run/adapters/run/context.ts`, `src/run/adapters/load/load-guard.ts`, `src/run/flows/runner/drive.ts`, `src/commands/run.ts`, `src/runner/types.ts`, `src/roles/problems.ts`, `src/guards/machine.ts`, `tests/guards/machine-fixtures.ts`, `tests/run/{process-group,outer-sandbox,engine-watch,engine-base-rerun,engine-load,load-guard}.test.ts` (the `vi.mock` and `typeof import` of `engine-watch.test.ts:31-32` too), and the quoted path in `tests/run/watch1-docs.test.ts:11`.
  Hand edits: `new URL("./ts-loader.mjs", import.meta.url)` becomes `new URL("../helpers/ts-loader.mjs", import.meta.url)` in `tests/run/process-group.test.ts:17`, `tests/run/engine-leftovers.test.ts:23` and `tests/run/engine-run-ends.test.ts:23` (the last two run only in the procs group on CI). `.knip-suppressions.json`: the key `src/run/adapters/process/proc-list.ts` becomes `src/adapters/process/proc-list.ts`. `eslint-suppressions.json`: the keys of `proc-list.ts` and `process-group.ts` take the new paths, values unchanged. `scripts/arch-baseline.json`: move-layers rewrites the `deadEntries` of `outer-sandbox.ts` and `process-group.ts`.
  `.dependency-cruiser.cjs`: add after the rule `shared-kernel-takes-only-helpers` the rule `{ name: "adapters-take-only-adapters-helpers-and-shared", comment: "adapters take only adapters, helpers and shared: src/adapters/** imports only src/adapters, src/utils and src/shared", severity: "error", from: { path: "^src/adapters/" }, to: { pathNot: "^src/(?:adapters|utils|shared)/", dependencyTypes: LOCAL, dependencyTypesNot: TYPE_ONLY } }`. In `lineFolderRules()` the folders of the runner may also import `src/adapters`: `pathNot` becomes `^src/(?:${own}|utils|shared|adapters|run/adapters)/`, and its comment and the comment above `LINE_ARROWS` name `src/adapters`. Keep `src/run/adapters` in that list (the runner still imports `leftovers.ts`, `process-watch.ts` and others there) and keep `LINE_FILES` as it is (`tests/runner/layers.test.ts:126-136` tests its entries). Do not change another rule.
  New helper `tests/helpers/moved-paths.ts`, with a one-line `/** ... */` header. Write it whole now; Tasks 2 to 6 only use it. Exports: `REPO` (the repo root from `import.meta.url`); `homeProblems(moves)` (moves: old path → new path) returns one line per problem: `<old> still exists` or `<new> is missing`; `oldPathUses(moves)` walks every `.ts`, `.mts`, `.mjs`, `.cjs` and `.json` file under `src/`, `tests/` and `scripts/`, and the root files `vitest.config.ts`, `knip.json`, `.knip-suppressions.json`, `eslint-suppressions.json`, `.dependency-cruiser.cjs`; it skips `tests/fixtures/` and the files `tests/arch/driverout1-*.test.ts`. An old path counts only as a whole path, with the edge rules of `move-layers.mjs:131`: no `[\w./-]` just before it and no `[\w/-]` just after it (so `src/run/adapters/git/git.ts` does not match inside `lib/src/run/adapters/git/git.ts` or `src/run/adapters/git/git.tsx`). It returns sorted lines `<file>:<line>: <text>` for (a) each relative specifier of `from "x"`, `import "x"`, `import("x")`, `vi.mock|doMock|importActual("x")` and `new URL("x", import.meta.url)` that resolves, from the folder of its file, to an old path (`.js` read as `.ts` too); (b) each old path in quotes (`"`, `'` or a backtick); (c) each old path written as quoted segments, as in `"tests", "run", "fake-claude.mjs"`.
  New test file `tests/arch/driverout1-process.test.ts`, with the five moves of the map as its table. It imports `REPO`, `homeProblems` and `oldPathUses` of `tests/helpers/moved-paths.ts` (it uses `REPO` for the config path of the temp-tree tests), so knip finds no unused export.
  - `driverout1 AC-1: the process and load adapters and ts-loader.mjs are at their new homes`: `homeProblems` is empty.
  - `driverout1 AC-1: no import, mock, URL or config line names an old path of the process and load adapters`: `oldPathUses` is empty.
  - `driverout1 AC-1: src/adapters importing src/run as a value breaks the rule adapters-take-only-adapters-helpers-and-shared`; `driverout1 AC-1: src/adapters importing src/run as a type, or src/utils and src/shared as values, is allowed`; `driverout1 AC-1: a folder of the runner importing src/adapters as a value is allowed`. Prove these three on small temp trees as `tests/runner/layers.test.ts` does: a `tsconfig.json` in the temp root, `spawnSync` of `tests/child-env.ts` on `node_modules/.bin/depcruise src --config <REPO>/.dependency-cruiser.cjs --output-type json`, the rule names of `summary.violations`.
  Checks of step 8, in addition: `tests/arch/deps-rules.test.ts` (the rules of the driver layers on temp trees, with the new rule in the config) and the slow test `tests/run/process-group.test.ts`, each by name.
Verify: pnpm vitest run tests/arch/driverout1-process.test.ts

## Task 2: errors.ts and command.ts move to the shared kernel src/shared
Workflow: task
Criteria: AC-1
Text: Move the run error and the command name helper to `src/shared/`. Both import only `src/shared/` after the move. Follow "The way of every task" of this plan.
  Map (3 moved files): `src/run/core/rules/errors.ts` → `src/shared/errors.ts`; `src/run/core/config/command.ts` → `src/shared/command.ts`; `tests/run/command.test.ts` → `tests/shared/command.test.ts`. Check first that `src/shared/errors.ts` and `src/shared/command.ts` do not exist.
  Importers that move-layers rewrites (57 files): `errors.js` is imported by 43 files of `src/run/` (among them `adapters/git/git.ts`, `adapters/prompts/prompt-load.ts`, `adapters/run/{gate,plan-file}.ts`, `core/config/{allow-list,config,spec-flow}.ts`, `core/run-file/store.ts`, and files of `blocks/`, `flows/` and `reports/stats/collect.ts`) and by 11 files of `tests/run/` (`store`, `run-check-step`, `q1-quiet-config`, `prompts`, `portability-prompts`, `load-settings`, `git`, `gate`, `engine-plan-resume`, `config`, `checks`). `command.js` adds `src/commands/run.ts`, `src/run/adapters/run/context.ts` and `src/run/flows/runner/watch.ts`. In `src/shared/command.ts` the imports become `./tool-version.js` and `./errors.js`.
  Hand edits: `eslint-suppressions.json`: the key `src/run/core/config/command.ts` becomes `src/shared/command.ts`. move-layers rewrites `{"file":"src/run/core/config/command.ts","name":"HARNESS_FLOOR"}` in `scripts/arch-baseline.json`.
  New test file `tests/arch/driverout1-shared.test.ts`, with the three moves as its table: `driverout1 AC-1: errors.ts, command.ts and command.test.ts are at their new homes` (`homeProblems` of `tests/helpers/moved-paths.ts` is empty); `driverout1 AC-1: no import, mock, URL or config line names an old path of errors.ts or command.ts` (`oldPathUses` is empty).
Verify: pnpm vitest run tests/arch/driverout1-shared.test.ts tests/shared/command.test.ts

## Task 3: the git adapter moves to src/adapters/git, with commitlint.conventional.mjs to tests/helpers
Workflow: task
Criteria: AC-1
Text: Move the git adapter (the most imported file of the driver) and its index helper. Task 2 moved `errors.ts`, the only local import of `git.ts`. Follow "The way of every task" of this plan.
  Map (5 moved files): `src/run/adapters/git/git.ts` → `src/adapters/git/git.ts`; `src/run/adapters/git/git-index.ts` → `src/adapters/git/git-index.ts`; `tests/run/git.test.ts` → `tests/adapters/git.test.ts`; `tests/run/git-temp-index.test.ts` → `tests/adapters/git-temp-index.test.ts`; `tests/run/commitlint.conventional.mjs` → `tests/helpers/commitlint.conventional.mjs`.
  Importers that move-layers rewrites (72 files; this task is larger than the others because `git.ts` has 73 importers and one file cannot be split): 58 files of `src/` (`src/commands/{clean-deprecated,metrics-end,metrics,story}.ts`, 8 files of `src/guards/`, `src/journal/marks.ts`, `src/roles/{diff,prompt}.ts`, 8 files of `src/runner/`, `src/run/adapters/env/deprecated.ts`, and 34 files of `src/run/blocks/` and `src/run/flows/`); 13 files of `tests/` (`tests/checks/plan-check`, `plan-story`, `tests/guards/unchecked-throw` (its `vi.mock` and `typeof import` too), `tests/roles/diff-cut`, `diff-limit`, `roles`, `tests/run/metrics-command`, `metrics-q1-measures`, `role-bounds-loop` (a `vi.mock` with a factory: typecheck does not see it), `task-ids`, `tests/runner/resume-story-facts`, `review-base`, `role-fixtures.ts`); and the quoted path `tests/run/commitlint.conventional.mjs` in `tests/run/e2e.test.ts:54` and `tests/run/git.test.ts:269`.
  Hand edits: `knip.json` `entry`: `tests/run/commitlint.conventional.mjs` becomes `tests/helpers/commitlint.conventional.mjs`. `vitest.config.ts` `SLOW`: `"tests/run/git.test.ts"` becomes `"tests/adapters/git.test.ts"` (the file stays in the slow group). move-layers rewrites `{"file":"src/run/adapters/git/git.ts","name":"isClean"}` in `scripts/arch-baseline.json`. Leave the comment `src/guards/acceptance-mark.ts:28` as it is (a text of phase B).
  New test file `tests/arch/driverout1-git.test.ts`, with the five moves as its table: `driverout1 AC-1: the git adapter, its tests and commitlint.conventional.mjs are at their new homes`; `driverout1 AC-1: no import, mock, URL or config line names an old path of the git adapter`.
Verify: pnpm vitest run tests/arch/driverout1-git.test.ts tests/adapters/git.test.ts tests/adapters/git-temp-index.test.ts

## Task 4: the deprecated marks and the prompt loader move to src/adapters, with the allowed memo to tests/helpers
Workflow: task
Criteria: AC-1
Text: Move `deprecated.ts` (it imports `git.ts`, moved in Task 3) and `prompt-load.ts` (it imports `errors.ts` and `command.ts`, moved in Task 2), and the setup file of the slow group. Follow "The way of every task" of this plan.
  Map (8 moved files): `src/run/adapters/env/deprecated.ts` → `src/adapters/env/deprecated.ts`; `src/run/adapters/prompts/prompt-load.ts` → `src/adapters/prompts/prompt-load.ts`; `tests/run/clean-deprecated.test.ts` → `tests/adapters/clean-deprecated.test.ts`; `tests/run/data-notice.test.ts` → `tests/adapters/data-notice.test.ts`; `tests/run/strip-frontmatter.test.ts` → `tests/adapters/strip-frontmatter.test.ts`; `tests/run/allowed-memo.setup.ts` → `tests/helpers/allowed-memo.setup.ts`; `tests/run/allowed-memo.ts` → `tests/helpers/allowed-memo.ts`; `tests/run/allowed-memo.test.ts` → `tests/helpers/allowed-memo.test.ts`.
  Importers that move-layers rewrites (17 files): `deprecated.js`: `src/commands/clean-deprecated.ts`, `src/journal/marks.ts`, `src/run/flows/gates/accept.ts`, `tests/claude/mark-not-delete.test.ts`, `tests/claude/rename-by-mark.test.ts`, `tests/docs/limits-readme.test.ts`, `tests/journal/marks-throw.test.ts` (`vi.mock` and `typeof import`). `prompt-load.js`: `src/roles/{problems,prompt}.ts`, `src/run/adapters/prompts/{prompts-brief,prompts-task,prompts}.ts`, `src/run/flows/planner/steps-brief.ts`, `src/run/flows/runner/index.ts`, `tests/run/{prompts-data-tags,prompts,workers-prompts}.test.ts`. In `src/adapters/env/deprecated.ts` the import stays `../git/git.js`.
  Hand edits: `vitest.config.ts`: `setupFiles: ["tests/run/allowed-memo.setup.ts"]` becomes `["tests/helpers/allowed-memo.setup.ts"]`, and the path in the comment above it becomes `tests/helpers/allowed-memo.ts`. `eslint-suppressions.json`: the key `src/run/adapters/env/deprecated.ts` becomes `src/adapters/env/deprecated.ts`. `scripts/arch-baseline.json` `testsLeakTemp`: move-layers renames `tests/run/strip-frontmatter.test.ts` in place; move it to the top of the list, so the list stays in sorted order (`tests/arch/arch-scan.test.ts:148` compares it with the sorted scan). The setup file reads `../../templates/claude/bin/allowed` and still finds it from `tests/helpers/`.
  New test file `tests/arch/driverout1-env-prompts.test.ts`, with the eight moves as its table: `driverout1 AC-1: deprecated.ts, prompt-load.ts, their tests and the allowed memo are at their new homes`; `driverout1 AC-1: no import, mock, URL or config line names an old path of deprecated.ts, prompt-load.ts or the allowed memo`.
Verify: pnpm vitest run tests/arch/driverout1-env-prompts.test.ts tests/adapters/clean-deprecated.test.ts tests/adapters/data-notice.test.ts tests/adapters/strip-frontmatter.test.ts tests/helpers/allowed-memo.test.ts

## Task 5: the results of a claude call move to src/adapters/claude
Workflow: task
Criteria: AC-1
Text: Move the five files that `claude.ts` uses to read a call: they import only `src/utils/` and each other. Follow "The way of every task" of this plan.
  Map (5 moved files): `src/run/core/types/types-call.ts` → `src/adapters/claude/types-call.ts`; `src/run/core/rules/call-result.ts` → `src/adapters/claude/call-result.ts`; `src/run/adapters/claude/result.ts` → `src/adapters/claude/result.ts`; `src/run/adapters/claude/stream-lines.ts` → `src/adapters/claude/stream-lines.ts`; `src/run/adapters/claude/test-permissions.ts` → `src/adapters/claude/test-permissions.ts`. No test file moves: their tests also test files that stay (decision 2).
  Importers that move-layers rewrites (11 files): `src/run/adapters/claude/{claude,args}.ts`, `src/run/reports/stats/calls.ts`, `src/roles/call-role.ts`, `src/run/blocks/role/call-attempt.ts`, `src/run/blocks/check/driver-check.ts`, `src/run/flows/task-cycle/checks.ts`, `tests/run/{claude,engine-network,progress,q1-tool-loop}.test.ts`.
  Checks of step 8, in addition: the slow test `tests/run/progress.test.ts` by name (it tests `result.ts` and `stream-lines.ts`).
  Hand edits: `eslint-suppressions.json`: the keys of `src/run/adapters/claude/result.ts` and `src/run/core/rules/call-result.ts` take the new paths. move-layers rewrites the `deadEntries` of `call-result.ts` and `stream-lines.ts` in `scripts/arch-baseline.json`.
  New test file `tests/arch/driverout1-claude-results.test.ts`, with the five moves as its table: `driverout1 AC-1: the result files of a claude call are at their new homes`; `driverout1 AC-1: no import, mock, URL or config line names an old path of the result files of a claude call`.
Verify: pnpm vitest run tests/arch/driverout1-claude-results.test.ts

## Task 6: the claude call moves to src/adapters/claude, with fake-claude.mjs to tests/helpers
Workflow: task
Criteria: AC-1
Text: Move the claude call, its arguments and its types (Tasks 1 and 5 moved all their local run-time imports), its three tests, and the fake claude. Follow "The way of every task" of this plan.
  Map (7 moved files): `src/run/adapters/claude/claude.ts` → `src/adapters/claude/claude.ts`; `src/run/adapters/claude/args.ts` → `src/adapters/claude/args.ts`; `src/run/adapters/claude/types.ts` → `src/adapters/claude/types.ts`; `tests/run/claude.test.ts` → `tests/adapters/claude.test.ts`; `tests/run/claude-abort.test.ts` → `tests/adapters/claude-abort.test.ts`; `tests/run/outer-sandbox.test.ts` → `tests/adapters/outer-sandbox.test.ts`; `tests/run/fake-claude.mjs` → `tests/helpers/fake-claude.mjs`. After this task `src/run/adapters/claude/` is empty.
  Importers that move-layers rewrites (13 files): `src/roles/{call-role,problems,prompt}.ts`, `src/run/adapters/prompts/prompts-task.ts`, `src/run/blocks/role/{call-attempt,call-limits,call}.ts`, `tests/run/{process-group,q1-test-file,scout-call,skill-tool}.test.ts`, and the quoted path `src/run/adapters/claude/args.ts` in `scripts/codemap.mjs:109` and `tests/arch/card-tree.ts:20` (`checkCardRows` of `scripts/codemap.mjs` throws when that file is missing). `args.ts` and `types.ts` keep a type import of `src/run/core/types/types.ts`, now `../../run/core/types/types.js`.
  Hand edits of the fake claude (move-layers does not see them): `new URL("./fake-claude.mjs", import.meta.url)` becomes `new URL("../helpers/fake-claude.mjs", import.meta.url)` in `tests/adapters/{claude,claude-abort,outer-sandbox}.test.ts`, `tests/run/process-group.test.ts:15`, `tests/run/scout-call.test.ts:15` and `tests/run/engine-fixture.ts:11`; `new URL("../run/fake-claude.mjs", ...)` becomes `new URL("../helpers/fake-claude.mjs", ...)` in `tests/runner/role-fixtures.ts:14`; `join(REPO_ROOT, "tests", "run", "fake-claude.mjs")` becomes `join(REPO_ROOT, "tests", "helpers", "fake-claude.mjs")` in `tests/eval/helpers.ts:10`. The file name stays, so `tests/eval/run.test.ts:186,212` (`"fake-claude.mjs"`) still holds.
  An expected path line in the diff: move-layers also rewrites the comment `tests/run/stats-calls.test.ts:8` ("Result objects as in tests/run/claude.test.ts.") to the new path `tests/adapters/claude.test.ts`.
  Other hand edits: `vitest.config.ts` `SLOW`: `"tests/run/claude-abort.test.ts"` becomes `"tests/adapters/claude-abort.test.ts"`. `eslint-suppressions.json`: the key `src/run/adapters/claude/claude.ts` becomes `src/adapters/claude/claude.ts`. move-layers rewrites `tests/run/claude.test.ts` in `tests/fixtures/allow1-verifies.json:50`: put that file back (step 5 of "The way of every task").
  New test file `tests/arch/driverout1-claude-call.test.ts`, with the seven moves as its table: `driverout1 AC-1: the claude call, its tests and fake-claude.mjs are at their new homes`; `driverout1 AC-1: no import, mock, URL or config line names an old path of the claude call or of fake-claude.mjs`.
Verify: pnpm vitest run tests/arch/driverout1-claude-call.test.ts tests/adapters/claude.test.ts tests/adapters/claude-abort.test.ts tests/adapters/outer-sandbox.test.ts

## Risks: paths that the type check does not see

| Path | Where | Task |
| --- | --- | --- |
| `new URL("./ts-loader.mjs", import.meta.url)` | `tests/run/process-group.test.ts:17`, `engine-leftovers.test.ts:23`, `engine-run-ends.test.ts:23` (procs group, CI only) | 1 |
| `vi.mock` of a moved module | `tests/run/engine-watch.test.ts:31` (1), `tests/guards/unchecked-throw.test.ts:7` and `tests/run/role-bounds-loop.test.ts:7` (3), `tests/journal/marks-throw.test.ts:7` (4) | 1, 3, 4 |
| a source path read as text | `tests/run/watch1-docs.test.ts:11` (1); `scripts/codemap.mjs:109` and `tests/arch/card-tree.ts:20` (6) | 1, 6 |
| `join(repoRoot, "tests/run/commitlint.conventional.mjs")`; `knip.json` `entry` | `tests/run/git.test.ts:269`, `tests/run/e2e.test.ts:54`, `knip.json:3` | 3 |
| `vitest.config.ts` `SLOW` and `setupFiles` | `tests/run/git.test.ts` (3), `tests/run/allowed-memo.setup.ts` (4), `tests/run/claude-abort.test.ts` (6) | 3, 4, 6 |
| the fake claude by URL or by segments | 8 places, listed in Task 6 | 6 |
| config keys that are file paths | `.knip-suppressions.json` (1), `eslint-suppressions.json` (1, 2, 4, 5, 6), `scripts/arch-baseline.json` `deadEntries` (1, 2, 3, 5) and `testsLeakTemp` order (4) | 1 to 6 |
| baseline numbers | `clones` of `scripts/arch-baseline.json` (the old scanner reads only `src/run`); `.jscpd-baseline.json` (`.jscpd.json` scans only `src/run`) | any |
| a fixture that move-layers rewrites | `tests/fixtures/allow1-verifies.json:50` | 6 |

Checked and not a risk: `tsup.config.ts` has the one entry `src/index.ts`, and the bundle holds every moved file.
`package.json` `files` ships `dist`, `bin`, `mcp`, `templates`, no test. No file of `src/` uses `import()` or `require`, and no
moved source file reads `import.meta.url`. No script of `scripts/` spawns a moved file. `tests/run/driver-{hup,ends,leftovers}.mjs`
import `signals.ts` and `leftovers.ts`, which stay; `ts-loader.mjs` maps the new `.js` paths inside them to `.ts`.
Not checked: whether the moves lower the clone counts (the tests of step 8 say it).
