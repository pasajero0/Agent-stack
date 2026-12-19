# Workflow settings: steps, stops and cycles as data (draft, 2026-12-14)

This is a design note of 2026-12-14. It does not describe what `src/runner` does today; `docs/architecture.md` does.

Status: a design sketch from the chat with the Owner. The points marked "Decided" are decided; the rest is not.
Part of `docs/factory-contract.md` §4.
The format below is an example; JSON or YAML is open decision 1.

## Rule (Owner, 2026-12-14)

Everything new is a step, a stop or a cycle. An idea that needs a fourth kind of object, or a special case in the
runner, stops the work until the Owner decides. Recorded miss: each new need got its own code in the engine; the
transition table grew to about 40 events.

## Three kinds of objects

| Object | What it is | Today in the driver |
| --- | --- | --- |
| **step** | one brick with its settings: which module runs, which role, model, skill | a step handler in `src/run/flows/` |
| **stop** | a rule that stops the runner after a step and asks the human one question | a reason of `gate:limit` |
| **cycle** | an ordered list of steps (a cycle can hold another cycle), with retries | the transition table in code |

A gate is a planned stop. A stop is an unplanned one. Both use one card and one resume.

## Example

```yaml
stops:
  tests-changed:
    check: diff-touches          # a program reads the git diff of the step
    paths: testGlobs
    ask: "The role changed the test {file}. Allow it?"
    answers: { allow: continue, retry: redo-step, cancel: end }
  test-conflict:
    signal: role-status          # the role raises it in its structured output
    ask: "The test {test} and the task disagree. What now?"
    answers: { answer: redo-step, cancel: end }
  budget:
    check: fuse                  # calls or dollars used up
    answers: { raise: continue, cancel: end }

steps:
  implement: { uses: role,  role: implementer,   model: sonnet, skill: tdd,
               stops: [tests-changed, test-conflict] }
  checks:    { uses: check, run: [changed-tests, verify, lint] }
  review:    { uses: role,  role: code-reviewer, model: opus, skip-when: docs-only }
  commit:    { uses: git-commit }

cycles:
  task-steps: { steps: [implement, checks, review, commit], retry: 2, stops: [budget] }
  task:       { steps: [brief, short-plan, task-steps, measure, gate:accept] }
  story:      { steps: [scout, clarify, gate:answers, spec, gate:spec, plan, gate:plan,
                        { each-task: task-steps }, measure, gate:accept] }
```

## How a stop works

1. A step ends. The runner runs the stops of this step and of its cycle. Each stop is a program with an exit code,
   or a status word the role returned.
2. If a stop fires, the runner writes a card: what happened (file, lines), the question, the allowed answers.
   It saves the state and exits.
3. The human (or the operator chat, by the run mode) answers with one word. The runner resumes: `continue`,
   `redo-step` with the answer as feedback, or `end`.

Hooks stay as the first layer: a hook blocks one action before it happens. A stop checks the result of a step.

## `uses`: the modules

`role` (calls an agent through the agent port), `check` (runs commands, judges by exit code), `gate` (a planned
stop), `git-commit`. These map to the blocks that exist in `src/run/blocks/` (role, check, gate).
A `skill` names any installed skill, ours or from outside.

## Open decisions

1. File and format: a separate workflow file next to `gates.json`; JSON with a schema (as ADR 0008) or YAML.
2. Decided by the Owner 2026-12-14: no `locked` flag. A stop is in the list or it is not. Only a human edits the
   workflow file. The agent cannot: guard-file blocks the edit, as for `gates.json` today (`guard-file.sh:51`). `generate`
   writes the list with the stops for a changed test and a red check in it.
3. Decided by the Owner 2026-12-14: the second layer is one more stop in the list, not a mechanism of its own:
   `workflow-changed: { check: file-changed, paths: [workflow file, gates.json], ask: "The workflow file changed during the run.
   Was it you?", answers: { yes: continue, cancel: end } }`. The module `file-changed` also replaces the driver's own
   watch of check configs (`src/run/blocks/check/frozen-config.ts`). To probe: a write to the workflow file through Bash.
4. A stop raised by the role (`signal`) is weaker than a stop found by a program (`check`): the card says which.

## Compared with the Spec Kit workflow engine (docs read 2026-12-15)

Pages read: `workflows/overview`, `workflow-steps/types`, `workflow-steps/overview` on github.github.com/spec-kit.
Not read: expressions, api, overlays, cli. Unknown from them: the default of `max_iterations`, exact resume per step.

Their 14 step types against our three kinds:

| Theirs | Ours |
| --- | --- |
| `command`, `prompt`, `shell` | a step (`uses: role`, `uses: check`) |
| `gate` | a gate (a planned stop) |
| `workflow` (nested, depth up to 16) | a cycle inside a cycle |
| `while`, `do-while` with `max_iterations` | `retry` and `each-task` |
| `if`, `switch` | `skip-when` |
| `fan-out`, `fan-in` (parallel) | not taken: one task at a time |
| `slot` (a named empty place an overlay fills) | missing; can be an empty step a project fills |
| `inputs`, `steps.<id>.output`, `{{ }}` expressions | missing: data between steps is not designed yet |
| `github`, `init` | not needed |

They have no stop on an event and no retry field: a failed step ends the run, a human is asked only at a gate.
Stops and retries with feedback are ours.

Pitfalls their docs name, and what follows for us:

1. Resume may repeat a side effect that was cut before its checkpoint → every step is safe to run twice.
2. Only one paused gate fits in the state → one stop at a time; no gates inside parallel work.
3. A run keeps the workflow definition it started with → the runner keeps a copy of the workflow file per run; resume
   uses the copy.
4. Captured output is stored as plain text in the state → run records can hold secrets; do not record raw output
   of steps that may print them.
5. A shell step runs with the user's rights, no sandbox → our allow list (ADR 0002), hooks and the sandbox stay.
6. A streaming command has no timeout → every step has a time limit.
7. Every loop has `max_iterations` → every cycle has a limit.
8. Expressions are a small language of their own (`strict` exists to reject `{{` in a shell command) → open
   decision 5.

Open decision 5: data and conditions without an expression language. A step names what it reads and writes
(`in`, `out`); a condition is a named module with an exit code (`skip-when: docs-only`).
