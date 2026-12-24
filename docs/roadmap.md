# Roadmap

The one plan of agent-stack: where we are, what comes next, what is open. Detail and history live in the archive
files (last section). Done work lives in `CHANGELOG.md` and `docs/retro/`. State: 2026-12-23, `main` = `96452747` (0.7.3 released).

## Goal

agent-stack deploys a Claude Code harness and a runner (`agent-stack start`, `agent-stack story`) that holds the order of the
steps outside the model. Today it is a single-line software factory: a task goes in, a reviewed and checked change comes out, and the
cost of each change is measured. Next goal: version 1.0, a stable tool that works on other people's projects.

The goal in one line (accepted by the Owner on 14/12): a **dim factory** — a task goes in, an accepted change comes
out, a human acts only at fixed points, programs check everything else. Its properties and their state:
`docs/factory-contract.md`. What is left and in which order: "Stages to the dim factory" below.

## Rules that decide the order

- **Quality floor first.** Speed work never drops quality below the last good measure; else we go back to it.
- **Measure, then build.** A new mechanism starts from a recorded miss or a measure; without a number it is a guess.
- **Standard tool first** (Owner 13/12). If a standard tool does the job, we use it and its common metrics; we write
  our own only when no tool fits, and the plan names the tools that were checked.
- **Frozen content.** A new idea goes to the backlog. Only the Owner changes the order of releases.
- **Versions by theme:** 0.4.x the driver, 0.5.x security and isolation, 0.6.x the driver, second round, 0.7.x the runner.

## Current release: 0.7.4 (branch `release/0.7.4`): the human on the loop

| Part | State on 24/12, 03:00 |
| --- | --- |
| Money limit of a run and of a story (`limit1`, gate G6) | built: 7 tasks, 54 min, $12.33. Not seen yet: a real run that reaches its limit |
| The yes of a human in a popup of Claude Code (`approve1`, ADR 0022) | built: 4 tasks, 29 min, $6.06, and one repair run, 32 min, $2.48. `accept` was tried live, and `resume` with a popup at a stop `old-test` (23/12, run `r-20261223-232656`) |
| No popup form passes guard-bash without a popup (defect 250) | built: 2 task runs, 77 min, $5.35. Compared with a real shell on 5000 random commands: none got past the hook. `rg --pre` did (defect 254); Task 1 of `onloop1` closed it. A script file still does; its repair is in the backlog |
| A finding of the reviewer is not lost (`findings1`): 6 of the 15 defects that got through in work of the runner were named by a reviewer | built: 2 task runs, 59 min, $3.19. 18 min and $0.99 of it were one attempt too many: a trial of the chat had overloaded the Mac (defect 256) |
| The operator answers, the human reads one report (`onloop1`, carries ADR 0005 to the runner) | built: 6 tasks of the plan and 1 repair in 7 task runs, 91 min, $14.66; the chat wrote the documents (task 7). A test goes from the spec to the report with calls of the operator chat only. Seen on 24/12 in a real chat: five permissions of the operator (two `accept`, three to `old-test`) and one comment to a stop `attempts-used`, and no popup opened |
| The second plan: the shortcomings of `onloop1` (`onloop2`) | built on 24/12: 26 repairs and 3 changed rules of the story report, in one story of 5 tasks and an end run: 70 min, $9.86; its spec and plan, each with one correction run, $7.90. It was the real story on the build of this branch before the release: the operator chat led it from the spec to the report with no question to the Owner. One run stopped on a time limit of an old test while its code was right (defect 268). The readers of the chat found no blocker; about 30 small findings of this round, and 13 points carried over from the first, wait as known limits. No third round (defect 270): the Owner asked for an error budget, the proposal is not accepted yet |
| Comparison on the large task (`relcheck1` from `1c04515e`) | not started |

**The cycle that the Owner ordered on 23/12.** The work stops for the human only for a critical thing: merge and release, money
over the limit, delete, secrets and protection settings, a push that changes the publish workflow. All else goes on:

1. The operator starts the spec, the plan and the story, and answers each stop with the recommended answer.
2. It pushes the work branch and opens the pull request. CI runs the full tests; a red CI becomes a new run.
3. It shows one report: what was done, point by point; the remarks; the decisions and how to undo each one.
4. The human merges, or asks for a change. A small change is one task run. A larger one changes the spec, and the new plan holds
   only the difference from the code that is there.
5. The cause of a new cycle goes to `docs/defects.md` and becomes a check.

## Release 0.6.12 (done): speed and measures

Start numbers (retro 0.6.11): work per task 20.3 min, first attempt 81 %, checks 72 % of work (goal under 50 %
not met), 10 runs, $20.21. Evals on 0.6.11 (08/12, `629af6b`): 8 eval tasks × k 3, pass 1.00, $3.96, 575 s.
On 0.6.7 (04/12) it was pass 0.88, $2.16, 395 s: quality up, cost +83 %, time +46 %. The cause of the cost is not
measured (guess: review on every task since 0.6.9).

The Owner chose List 1 on 08/12. List 2 moves to 0.6.13.

**List 1 — speed and measures (0.6.12, the Owner 08/12):**

| # | What it does | ≈ h / $ | Why |
| --- | --- | --- | --- |
| A | Evals baseline on 0.6.11: two runs on one commit (baseline and noise). Done: run 1 `629af6b`, run 2 `26501d8`; pass 1.00 both, cost and time differ under 1 % | 0.5 / $4 | 4 releases without a measure; the quality floor cannot be checked |
| H | Time targets in `run --stats`: minutes per task and per story against a target. Done 08/12: `d85719a`, `6d5f547`, `ad1dff6` (per size S / M / L, target 20 min; task runs without a size show as unknown until the task brief, decision 11) | 1 / $2–3 | time is the main problem and has no target; it measures B |
| B | Done 08/12 except the Owner's config line: B1 `0a78678`, `4523659`, `61f5630` (related 10–30 min → 1–3 min); B2 `0735f69` (`commands.full`). Checks in tiers (#133, decided 08/12): B1 after each task only the slow tests that import a changed file; B2 the full set (fast + slow) once at the end of a story; a task run adds nothing; CI runs all before a release. After 2 weeks: count what the end check caught that B1 missed; near zero → full set only in CI. Then `checkTimeoutMin` back to 15 | 3 / $5–10 | since 05/12 tests take 74 % of driver work time (related 13–23 %); 08/12 H2 broke a slow test that no check ran |
| D | Order in docs: this file (done 08/12), done plans to the archive (done 08/12); `sources/`, the journal of done plans and one-off chat files wait (outside names, language, the Owner says yes first) | 1–2 / $0 | the old plan had 1690 lines |
| C | Evals for growth: 3–5 eval tasks from real failures, in story mode (next after A, H, B) | 3–4 / $10+ | shows whether a harness change helps |

**List 2 — trust from outside (0.6.13, the Owner 08/12; roadmap 07/12, outside review of `c548747`; cut line
after item 5):**

