# 0018. No work without a plan: every task starts from a task brief; escalation by rule

- **Status:** Accepted — the Owner in the chat, 2026-12-09 (short plan by opus for a task, escalation to the full
  Planner; the two open questions answered below). Built on its own branch in the 0.6.12 night run.
- **Raised by:** the Owner in the chat, 08/12: a task must not be taken without a plan; no defaults; with no plan the
  driver refuses the task. Then: "a short plan, and escalation".
- **Changes:** ADR 0016 ("a small clear change can skip the plan phase" no longer holds); ADR 0014 (one task cycle)
  now also means one entry rule.
- **Applies to:** `run task`, `run story`, `run story --from-plan`; the Planner and the Runner blocks.

## Context

- Today `run task` skips the Planner: no scout, no plan. The size comes only from `--cell`; without it the driver
  silently takes M·medium (`src/run/engine/steps-task.ts:34`). On 08/12 all 15 task runs in the `run --stats`
  window had no known size.
- A "small" change can be large in effect. The Owner's example: removing an API field that looks unused can break
  production if a client still reads it. Nothing in task mode looks for the users of what changes.
- Practice (search 08/12; mostly product docs and practitioner posts, one small measurement):
  - Claude Code docs: explore → plan → code → commit; plan mode may be skipped for small, clear changes.
  - "Bounded does not mean safe"; blast radius is who calls the changed code, not line count (an agent renamed a
    function imported by 30 files and updated 15).
  - Kiro: feature or bug at the start; a bug template with current behaviour, expected behaviour and **what must
    stay unchanged**; a full bug spec only for critical paths, past regressions or an unclear cause.
  - Spec Kit: bugs go assess → fix → test, without a spec.
  - One measurement: on a bounded bug with a failing test a spec gave no gain (9 of 10 merged without it).
  - Conclusion: a full spec for every change costs time without proven gain; a short assess step with impact
    analysis is common to all of them.

## Decision (proposed)

1. **No work without a plan entry.** The Runner refuses to start a task that has no plan entry with a size. There
   is no default size. Refusal text names the next command.
2. **Every `run task` starts with the Planner in short form:** scout (read-only) → **task brief** = a plan with one
   sub-task, **written by opus** (the Planner's model), not by the implementer (Owner 09/12: sonnet implements, it does
   not design). The operator chat may give a draft brief; the driver checks and completes it. A night run may take the
   full Planner at once: more cost, no Owner time. Measure 08–09/12 (preflight): without a plan the main requirement
   was missed ($0.48); with the full Planner all 15 criteria were met ($10.18).
3. **One template**, the type adds the proof:

   ```
   type:        bug | change | refactor
   goal:        one sentence — what changes
   now → want:  current → expected behaviour (refactor: "behaviour stays")
   must stay:   what must not change
   impact:      who uses what changes (files, callers, tests, contracts)
   size:        S | M | L · complexity low | medium | high   (no default)
   proof:       bug → a failing test first, then green
                change → a new test for the new behaviour
                refactor → tests untouched, green before and after
   verify:      command
   ```

   Type and size are two axes: a bug can be L (it then runs as a story and stays a bug); a refactor never changes
   behaviour.
4. **Escalation before code, by rule:** size L, or a new contract, or impact wider than N files (N in `gates.json`,
   proposal 5), or a file on the critical list (assurance levels draft) → the run stops: "this is a story" →
   full spec and plan.
5. **Escalation during work, by fact:** the task grows past its brief — a second attempt, files outside the brief's
   impact, work time above the target of its size → an anomaly flag on the card; the run stops and asks.
6. **Story with a spec but no plan:** refusal — run the plan writer first (`run plan`), then
   `run story --from-plan`.

## Measure

- New eval tasks: "remove an unused field that is in fact used" → expect the stop "this is a story"; "fix a typo"
  → expect finished without escalation; a refactor that needs a test edit → expect a stop.
- Work minutes per task before and after (`run --stats` time line); target: the brief adds at most 2 min.
- Share of task runs with a known size: today 0 of 15 → 100 %.

## Alternatives

- **Full spec and plan for every change** — safest, but +20–30 min a task and no gain measured on bounded fixes.
- **The operator chat writes the brief** — no driver cost, but not enforced: a chat can forget (ADR 0001).
- **Keep task mode without a plan** — fastest; changes run blind; the Owner rejected it.

## Consequences

- Task mode gets slower by the brief (estimate 0.5–2 min) and every task has a size, type and impact.
- `--cell` stays as a human override of the brief's size; it no longer replaces the brief.
- The size, type and escalations become data for `run --stats` and evals.

## Answered by the Owner (09/12)

1. "Wide impact" = more than **5** files use what changes (a `gates.json` setting, default 5).
2. The brief gate: by day (human on the loop, Owner near) the operator closes it for S/M with low risk; L, risky,
   critical or an escalation go to the Owner. **In a night run (autonomous) the operator closes every gate whatever
   the size or risk**, writes each decision with its reason into the morning report, and never stops the night: a task
   that cannot finish is skipped and named in the report with its cause and the planned fix. Hard stops (push,
   delete, `gates.json` edits) are not done at night; such a task is skipped and listed under "needs the Owner".
3. Release: built in the 0.6.12 night run on its own branch through the full Planner; merged into the release
   branch only when green.
