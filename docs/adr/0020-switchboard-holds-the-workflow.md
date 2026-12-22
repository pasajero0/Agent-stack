# 0020. The switchboard holds the workflow; a new line is built beside the old driver

- **Status:** Accepted — the Owner's approval in the chat, 2026-12-15
- **Decided:** 2026-12-15
- **Recorded:** 2026-12-15
- **Applies to:** `src/line/`, `.agents/switchboard/`
- **Changes:** ADR 0001 (the driver holds the order in its code) and ADR 0004 (code only through the driver), for the
  new line only. Both stay in force for `src/run/`.

## Context

- The order of steps is a table in `src/run/core/rules/transitions.ts` with 36 events. A new workflow needs a code
  change, and the workflow can be read only from the code.
- Settings of one workflow are spread over the driver code, `gates.json` and the hooks. The review model is fixed in
  `src/run/flows/task-cycle/review.ts`.
- The goal of the Owner is understanding and flexibility, not speed. On one usual task the driver and a chat with
  subagents gave the same result (14/12).

## Decision

1. The workflow is data in `.agents/switchboard/`. Only a human changes it. A program draws the diagram from it.
2. The core is `task-cycle`: one task in, a commit on the branch or a stop with a question out. It reads its
   steps from the switchboard. It does not push, open a PR or stop for approval before the commit.
3. The chat and, later, a queue start the same `task-cycle`.
4. The new code lives in `src/line/`. It may use the adapters of `src/run/`, and files of its blocks and core that do not
   take the run state; `.dependency-cruiser.cjs` names each such file. `src/run/` never uses `src/line/` and is not
   changed for it. No adapter connects the switchboard to the old driver.
5. A subagent writes the new line and the Owner accepts each diff. The old driver does not build it, and
   `task-cycle` does not build itself.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| Move the order out of the old driver step by step | Half of its blocks take the state of the whole run (8 of 16 files); each move risks the working driver. |
| An adapter from the switchboard to the old driver | Work on code we plan to delete; the order stays in the code. |
| A separate repository | The shared modules would be copied and fixed twice. |
| Leave it as it is | Each new workflow stays a code change that only the code explains. |

## Consequences

- For a time there are two places of settings: `gates.json` for the old driver, the switchboard for the new line.
  The switchboard takes the commands from `gates.json` by name, so they are not copied.
- Work done by a subagent is not in `calls.csv` until `task-cycle` writes its own journal.
- **Exit:** after two working days the Owner decides. If the checks of the target fail (a step added with no change in
  the `task-cycle` code, three trap tasks, one usual story), `src/line/` is deleted and the old driver stays. If they pass, the
  shared modules move and the old driver goes with its tests, in one commit approved by the Owner.

## Amendments

- 2026-12-22, a deviation approved by the Owner (spec `driverout1`, D2): the shared modules moved first, in their own
  commits, and the driver was removed after that, in 0.7.3. The text above says "in one commit". Point 4 (`src/run/` is
  not changed for the new line) did not hold during the move.
- 2026-12-23, approved by the Owner: point 5 changes. A published version of the runner builds the next one: it is a frozen
  copy from npm, so a run never changes the code it runs from. The first such run was `r-20261222-232203` (0.7.3 from npm,
  0.7.4 in the tree). `codeBy` of this repository is `"driver"` again, so ADR 0004 holds for the runner too: the chat and
  its subagents write no product code. If the published runner cannot repair itself, the Owner sets `"anyone"` for the fix.
- 2026-12-23, approved by the Owner: a single `task` of this repository no longer runs the whole fast tests. It runs the
  test of the task and the related tests of both groups; CI runs everything after the push.