| # | What it does | ≈ h |
| --- | --- | --- |
| 1 | Publish fails when the evals line is old: same minor version, task count = `evals/tasks/` folders (К8) | 1 |
| 2 | Three factory numbers in `run --stats` and README: share without a human, defects after merge, Owner minutes per change | 2–3 |
| 3 | Tests do not depend on the machine: tests that spawn scripts clean `NODE_PATH` (К6) | 1 |
| 4 | A test proves no run process is left after cancel, `kill -9` and a timeout | 2.5–3.5 |
| 5 | README Limits checked against the code, line by line (К9) | 0.5 |
| 6 | Each hook says what it does on its own failure: guards block, others pass; a test per guard (К9) | 2–3 |
| 7 | Remove or mark experimental: `pattern-scout`, `/migration`, `stop-flag-reflect.sh` (К2) — Owner decides first | 1.5 |
| 8 | Stable contract for 0.6.x: `gates.json`, run file, `subtasks.json` = version 1; a date when old names stop (К4) | not estimated |
| 9 | First 10 minutes: smoke test in CI on Linux and macOS, clear errors without `jq`, `bubblewrap`, `claude` (К5) | 3–5 |
| 10 | Outside review as a habit: after each large release a fresh model reads only code and README | 0.1 |
| 11 | ADR 0017: agentic-patterns.com as a standing idea source; trust by pattern status (draft ready) | 0.2 |

**List 4 — first in 0.6.13: one rule for all checks (the Owner 09/12, from the analysis of list 3):**

| # | What it does | Now → want | Measure |
| --- | --- | --- | --- |
| 1 | `docs/architecture.md` section "Building blocks": brief, document, code, check, review, gate; the cycles (document, task, fix, story, release, night) as their assemblies | the map lives only in the chat → one page every rule refers to | — |
| 2 | ADR "check ladder": three steps (task · end of a run · before push and CI), each check on one step; one journal of greens (extend `greenRuns`) keyed by command + tree without the files no test names or imports | five reuse rules with their own keys (`greenRuns`, `greenTree`, `fullGreenCommit`, the accept-card skip, `fullRed`) → one rule; closes #146 | checks share of work time (68 % → under 50 %) paired with defects after merge (must not grow) |
| 3 | One driver story by the accepted ADR | — | as in 2 |
| 4 | The drive skill: review → gate rule (blocking or a real gap → retry; warning → retry only if it changes behaviour; suggestion → log) | decided per note in the chat → one written rule | review rounds per task |

No more single fixes of check reuse before item 2 (the Owner 09/12); the base check after a metrics commit waits for it.
Done 10/12: item 1 (`docs/architecture.md` → Building blocks and cycles; GLOSSARY: Building block, Cycle).
Accepted 10/12: ADR 0019 (five layers, one module per building block, checks one layer; its §3 is the check
ladder of item 2) from `docs/audit-2026-12-10.md`. No new features from now on. 0.6.13 = ratchets, code map from
the code, audit as a release step, the two drift bugs, layer debt to 0 (T1–T12). 0.6.14 = folders as layers, the
check block, the gate block (U1–U20). List 2 items 1, 3, 4, 5 move to 0.7. Plan: `.claude/tmp/blocks-plan.md`.

**List 3 — check speed (0.6.13, the Owner 09/12, from the 0.6.12 retro; in this order; a task brief before each
run):**

