# CODEMAP — agent-stack

Single-package ESM TypeScript CLI. Where things live:

| Path                     | What                                                                 |
| ------------------------ | -------------------------------------------------------------------- |
| `bin/cli.mjs`            | Executable shim — `import "../dist/index.js"`.                        |
| `src/index.ts`           | Entry point — `program.parse()`.                                     |
| `src/cli.ts`             | Commander command tree: `init`, `detect`, `mcp install/list`, `generate`, `update`, `sync`, `usage`, `run`, `metrics`. |
| `src/commands/`          | One file per command — orchestration; `next-steps.ts` — hints printed after a deploy. |
| `src/detect/`            | `project.ts` — project / environment; `harness-params.ts` — stack (node/python/go/rust), package manager, test/lint/complexity commands. |
| `src/claude/`            | `provider.ts` — Claude Code detection; `harness.ts` — deploy from templates; `update-plan.ts` — the update plan, manifest, seed files, the `routing` block; `hooks-block.ts` — `HOOKS_BLOCK`; `permissions.ts` — the deny and ask entries for the channels past the OS sandbox; `gates.ts` — `gates.json` defaults; `sandbox.ts` — the OS sandbox block for Bash: secret folders, the detected domain list; `types.ts`. |
| `src/run/`               | Pipeline driver (`agent-stack run`): `types.ts`, `schemas.ts` (role outputs: types and checks), `schemas-parse.ts` (role outputs: parsing into typed values), `role-schemas.ts` (their JSON schemas, re-exported by `schemas.ts`), `config.ts` (`gates.json` -> `run`), `store.ts` (run file, lock), `run-file.ts` (run file check), `run-file-fields.ts` (field checks, `Malformed`) and `run-file-records.ts` (record checks: gate, answer, card …), `git.ts`, `checks.ts`, `claude.ts` (one call), `test-permissions.ts` (implement's Bash permission for test files only), `process-group.ts` (kill a child's process group; the set of live child groups), `leftovers.ts` (process io, cleanup), `process-watch.ts` (own process set, watch), `prompts.ts` (loads the grill skill via `loadSkillRules`), `gate.ts` (prompter), `allow-list.ts` (the allow list: reads `run.allowedCommands`, asks `.claude/bin/allowed`), `routing.ts` (the `routing` block: model and effort per task), `spec-flow.ts` (the spec flow names: `merge`, `branch`), `env.ts` (the run environment in `run.json`), `outer-sandbox.ts` (detects a driver started inside an OS sandbox), `errors.ts`. |
| `src/run/engine/`        | The step machine: `index.ts` (`run` start, and the entry points the CLI imports), `resume.ts` (`run --resume`), `cancel.ts` (`run --cancel`), `drive.ts` (what start, resume and cancel share: options, guard, the tree and lock checks, `drive`), `status.ts` (`run --status` and its JSON), `loop.ts`, `transitions.ts`, `context.ts` (`Ctx`, the mode interface), `child-watch.ts` (the watch and cleanup of a spawned child), `driver-check.ts` (the checks the driver runs, the allow list before them), `call.ts`, `end-texts.ts` (the texts the run prints at its end), `steps-{common,implement,check,quick,spec,plan,task}.ts` (common = base-check + the registry), `task-core.ts` (helpers the task steps share), `spec-helpers.ts` and `plan-helpers.ts` (what the spec and plan steps share with their gates: stage, proposal, run branch, spec budget; plan task info, effective list, implement route; they import no step file, so no gate imports a step file), `frozen.ts` (frozen tests), `plan-file.ts`, `role-bounds.ts`, `signals.ts` (`abortOnSignals`: SIGINT/SIGTERM/SIGHUP, kill live child groups when the driver ends), `steps-scout.ts` (the scout step and its entry checks). Gates, in `gates/`: `common.ts` (what every gate uses: `ask`, `recordGate`, the comment after `r`, the cost line), `accept.ts` (gate:accept and its card), `final-check.ts` (what gate:accept and gate:measure share: the final check, the accept source, the fix task), `limit.ts` (gate:limit and its card, + `limit-card.ts`, the card's prompt and answers), `measure.ts` (gate:measure: the final check, full tests, health and trace before gate:accept, and their card lines), `cleanup-off.ts` (gate:cleanup-off), `answers.ts` (gate:answers and the stage-id helpers), `spec-merge.ts`, `spec-approve.ts`, `plan-approve.ts`. The old files `gate-common.ts`, `accept-common.ts`, `accept-gate.ts`, `limit-gate.ts`, `limit-prompt.ts`, `measure.ts` and `cleanup-gate.ts` hold one deprecated line each, to be deleted. Cards: `card.ts` (gate cards), `accept-card.ts` (what gate:accept says of deferred tasks), `defer.ts` (gate:limit `d`), `replace-verify.ts` (gate:limit `e`), `spec-change.ts` (a changed approved spec), `spec-findings.ts` (the spec review findings file). Seeing a run: `progress.ts` (`now.json`, `progress.log`), `timing.ts` (step times, estimate), `watch.ts` (`run --watch`). Shared: `command.ts` (the driver name in hints, the harness floor), `skip-marks.ts` (the one list of test skip marks). |
| `src/run/stats/`         | `run --stats`: `run.ts` (the `statsRun` entry point), `collect.ts` (read every run folder), `count.ts` (per-run counts), `calls.ts` (call outcomes), `time.ts` (time and cost), `slo.ts` (the driver SLO and error budget), `split.ts` (time by step kind, rework), `format.ts` (text and JSON output). |
| `src/run/metrics/`       | The metrics tables and run archive (`agent-stack metrics`): `csv.ts` (`METRICS_FORMAT`, CSV writing), `runs-table.ts`, `steps-table.ts`, `stops-table.ts`, `gates-table.ts`, `calls-table.ts`, `evals-table.ts`, `defects-table.ts`, `health-table.ts` (columns and rows), `archive.ts` (`metrics archive`), `clean.ts` (path replacement, secret scan). Command: `src/commands/metrics.ts`. Docs: `docs/metrics/README.md`; tests: `tests/run/metrics-*.test.ts`, `tests/run/metrics2-*.test.ts`, `tests/docs/metrics1-readme.test.ts`, `tests/docs/metrics2-readme.test.ts`. |
| `src/usage/`             | `logs.ts` — find a project's session logs; `collect.ts` — count real harness events in them; `inventory.ts` — installed parts that never acted; `snapshot.ts` — a saved usage summary (counts and names only). |
| `src/mcp/`               | `catalog.ts`, `installer.ts`, `types.ts` — MCP server management.     |
| `src/utils/`             | `logger.ts`, `shell.ts` (`run`, `runSilent`, `commandExists`).       |
| `mcp/catalog.json`       | Data: installable MCP servers.                                       |
| `templates/claude/`      | The deployed harness: `hooks/` (gates + `gates-lib.sh`), `bin/` (`verify`, `trace`, `health`, `allowed`: `templates/claude/bin/allowed`, deployed as `.claude/bin/allowed`, checks a command against `run.allowedCommands`), `agents/`, `skills/`, `commands/`, `rules/` (empty), `_normative.md` (CLAUDE.md sections). |
| `evals/`, `scripts/eval.mjs` | Regression task set for the driver (not shipped): `evals/tasks/<id>/` (`task.json` + `fixture/`), the runner `scripts/eval.mjs` with its modules in `scripts/eval/`, results in `evals/results/`. Spec: `docs/specs/evals1/SPEC.md`. |
| `tests/`                 | vitest: `claude/`, `detect/` (unit), `hooks/` (shell hooks in temp repos, `fixture.ts`), `e2e/` (`generate` on fresh repos), `eval/` (the eval runner with the fake claude). |
| `dist/`                  | tsup build output — generated, never hand-edit.                      |
| `CHANGELOG.md`           | Release notes per version.                                           |

## Entry / wiring

`bin/cli.mjs` → `dist/index.js` → `src/index.ts` → `src/cli.ts` (commander) → `src/commands/*`.
`generate` / `update` → `src/claude/harness.ts` → copies `templates/claude/` + `gates.json` from `src/detect/harness-params.ts`.

## Where new files go

- New CLI command → `src/commands/<name>.ts`, registered in `src/cli.ts`.
- New hook → `templates/claude/hooks/<name>.sh`, registered in `HOOKS_BLOCK` (`src/claude/hooks-block.ts`); test in `tests/hooks/`.
- New stack-specific value → a `gates.json` key (`src/claude/gates.ts`), detected in `src/detect/harness-params.ts`.
- New MCP server → entry in `mcp/catalog.json`; logic in `src/mcp/`.
- New test → `tests/<layer>/<name>.test.ts` mirroring the source path.

## Harness (not committed)

`.claude/` (hooks, agents, rules, skills, commands) is git-excluded via `.git/info/exclude` — personal harness,
not project history. `CLAUDE.md` and `CODEMAP.md` are committed.
