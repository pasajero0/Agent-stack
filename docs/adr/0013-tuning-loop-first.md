# 0013. Measure and speed up the driver until quality holds; no new features before that

- **Status:** Accepted — the human's decision in the chat, 2026-12-04
- **Decided:** 2026-12-04
- **Recorded:** 2026-12-04
- **Applies to:** the order of all work on agent-stack
- **Supersedes:** —

## Context

- On 2026-12-03/04, five quick runs changed 157 lines, 30 of them in the driver's code, in about three hours. The
  model worked about 10 minutes of that.
- `run --stats` before the change: in quick mode 81 % of work time was the same tests run three times per run; in
  task mode the spec step took 30 % of the time and of the cost, only 11 % of runs finished without a stop, and a
  run waited 122 minutes for a human on average. The error budget was spent.
- Measured problems had been moved to later releases (stops to the error-path release, the spec step to a cost
  release), while new work went first.
- A harness that is slower than working without it has no reason to exist. The guards are worth keeping only when
  they are cheap.

## Decision

- **Measure, then make the driver faster, as long as quality stays stable.** One change at a time at the current
  bottleneck, then a measure of speed and of the quality floor, compared with the baseline and its noise band.
- **Quality floor:** evals with traps stay at their level; zero weakened tests; zero "done" on red; no growth in
  `health`; green CI. A drop is an anomaly: find the cause, confirm it, fix or undo.
- **No new features** until the speed targets hold with the quality floor intact.
- **Stop rule:** two changes in a row that move no number → stop and ask the Owner whether a target is wrong.
- Targets, the loop and the ideas behind it: `docs/driver-tuning.md`.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| New features first, speed later | This is what we did: measured problems were deferred and every run stayed slow. Each new feature adds steps to a slow core. |
| Speed at any price | The fastest way to "no stops" is weaker checks. Quality would drop and the numbers would not show it. |
| Remove the guards | Cheaper today, but the guards caught real problems on the same night (file growth, a run outside the sandbox, an old test pinning old behaviour). Make them cheap instead. |

## Consequences

- Releases stay open longer: a release closes when its targets hold, not when its list is done.
- Every measured speed or stop problem goes first, never to a later release.
- The operator chat's job during the loop: run, measure, find anomalies, report in numbers.

## Sources

`docs/driver-tuning.md`; `run --stats` of 2026-12-03; `.claude/tmp/review/r8-stops.md`.