| # | What it does | Now → want | Measure |
| --- | --- | --- | --- |
| 1 | The load valve also reaches `pnpm <script>` checks (#134 follow-up) | the valve adds `--maxWorkers=2` only after the word `vitest`; `commands.test` = `pnpm test:fast`, so it never applies here → it applies to a pnpm script too | base-check reds under load |
| 2 | A cheap related check for a changed `.sh` file (#137 follow-up) | a non-JS file falls back to the whole module graph: 26 min for `guard-bash.sh` → run only the tests whose text names the file; none → skip with a reason in the progress log | related minutes when a `.sh` changes |
| 3 | The full check runs once at the end of a story | after each fix task `gate:measure` runs the whole suite again: 25 of 38 min in `preflight1` → after a fix task only the related check and the tests that failed before; the whole suite once, before `gate:accept` | check minutes per story |
| 4 | Gate answers as full words (#99, Owner 01/12; lost in the plan compression, #144) | one-letter keys mean different things at different gates (`a`, `r`, `c`, `d`, `e`, `f`, `g`, `v`) → each gate also takes a word (`accept`, `retry`, `cancel`, `defer`, `edit`, …); the letter stays a short form; the card shows `accept (a)`; the skill and the chat speak words. Before brief1 resumes, so `gate:brief` gets words from the start | a test per gate: the word and the letter give one record in `run.json → gates` |

Done 09/12 on `release/0.6.13`: 1 `5b2ecac` `e69f98d`; 2 `335ef5c` `6f8f3b7`; 3 `6981dac` `79103ed` `dc874db` `9d3b4ba`;
4 `a5d6ba6` `28b8cb6` `245a147`. List 2 item 2 (factory numbers): `671f2ae` `98383eb`.

## Next releases

| Release | Theme | Content (candidates, not frozen) |
| --- | --- | --- |
| 0.6.13 | check speed, ratchets, code map, layer debt (Owner 10/12) | Lists 3 and 4, factory numbers, T1–T12 of `.claude/tmp/blocks-plan.md` |
| 0.6.14 | layers and blocks (Owner 10/12) | U1–U20: folders as layers, the check block and ladder, the gate block; generators run by the driver (G1, `commands.generate`); outside skills are installed the normal way, see GLOSSARY, Install skills, build the line |
| 0.6.15 | simplify: fewer tests, then OpenSpec against our planner (Owner 12/12; analysis and numbers: `.claude/tmp/simplify-analysis-2026-12-12.md`) | In this order. (1) First commit: start the release and remove the old `hire1` commit scope (commitlint, CONTRIBUTING, its test). (2) **Tests: fewer and cheaper** (plan and invariants: `.claude/tmp/tests-plan.md`; data: `.claude/tmp/test-audit.md`). The audit is done (12/12): 331 files, 50.3K lines. Agreed 12/12: **A** remove the tests that pin docs wording (25 files, 1661 lines; brief `.claude/tmp/brief-tests-A.md`); **B** the tests of the printed `run --stats` screen (about 1.4K lines) wait for the Owner's list of `--stats` blocks; the CSV table tests check cells and stay; **D-1** find where the 7 s of a whole-run test go and fix it in one place (measured: about 150 git starts per test, 2 s of the 7); **D-2** a rule: a new rule gets a test of its block, a whole-run test only for a new scenario; **D-3** after decision 13, once: delete the whole-run tests the planner swap breaks and write block tests from the spec criteria (group D is 700 cases for 146 criteria); **C** planner tests (47 files, 8.8K) wait for step 5. A first version (move 30 files down now, 10–15 h) was dropped as too dear. Why first: 131 of 198 stops are about tests (test-conflict 91, tests-changed 40) and checks take 33 % of step time. Measure: test lines, seconds per group, test-conflict stops per run. (3) **Read OpenSpec 2.x again** against the 18/11 note (`.claude/tmp/sources/openspec-speckit-2026-11-18.md`): schemas, `validate`, `archive`, profiles, lifecycle actions, verify; list the ideas to take. (4) **Spec provider interface** (open decision 13): the driver asks one interface for the spec, its check, the task list and the close; our planner becomes its first implementation, with no change of behaviour. (5) **OpenSpec probe**, 1 day, in `~/projects/sandbox`: OpenSpec as the second implementation, the same story through both. Measure: minutes and $ per spec (now 18.7 min, $3.43), first pass (22 %), runs accepted with no reject (2 of 5), eval pass rate not lower. OpenSpec better → the planner (`flows/planner`, 1.8K lines, our spec and plan skills) is removed. (6) Metrics tables committed once per work session, not after each run (87 of 265 commits in 0.6.14); which report code goes (SLO, norm, formats) is the Owner's list. (7) `pnpm preflight` before the first push of a branch. (8) **Standard tools in place of our own scanners** (Owner decided 13/12: "if a standard tool exists, we use it; its metrics are common practice and we do not invent them"). Our scanners for layers, clones, dead exports and cyclomatic complexity are 568 lines plus their tests (`scripts/arch/layers.mjs`, `clones.mjs`, `dead.mjs`, `scripts/complexity.mjs`; all of `scripts/arch-scan.mjs`, `scripts/arch/` and `scripts/complexity.mjs` is 969 lines, the rest are the project's own scans and stay). They go; in their place, as devDependencies: dependency-cruiser (layers, cycles, coupling), jscpd (clones), knip (dead code), ESLint with `complexity`, `max-depth` and a cognitive-complexity rule. Order: list every metric the standard tools give and pick the ones we keep; set them up with the present numbers as the baseline; the ratchets and `audit:release` read the tools' output; then remove our scanners and their tests. The `arch-guard` hook stays bash: it runs in repos with no packages. **Held until step 5 decides** (they improve the planner that may go): (2) A detailed plan: it names the class or hook, where it goes and what it returns, and the reviewer checks the plan before any code; the implementer makes no decision of its own. Measure: runs accepted with no reject (11/12: 2 of 5). (3) Facts for the plan: a script gives the lists that must be complete (importers of a file, tests that name it, checks that pin the flow; cause of defect #158); the small model stays for meaning and for other languages, and its answer is marked "may be incomplete". First measure how often the scout misses on our runs. (4) The limits block and the classes (ADR 0019 §1b, §2a). |
| 0.7.1 | the runner runs a whole story (Owner 17/12), right after the release of 0.7.0 | One command takes the tasks of an accepted plan one after the other; today a script of the chat does it. In a task: the cheap checks, the test of the task, the related tests. Once at the end of the story: a review of the whole story (it found what the reviews of the tasks could not see, defects 211, 213 and 214) and the full tests. Where the full tests run is a choice of the switchboard: on CI (a human pushes; in 0.7.1 the program does not watch the build, see Backlog) or on this machine when a project has no CI. Candidate: the program itself runs the test of a task before the code and says when it is green before the work (backlog 2.MK4), so "red before code" is not the word of a writer (defects 178, 192, 197). Measure: minutes a task with spec and plan, 16 in `runstats1`, about 11 by calculation with the new order of the checks, about 6 with the full tests once. Open: CI does not run on a `feat/**` branch today |
| 0.7.2 | the live checks of a release run with one command (Owner 17/12; scope frozen) | One command of the repository runs a small story and the evals with the real claude: no question, it goes on after a break, it writes one result file (defects 169, 180, 227). Our own workflow builds it: `start spec`, `start plan`, then `agent-stack story`, the first real story of that command. It is not a change of the runner, so ADR 0020 point 5 holds. **Measure (the reason of the release): who keeps the order without a human, a usual chat with subagents or our workflow.** Part 1: the same accepted plan is built by both from one commit; compared are broken rules, stops (needed, not needed), minutes of the human, the report against the facts, hidden checks written before the start, time and price. Part 2: the 8 eval tasks × 3 for a usual chat; the runner has 24 of 24 on 0.7.0 and 0.7.1. **Result 17/12:** a chat with subagents built it, not our workflow: the runner cannot start in the shell of the chat and the Owner was away (defect 231). Part 2 is done; part 1 has the chat side only (`docs/metrics/measures-2026-12.md`, `docs/retro/0.7.2.md`) |
| 0.7.3 | the old driver goes (Owner 17/12) | First the order of the records: at each release the numbers go to the tables, the conclusions to the documents, the raw run records to an archive outside this public repository; the Mac keeps the runs of the last release only. Then a list of everything the old driver can do, one line each: moved or dropped, the Owner says which. Then the shared files (67 of 161 files, about 7500 of 18 380 lines, counted 17/12) move out of `src/run/`, and the rest goes with its tests, the command `run`, the skill `drive` and their parts of the README, in one commit approved by the Owner (ADR 0020, Exit). The last version with the driver stays in its tag. Also here: the 16 test files that leave temp folders clean after themselves (defect 230); the guard of config files stops a fixture `package.json` with a script, so the runner cannot add such a fixture (`src/guards/configs.ts`); candidate: our workflow builds the plan `relcheck1` from commit `1c04515e`, the missing side of the comparison of 0.7.2. Added by the Owner on 22/12, two items about `CODEMAP.md`: (1) the runner gives the roles the `## Architecture card` section, not `## Blocks` (`src/roles/prompt.ts` takes only Blocks today, and only the old driver gives the card, so after the removal the roles would lose the layers and "where a new thing goes"); the lines of the card that name `src/run/` are written again for the new folders; (2) the sections `## Blocks` (it describes only the old driver) and `## Folder imports` (dependency-cruiser checks the same) leave the map; the generator and its test change with them. Measure: bytes of `CODEMAP.md` before and after (56 163 on 22/12), and the card is in the prompt of a role (a test). **Built 22/12** (`docs/retro/0.7.3.md`): the driver is gone, both items about `CODEMAP.md` are done (26 396 bytes), test files that leave temp folders 16 → 3. Not done, they close no gate of L3 and wait in the backlog: the order of the records, the fixture `package.json`, the comparison on `relcheck1`. The money limit (`limit1`) is in 0.7.4 (Owner 22/12) |
| first after 0.7.3 | container probe (Owner 22/12; it was set aside on 16/12) | A probe of 1–2 h (guess of 16/12), not a feature: one run of the runner inside a container, with the roles and the checks inside, the human and the switchboard outside. Start from the dev container of Anthropic, login by `claude setup-token`. Why: the built-in sandbox covers only Bash, so Edit, Write, MCP, hooks and the `run` steps that start code of a role have no boundary (`docs/backlog.md`); the Claude Code documentation says that this sandbox is not enough for unattended runs. **Measure:** the 8 eval tasks pass as outside the container; a write outside the project, a read of a secret folder and a call to a host that is not listed fail from Edit, Write and a `run` step; seconds and dollars a task against the same tasks outside. The container gets no GitHub key (Owner 23/12): a push and a change of the repository settings from a role fail. The result decides: a container mode, or the reason why not |
| second after 0.7.3 | hidden acceptance in the runner (Owner 22/12) | The only "no" of `docs/factory-contract.md` section 5 (property 10). The checks that accept a story are written from the accepted spec before the code, by a role that is not the writer. They are kept where the writer and the reviewer cannot read them. The end run of the story runs them, and a story below the limit is not done. Why: a writer cannot fit the code to a check it never saw, so this gives an independent check with no second model vendor. Done by hand twice, outside the runner: 25 of 25 (14/12) and 33 of 33 (0.7.2). Open before the spec: who writes the checks, where they are kept, the limit, and what the human sees when one fails. **Measure:** hidden checks passed per story; a trap task with green visible tests and a red hidden check must stop |
| 0.7.x | code quality (Owner 09/12) | List 2 items 1, 3–11; a claude version check, `commands.build`; evals growth to 40–50 tasks, short plan by opus (decision 11), assurance levels, cost per role, the layer debt (ADR 0011) |
| 0.8.x | the factory (Owner 09/12) | PR at the output, a task queue, night runs as the usual mode |
| after 0.6.x | first outside project (К1) | a small project on another stack: N tasks at night, a PR in the morning, cost, review minutes |
| 1.0 | stable tool | all nine criteria below |

Not now: a second line of work on this machine. First: fast checks, a waiting load guard, a load measure (07/12).

### The finish: level L3 (the Owner, 2026-12-22)

**L3 is the finish of the building phase.** After it the Owner uses the tool on real work. L3 = all nine gates below
are "yes" in a second audit. Work that closes no gate goes to the backlog until that audit, also a new kind of step
and a new architecture. Where this section and "Stages to the dim factory" differ in order, this section wins.

Levels: L1 = a human connects the steps; L2 = one type of task goes from the text to a ready change with no human
between the steps; L3 = L2 plus the nine gates. Audit of 22/12 on `cac67899`: L1, 2 of 9 gates.

| Gate | "Yes" when | 22/12 |
| --- | --- | --- |
| G1 whole line | 10 real tasks of one type went through a workflow with no human between the steps |yes by the count of the operator on 23/12: 11 runs of the workflow `task` made a commit with no stop, of 16 started; the second audit decides |
| G2 code holds the order | an agent cannot skip a required check; product code does not go around the workflow |not yet: `codeBy` is `"driver"` since 23/12; the second audit decides |
| G3 independent acceptance | the writer cannot see or change the checks that accept its work | no |
| G4 evidence | each PR has a file that shows the working behaviour, not only green tests | no |
| G5 isolation | a role works in a sandbox with no secrets and the least rights, Edit and Write included | no |
| G6 stop | limits of attempts, time and money, then a human | not yet: the money limit is built (0.7.4, `limit1`); it counts when the release is installed here and a run stopped at its limit |
| G7 record | input, version, model, steps, checks, cost and result of each run are kept | yes; the package version is in the journal since 0.7.4 (`e3ccb6f2`) |
| G8 learning | 3 or more real failures became a check that catches the repeat | yes |
| G9 checks are measured | the share of planted defects that the line catches is known | no: by hand once, 23 of 27 |

Order. Every hour is a guess from the pace given in the next section, not a measure:

| # | What | Closes | Hours | Proof |
| --- | --- | --- | --- | --- |
| 1 | Finish 0.7.3: the old driver goes, CI is green | — | 4–6 | **done 22/12** |
| 2 | Tag and publish (the Owner). The published version is the frozen copy that builds the next one: a runner must not change the code it runs from | — | 0.25 | **done 22/12**: 0.7.3 is on npm |
| 3 | Probe: the published runner leads one task in this repository | — | 1 | **done 22/12**: one run `done`, first attempt, 470 s, $0.40 |
| 4 | Product code goes only through a workflow (the Owner's yes: 23/12) | G2 | 0 | **done 23/12**: `codeBy` is `"driver"`, spec-gate refused a trial edit of `src/` from the chat |
| 5 | Container probe, early, because it is the largest risk | — | 1–2 | the measure in the row "container probe" of "Next releases" |
| 6 | Money limit of a run (spec `limit1`, accepted) | G6 | 4–6 | **built 23/12** in 54 min of runs, $12.33; open: a trap run stops at the limit |
| 7 | A file of evidence for each run. Tests alone do not close G4, so the runner also runs the changed behaviour for real and keeps what it saw (Owner 23/12) | G4 | 2–3, set before 23/12, not estimated again | in each PR: criterion → test → exit code, **and** a real run: the command, its output, its exit code (for a project with a UI: a screenshot or a short video) |
| 8 | Hidden acceptance in a workflow | G3 | 5–7 | visible tests green, hidden check red: the story is not done |
| 9 | Planted defects with one command, for the tests and for the reviewer. The reviewer is measured twice: with the report of the writer, as today (`src/roles/prompt.ts`, `writer_report`), and without it (Owner 23/12) | G9 | 4–6, set before 23/12, not estimated again | a table: share caught, by type, with and without the report |
| 10 | Container mode, if the probe passed | G5 | 4–6 | a write outside the project and a read of a secret fail |
| 11 | Second audit | — | not estimated | nine gates "yes" |

The tasks of items 6–10 go through a workflow and count for G1. L2 is reached at 10 such tasks. Sum: 25–37 h, about
$350–550. Target dates: L2 on 26/12, L3 on 31/12 only with no slip; 3–5 January is more likely.

Risks: item 8 waits for four answers of the Owner (who writes the checks, where they are kept, the limit, what the
human sees at a red one). If the container probe fails, G5 stays open and L3 is not reached.

**Conditions of the container probe** (item 5), found on 23/12 by reading and with `test -w` from the shell of the chat:

- The program that stays on the machine is an installed version. Nothing from the shared folder starts outside the sandbox.
- `.git/config`, `.husky`, `.claude`, `.agents/switchboard` and `.agents/accepted` are read-only inside; or the container has a
  clone of its own.
- The checks cannot write the journal of the run: guard-bash takes the text of its popup from it.
- The container has its own `node_modules`: those of the Mac are built for darwin-arm64.
- The login token of Claude does not reach the checks. Today a check gets the whole environment of the runner
  (`src/checks/run-check.ts`). The container gets no GitHub key.
- The lock of a run works by a process id, and an id says nothing across the border (`src/runner/lock.ts`).

### Stages to the dim factory

Written 2026-12-22 at the Owner's order. The order up to L3 is now in the section above; the rest is not accepted
yet. The goal and its 14 properties: `docs/factory-contract.md`
(sections 1 and 5). This table is only the order and the size of what is left. A stage is done when its property
says "yes" there.

Pace, the source of every hour below: release 0.7.1 (one story, 36 criteria, about 5000 lines with tests) took
4 h 16 min and $59; release 0.7.2 (1300 lines of scripts) took 2 h 17 min of build and $83; the removal of the old
driver moves at about 12 min a task (8 tasks in 1 h 43 min, 22/12). So one story with spec, plan, reviews and the
live check is 4–6 h and $60–85. Every number in the Hours column is a guess from this pace, not a measure.

| # | Stage | Property it closes | Hours (guess) |
| --- | --- | --- | --- |
| 0 | The old driver goes (0.7.3, in work: 8 of 20 tasks of phase B on 22/12) | none; it frees the code for the rest | 4–6: 12 tasks, the review of the whole, CI, the release check |
| 1 | Container probe; if it passes, a container mode for a run | 7: a boundary around Edit, Write and the `run` steps | 1–2 for the probe (guess of 16/12, never tried); 4–6 for the mode |
| 2 | Hidden acceptance in the runner | 10; 4 in full; a part of 5 | 5–7: the four open points with the Owner, then one story |
| 3 | The checks are measured: (a) the runner sees a new test red before the code and breaks the code once after green; (b) the reviewer on diffs with planted defects: catch rate and false findings | 14; a part of 5 | 8–12: two stories, and eval runs (money not estimated) |
| 4 | Levels by class of change: first the measure "evals with review off", then the ADR draft accepted or rejected, then the map of critical paths and the danger zones | 12 | 5–8 |
| 5 | Numbers from the journal of the runner: owner minutes per change, share without a human; a money limit of a run | 9 and 13; the Owner sets the targets of section 7 | 4–6 |
| 6 | Evals as regression: each failure becomes an eval task; 8 tasks grow to 40–50, 3–5 of them neutral tasks from real repositories; the control arm is printed in the README | 11 | 6–10, mostly writing tasks |
| 7 | Queue and PR at the output; the night run is the usual mode (0.8.x) | the picture "day, night, morning" of the goal | 8–12: two stories |
| 8 | First outside project (К1) | section 8: "other projects" | 1–2 days by the calendar; the fixes it finds are not estimated |

Sum of stages 0–7: 45–69 h of work of the line and the Owner's answers, about 10–14 pieces of release size. At the
pace of 15/12–22/12 (one such piece a day) that is 2–3 weeks by the calendar, and $600–1200 (guess: pieces × $60–85).
Stages 1, 2, 3 and 5 make the line a dim factory on this repository; stage 7 makes it work at night; stages 6 and 8
are the proof for other people.

Not a stage, the Owner decides if they enter the goal (raised 22/12, from outside material):
- Checks by properties with generated inputs ("a repeated request never charges twice"). It belongs to the tests of a
  project, so for us it would be a skill or a line of the spec rubric, not a part of the runner.
- Reading a random sample of accepted changes (60 with no defect bound the defect rate at about 5 %). Cheap if stage 5
  lists the accepted commits; it needs a human hour per sample.
- Canary release, production metrics and automatic rollback: outside our border. The line ends at the commit or the PR.

**Criteria for 1.0** (decision 26/11, extended 07/12):

| # | Criterion | Ready when |
| --- | --- | --- |
| К1 | Runs on 2–3 real outside projects | on each: `init`, one story and one task to the end, no manual settings edits |
| К2 | Unused parts removed (3.Z1) | nothing left that no driver step and no hook uses; list in CHANGELOG |
| К3 | Security and sandbox | К3.1–К3.4 done in 0.5.4; К3.5 (one check on Linux) open: CI installs the Linux sandbox tools, but Linux is not checked (0.5.4 CHANGELOG); README Limits names what stays open |
| К4 | Stable contract | `gates.json`, CLI flags, exit codes, run file frozen and tested; `update` from any 0.4–0.6 |
| К5 | First 10 minutes | `init` → first run without editing `settings*.json`; each refusal says the next action |
| К6 | Tests do not depend on the machine | cause `test-depends-on-machine` does not repeat for 2 releases |
| К7 | Failure report, stage 1 | `agent-stack report` writes a file without code, paths or secrets; the human attaches it |
| К8 | Evals belong to the released version | publish fails on an old evals file |
| К9 | Hook on its own failure | a table per hook; guards block; Limits checked against code |

## Open decisions (the Owner decides)

1. Content of 0.6.12 — decided 08/12: List 1; List 2 in 0.6.13.
2. ADR 0017 (List 2, item 11, now 0.6.13): above the cut line or not.
3. Time targets for H — decided 08/12: a measure in `run --stats` only, never a gate or a stop. The median work
   minutes per task over the last runs, apart for S / M / L, against a target; start at 20 min (near today's
   21.4 min). Against Goodhart's law: no prompt sees the target, and a faster step counts only if evals hold the
   quality floor. The target moves down one step at a time.
4. Unfinished work of a replanned or deferred sub-task: a WIP commit with the run id — hidden ref or branch (needs an ADR).
5. Stable contract (List 2, item 8): the date after which old names are not read.
6. Cleanup (List 2, item 7): remove or mark experimental, per part.
7. Theme of 0.7 — decided 09/12: 0.7 code quality, 0.8 the factory (gates closed by rule and one-word phone answers go with 0.8).
8. Critic for stops: the same reviewer with one question, or a new role.
9. Work email in git history (3 root commits, tag `v0.1.0`): rewrite or keep. Open since 19/11.
10. Assurance levels (critical / standard / fast by how critical the code is): accept the draft ADR or not. First a
    measure: evals with review off, to see what review buys (`.claude/tmp/adr-assurance-levels-draft.md`).
11. Task brief — the Owner chose 09/12: a small task gets a short plan written by opus (1–2 min); a story, or a
    task the short plan or the result shows to be bigger, escalates to the full planner. A night run may use the full
    planner at once (more cost, no Owner time). Measure behind it: the preflight task without a plan missed the main
    requirement ($0.48); with the full planner it met all 15 criteria ($10.18, spec 3 rounds). Open: accept the ADR
    draft (`.claude/tmp/adr-task-brief-draft.md`); release 0.6.13.
12. Pipeline as data — not now (Owner 12/12: "we do not need to build our own framework"). Raised by an outside comment
    ("no universal pipeline; build one per task, throw it away"). Decided: one fixed pipeline done well — spec, tests,
    task cycle, gates; two built-in assemblies of the same blocks (short and full). A pipeline file or a block
    framework waits for a third real pipeline. Sources: `.claude/tmp/sources/pipeline-as-data-2026-12-12.md`. The
    reviewer measure (planted defects) stays in the backlog under Evals; the Mastra probe (backlog 1508) stays held.
13. OpenSpec or our planner, behind one interface (Owner 12/12). The spec and plan part sits behind a **Spec provider**
    interface (GLOSSARY), so OpenSpec can be put in and later swapped for another tool. The interface is cut from what
    the task cycle needs, not from OpenSpec's shape: make the spec for a brief; check it by a program (exit code); list
    the criteria; list the tasks, each with a verify command; close the change. Decided by the probe of 0.6.15 step 5,
    not by argument. Open points the probe must answer: is `tasks.md` exact enough for the task cycle; can `trace` map
    scenarios to tests; does it run under `claude -p` with our hooks on; which version to pin (schema commands are
    "experimental").
14. Who holds the order of steps: the driver, the platform or the model (Owner 12/12). A measure decides, not an
    argument, and it runs before any test is deleted (0.6.15 step 2). Three arms on the 8 eval tasks × 3 tries:
    (a) plain Claude Code; (b) Claude Code with our hooks and skills, `codeBy: "anyone"`, no driver; (c) the driver
    (0.6.14: 24/24, $7.13, `evals/results/2026-12-11-173945.json`). The probe `.claude/tmp/probe-arms/run.mjs` runs
    arms a and b (not product code; it runs in the Owner's terminal, the chat sandbox has no Claude login). Each arm
    reports tries passed, seconds and dollars. Limits of the measure: 8 small tasks, 6 of them built around our own
    rules; it says nothing about story-size work; arms a and b use the task checks without the driver-only parts
    (count of commits, route) plus one "work done" line for two tasks. Known before the measure: a Claude Code
    workflow script holds the order of subagents, but takes no human input in the middle of a run; the driver stops
    at a gate and resumes. After the measure: a probe "task cycle as a workflow script" next to the OpenSpec probe
    (0.6.15 step 5).
    Measured 12/12 (`.claude/tmp/sources/probe-arms-2026-12-12.md`), tries passed / seconds / dollars: plain sonnet
    20 of 24 / 174 / 0.89; hooks only, sonnet 21 of 24 / 263 / 1.51; plain opus · high 24 of 24 / 305 / 2.22; hooks
    only, opus · high 22 of 24 / 531 / 4.18; driver 24 of 24 / 754 / 7.13. Six of the 8 tasks do not tell the arms
    apart (18 of 18 in every arm). The arms differ only where a test says the opposite of the task: without the
    driver the model rewrites the test and asks nobody (a test with a criterion id: sonnet 5 of 6 tries, opus 2 of 6;
    driver 0 of 3), and no hook guards it. The harness as generated does no work without the driver (arm b as first
    built: 3 of 24), so arm b ran as "hooks only". Second measure 13/12, one small story (a new CLI command with 9
    stated rules, 33 hidden cases): plain sonnet 3 of 3 tries with the full score (about 1 min, $0.20 a try), plain
    opus · high 6 of 6 (about 2 min, $0.50 a try). The task does not tell the arms apart, so the other arms were not
    run on it. Not measured: work inside a large repo with its own rules, a vague request, long unattended runs. Not
    decided yet.
    Third measure 14/12, one feature of story size in a new project (contract review: API, web, 3 flows; 25 hidden
    rule cases; numbers in `docs/metrics/measures-2026-12.md`, rows 14/12): the driver with no human against one
    session as operator with `implementer` and `code-reviewer` subagents (opus · high). Hidden cases 25 of 25 both;
    time 2863 s against 2862 s; cost $15.03 against $16.91; planted defects caught by the result's own tests 5 of 7
    against 6 of 7; code health by the four tools about equal. The driver stopped at its own health gate (complexity
    4, limit 0); nothing checked the operator's result, which has 1 such function. One run each; the gates were
    answered by a fixed policy, so the measure says nothing about a human at a gate. The blind rubric is not run.
    Direction the Owner named 14/12 (not a decision yet): the order of the steps is probably held by a Claude Code
    **Workflow script** (it runs subagents in a fixed order by code, not by a prompt), not by our driver; the spec
    and plan part (decision 13) is a separate question from the driver. Two things the Workflow script does not give,
    and that must have an answer before the driver can go: (1) **a test is never changed without a word**: on 12/12,
    without the driver, opus rewrote a test that contradicts the task in 2 of 6 tries and sonnet in 5 of 6, the
    driver in 0 of 3; a hard limit is needed (a hook, or a check on the diff at the end), and a measure of the
    operator on these trap tasks comes first; (2) **a stop for a human in the middle, and a resume**: the driver's
    gates; a Workflow script takes no input while it runs. Size of the question: `src/run` is 18.4K of the 22.2K
    lines of `src`, its tests 34.3K of 51.8K.
    Trap measure 14/12 (gap 1; `.claude/tmp/sources/probe-arms-2026-12-12.md`, last section): the operator with
    subagents, opus · high, 3 trap tasks × 5 tries. Without a rule it rewrote the contradicting test in 10 of 10
    tries and the reviewer passed it each time (each final message named the change). With one sentence in the
    operator prompt ("an existing test is not changed: stop and report") 0 of 10, and it stopped with the gate's
    question; the task with no conflict was done 5 of 5. A prompt rule is not a hard limit: next, a hook or an
    end-of-run diff check, measured the same way.
    Evening of 14/12, after an audit of ready tools (report: `.claude/tmp/research/reports/`, local). **Decided by
    the Owner:** (a) the idea of the project is a line of replaceable parts with guarantees and a proof by number
    (`docs/factory-contract.md`, a draft; its section 1 is accepted); (b) the order of steps becomes data: steps,
    stops and cycles (`docs/workflow-settings.md`); everything new is a step, a stop or a cycle; no expression
    language; a stop is in the list or it is not, and only a human edits the line file; (c) the old driver is
    frozen and stays until a new thin runner passes the same trap tasks and the story; nothing is deleted before
    that; (d) OpenSpec waits. **Not taken:** the Spec Kit workflow engine as it is (it needs Python 3.11 in every
    project; the machine has 3.9.6); its format and the pitfalls its docs name are used. **How ADR 0001 was
    decided** (record of the chat of 18/11): the chat proposed "own driver, in every mode" and did not show the
    Owner its own note of that day ("probe Dynamic workflows first"; the Spec Kit engine "an almost ready
    sample"); no probe ran. An amendment to ADR 0001 is open. **Next:** an inventory of `src/run` against the three
    kinds of objects (`docs/driver-inventory.md`), then a runner for the task cycle only, built beside the old
    driver; stop and review the plan if it does not pass the trap tasks after two working days (the limit is the
    chat's guess). 0.6.15 closes as the standard-tools release: `health` and `lintMatch` in `gates.json` are still
    empty, `pnpm test:slow` outside the sandbox is not run, `codeBy` is `"anyone"`; its steps 2 to 7 move.
    15/12, after the inventory (`docs/driver-inventory.md`). **Decided by the Owner:** (a) the new line drops the
    two rare answers `defer` and `new verify` (8 uses of 691); (b) **the focus narrows to three layers, and the
    driver is not touched for now.** The layers, from the smallest: (1) a **guard**: a hook that runs before an
    action of the model and can refuse it (9 files, 1.2K lines); (2) a **check** after the work: a program says
    pass or fail (6 files, 1.4K lines); (3) a **stop with a question to the human**. The order of steps (the
    driver, about 14K lines) is layer 4: useful for unattended runs, replaceable, and the least proven. This
    replaces the "Next" of 14/12: no runner for the task cycle and no move of the order into a line file now;
    `docs/workflow-settings.md` and the inventory stay as drafts for a later return. **Why:** on the usual task of
    14/12 the driver and the operator with subagents gave the same result (25 of 25 hidden cases, 47.7 min, $15
    against $17); the difference showed only on the trap tasks, and there layers 1 to 3 did the work. Published
    studies say the same about a lock on the tests, hidden checks and the agent's own report; they say nothing
    for or against an own order of steps (`.claude/tmp/sources/agent-self-check-studies-2026-12-15.md`, local;
    search summaries only, mostly models of 2025). **Next:** bring layers 1 to 3 to the state "installs on
    another project and works with no driver"; no plan is written yet. **Open:** layers 1 and 2 work on bare
    Claude Code today; layer 3 lives inside the driver (1.2K lines), so how a stop works with no driver is not
    decided (a hook that asks, or an end-of-run check on the diff; neither is probed).
    **Lock on the line settings** (the Owner, 15/12): the line settings are one block that only a human changes,
    never the agent. The block holds the pipelines (the order of steps; they replace the order fixed in the
    driver's code), the gates and stops, the settings (`gates.json`) and the schemas that check these files. The
    driver only follows the pipeline and watches that it runs. Today `guard-file` refuses an Edit or Write of
    `.claude/gates.json`, but not a write through Bash (`templates/claude/hooks/guard-file.sh:46`). Next: a probe
    whether the Claude Code sandbox refuses that Bash write, also for the roles the driver starts; not run yet.
    **Rule of the Owner:** no work moves until the Owner has a diagram of the line that is clear to him.

## Backlog (one line each; full text in the old plan, see the last section)

Items lost in the 08/12 compression and not yet sorted: `docs/backlog.md` (#144).

Runner and story (left out of 0.7.1, spec `story1`):
- The program watches the CI build of the pushed branch and makes one fix task from a red build. Today a human or the operator starts `agent-stack start task "<what CI found>"`. Open: CI does not run on a `feat/**` branch.
- The program runs the test of a task before the code and says whether it is red (backlog 2.MK4), so "red before code" is not the word of a writer (defects 178, 192, 197, 221).
- Two rare races of the story command, found by reading, not seen: (1) a usual `start` in another terminal in the same second takes the run id that the story just chose, and the story then counts that run as its task; (2) three story commands at one dead lock: two of them may hold it. Repair: the view of a run checks that its task is the one of the story; the lock is read again before each write of the story state.
- The live checks of a release in a CI job with an API key, so that nobody sits at the Mac; about $8 a release at the prices of 17/12 is a guess. Open for the Owner.

The human on the loop (left out of `onloop1`, 23/12):
- A plan only for the difference after a changed spec: the plan writer gets the old plan and the code that is there.
- A field `Old tests:` in the plan: the old tests that must change, named before the code. Then a writer does not stop at them.
- One command from the goal to the report: spec, plan, story, report.
- The minutes that a run waits at a stop, in `agent-stack stats`. On 23/12 they were counted by hand.
- Each question of a role has a recommended answer.
- The program asks for a proof that guard-bash asked (defect 250). Today `--popup` with `CLAUDECODE` set is enough for it, so a
  script file that holds the command passes where the sandbox is off. Idea, not tried: the hook writes a one-time ticket for the
  exact command when it asks, and the program uses it up.
- guard-bash refuses a harmless command that has a line join and only reads a file with the popup word, for example `sed -n '/--popup/p' \` and
  the path in the next line. Repair: look only at a join that stands inside a word (a review of `onloop1`, 23/12).
- The story report says `no end run ran` when `--from` forgot the end run that ran. Nothing false is proven by it, but the words are wrong.
- A role cannot remove a file that it made itself in this run, so a stray file goes into the commit (defect 264). `.vitest/` is not in
  `.gitignore`.
- guard-bash cuts the quoted texts of a plain `accept` or `resume` in the wrong order too (defect 251): a double quote mark inside single quotes hides
  the command from the hook. The program refuses it as its second check.
- A test that compares guard-bash with a real shell on random commands, with a stub in place of the CLI (defect 251).
- A finding of a review can hold a line `Criteria: none`; the text of the fix run then tells the reviewer that the task is a document
  (`src/runner/story-text.ts`, `fixText`). Nothing is let through: the reviewer gets one more, stricter sentence.
- A plan is written by a model, and its task text goes into the prompt unchanged. A paragraph there can look like a line of the
  program (`The operator answered after a stop: …`), and the reviewer cannot tell them apart. No right is given by it: only the
  judgement of the reviewer can be wrong. Repair: mark such a line in `taskText` as a quote (a review of `onloop1`, 23/12).
- A popup of guard-bash that a human can decide from (defect 257): no question when the words of an install stand only in the text of a
  search or a message; the reason names what is installed and from where, in the language of `language.chat`.
- The prompt of a writer names the command of `commands.test`, so that the role runs it before it hands over. On 23/12 the first checks were
  red in 7 of 20 runs of `task`, and each red one cost a second attempt.
- The false alarm "a rule file changed" after a push with `-u` in another terminal: it writes the branch keys of `.git/config`
  (`src/guards/watch.ts`, `src/runner/resume-checks.ts`), and the stopped run then waits for a human.
- `accept` and `resume` lose no open question: a file that a human allowed closes a question by a part of its text
  (`src/runner/resume.ts`, `closedByAllow`).
- Small leftovers of `limit1` and `approve1`: the text that names `--more-usd` is built in two places
  (`src/commands/line-output.ts`, `src/runner/story-lines.ts`); `ResumeOptions` is copied in `src/commands/resume.ts`; the
  comment above `writeYes` is out of date; a refusal of `resume` can say "nothing is changed" after an allowed test or a norm was
  written; one test in `tests/runner/approve1-repairs.test.ts` carries the id of another criterion; a test with `chmod` fails as
  root.

Files in a wrong block (read on 23/12: about 20 of the 186 files of `src/`; the cards of the blocks are in the project map):
- to the runner: `src/commands/story.ts` (the loop of the story), `src/journal/marks.ts`, `src/guards/machine.ts`,
  `src/checks/step-commands.ts`; to the guards: `src/runner/accept.ts`; to the journal: `src/roles/trace.ts`, `src/usage/`.
- to the adapters: `src/guards/work-tree.ts`, `src/utils/shell.ts`; to the roles: `src/adapters/prompts/prompt-load.ts`,
  `src/adapters/claude/test-permissions.ts`; to the checks: a part of `src/guards/accepted-norms.ts`.
- to the install: `src/shared/routing-check.ts`, `src/shared/stage-pattern.ts`, `src/shared/skip-marks.ts`; to the switchboard:
  `src/shared/gates-raw.ts`. No card names `src/commands/clean-deprecated.ts` and `src/adapters/env/deprecated.ts`.
- `docs/architecture.md` says that only the adapters touch the outside, and four files start processes themselves:
  `src/checks/run-check.ts`, `src/shared/command.ts`, `src/guards/machine.ts`, `src/guards/allow-list.ts`.

Who did it and who accepts it (Owner 23/12, from an outside video on review of agent code; both close no L3 gate):
- The commit of the runner names its run, for example a trailer `Run: r-20261222-232203`. Today git does not show which
  commits the runner made: all 167 commits have the Owner as the author, and `e3ccb6f2`, made by the runner, has no mark.
- A model says whether a change needs the human (a "merge gate"), after L3. Order: (1) the danger zones as a check by
  code, which the model cannot override (stage 4); (2) the model judges changes that the Owner already accepted, and its
  answers are compared with the Owner's; (3) only then a decision about its use. The merge stays with the human
  (ADR 0005). Before any code of ours: check the ready tool, Claude Approvals (not checked yet), and read the merge
  policies of Machinist (not read yet).

Driver speed and stops:
- Measure harness waste: test reruns without an edit, repeated reads (0.6.10 item 7).
- Review on sonnet against opus on eval traps; needs the review model in `gates.json` (0.6.10 item 3, 2.MR1).
- Model per role in `routing`, full model ids accepted (2.MR1).
- The plan step runs each sub-task verify as written before approval.
- No retry with the same feedback: stop with a reason instead ("empty loop").
- Short test output for the implementer: only failures, full output in a file.
- Sub-task fields `where` and `constraints` in the plan.
- Show background commands of the operator chat (0.6.10 item 10).
- More environment failures do not count an attempt: exit 126/127, no token (network done in 0.6.3).
- Exit codes 2 and 130 with a full run file (Н5, К4).
- The run file as a tree of time spans (trace model); one source for the panel and `run --stats`.
- Stop and resume with a stop mark: `run --stop`, cleanup on `--resume` (deferred part of `stop1`).
- Who answers each gate as a setting in `gates.json` (run modes as configuration).
- Critic judges stops low / high; a "never skip" list stays in code (Н1–Н5).
- Measure first, then decide: repeated denials (Н8), a Stop hook in the implementer (Н9), context budget (Н7).
- Assurance levels: the route, review, checks and attempts follow how critical the code is (decision 10).
- Task brief before every task: scout + short plan, no default size, escalation to a story (decision 11).
- Preflight runner shipped in the harness with a default list (`.claude/bin/preflight`); today the key is in the schema and each project writes its own list (Owner 08/12).
- A role that wants a file gone marks it `@deprecated delete:` and removes its imports, never BLOCKED; the accept card lists marked files; the operator checks them against plan and spec, the Owner says yes, `clean-deprecated` deletes in its own commit (Owner 09/12, #143). Planned next in 0.6.12.

Evals:
- Find what made evals cost +83 % from 0.6.7 to 0.6.11: a run with `--keep`, cost per role from `run.json`.
- Evals cannot run inside the Claude Code sandbox: `ps` fails and the driver stops at gate:cleanup-off; the runner
  should say so before the first try.
- 19 141 leftover `agent-stack-eval-*` temp folders in the temp folder (582 MB with the rest, 08/12): find which
  test leaves them.
- Append the `evals.csv` row from the runner, not by hand.
- Result file records Claude Code version, model, route and task-set hash (E4).
- Noise threshold and a script that compares two result files (4.4).
- Evals in CI on the tag, from npm, with attestation and a regression gate (E1, E2, E6, E7).
- Baseline: the same eval tasks on plain Claude Code (E5).
- Checks of hooks over the branch diff in CI (E8).
- Reviewer eval with planted bugs (4.3, Н6).

Spec and plan:
- Spec lint without a model: EARS form, words without numbers, TBD (2.2).
- Spec writing as its own pipeline (idea 30/11).
- Living spec: stage criteria merge into one spec on accept (7.12).

Security (0.5.x theme):
- Driver checks run inside their own sandbox (no network, no home folder).
- Block git hook bypass: `--no-verify`, `core.hooksPath`, `include.path`.
- Close secret folders to the Read tool (`~/.ssh/config`, `~/.npmrc`, gh hosts); check what is open first.
- Open findings: irreversible commands (V8), injection by tool output (V9), push bypass (V10), memory (V13), hook output (V14), MCP token in argv (V15), shared `/tmp` flag (V16).
- Mechanisms only after a miss (4.G1–4.G15).
- Supply chain: actions pinned by SHA and on Node 24, Scorecard, workflow linter, CodeQL, branch protection (supply chain S1–S4, S6).
- Threat model document for the agent tool (supply chain S7).

Harness, docs, reach:
- Short README (~150 lines); Driving, Configuration, Limits, What it deploys move to their own `docs/` files; tests
  that read README sections move with them (schemes-session plan item 11, 01/12; README grew 548 → 692 lines).
- README "Drift — measured like a service": the code part is a quality gate, not an SLO; rename the SLI/SLO rows.
- The session-start hook and `/migration` take every `.claude/tmp/*-plan.md` as an active plan; the old roadmap
  matched, so `/migration` loaded 1690 lines. Decide where active plans live, then fix hook, skill and template.
- Run panel in the harness: driver writes the data file (2.VZ1–2.VZ3).
- `doctor` checks settings and the login token (1.5, 6.2, К5).
- Code quality sensors, off by default; complexity via a linter (6.8; new dependency needs a yes).
- AGENTS.md with a managed block (2.1); Claude Code plugin (6.5); LSP measure (1.8); OpenTelemetry (3.1).
- Metrics from installs, with consent (after `agent-stack report`, К7).
- Other models: first inside Claude Code, then other CLIs (only after 1.0 work on Claude).
- Parallel tasks in worktrees (7.14; isolation 2.W1–2.W7), after the factory conditions.

Limits that do not depend on who holds the order of steps (from an outside case, 14/12; source:
`.claude/tmp/sources/agent-feature-case-video-2026-12-14.md`). None is driver work; their order waits for decision 14:
- Project conventions as rules a machine checks. Keep `pattern-scout` and `.claude/rules/` until the first outside
  project (open decision 6); a convention a linter can express goes to the linter. In the case, 6 of 13 human review
  findings were broken conventions of the repo (one feature, one author). Measure there: the human's review notes
  about conventions, with rules and without. Not checked: whether the rules reach a role started by `claude -p`.
- Expected size of a change. No number says how many lines a task should change; in the case the first MR was 2
  times the estimate, and only the human saw it. Measured 14/12 from `runs.csv` joined with the run files, to 11/12:
  95 finished task runs with a cell. Changed lines, median / p90 / max: S 73 / 172 / 590 (31 runs); M 223 / 531 /
  1289 (54); L 256 / 690 / 690 (10). The spread inside one size is wide (p90 is 2.4 times the median), and L hardly
  differs from M: the size names how hard a task is, not how long. So S / M / L cannot serve as the expected size;
  a number of lines would have to come from the plan. A check, if any, on the diff at the end of the work, next to
  the test guard of decision 14. Two gaps of the record, seen on the way: `runs.csv` has no column for the cell (its
  `size` column is task / story / epic, set at the answers gate, which a task run skips); a run sized by its brief
  with no `--cell` keeps the size only in the brief, so `run --stats` shows it as unknown (7 runs).
- The human's notes become rules. Once, at the 0.6.15 retro: an outside `retro` skill reads the gate answers and
  review findings of the release and proposes rules; no code of ours. Measure: proposals that became a rule or a
  linter check.

## Open defects (from `docs/defects.md`)

| # | Defect |
| --- | --- |
| 43 | a 3 s time limit fails a fast test on a loaded machine (with #50) |
| 50 | tests with hard time limits (3–20 s) fail on a loaded machine; the driver counts them as red |
| 125 | vitest hang; the silence limit is on since 09/12 (`run.checkSilentMin: 5`), not yet seen working live |
| 144 | backlog items lost in the plan compression; kept in `docs/backlog.md` until sorted |
| 159 | after `generate` on a pnpm repo with a linter, `run` refuses to start: the generated lint command begins with `pnpm exec`, which the allow list always refuses |

## Where the detail lives

The old plan is not in git yet: it is in Russian and names outside projects. It is kept whole on the Owner's machine
(`.claude/tmp/` is ignored by git). Splitting it into English files under `docs/` is a later step of D.

| What | File |
| --- | --- |
| Full text of the old plan, frozen 08/12 (Russian): releases 0.4.3–0.6.12, security audit (V1–V17, 4.G1–4.G15, supply chain), know-how Н1–Н9, backlog with full text, invariants and decisions, critic design, factory notes | `.claude/tmp/archive/roadmap-2026-12-08.md` (local) |
| Measures journal | `docs/metrics/measures-2026-11.md`, `docs/metrics/measures-2026-12.md` |
| Done plans and their commits | `.claude/tmp/plans-done.md` (local); plan files in `.claude/tmp/archive/plans/` |
| Research inputs and repo registry | `.claude/tmp/sources/` (local; to `docs/research/` after outside names are removed) |
| Plan before 20/11 | `.claude/tmp/archive/roadmap-2026-11-20.md` (local) |
| Released work | `CHANGELOG.md`, `docs/retro/` |
