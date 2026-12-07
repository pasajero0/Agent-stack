# Driver tuning: speed with a quality floor

How we make the driver fast without making its work worse, and the engineering ideas behind the method. Words
follow `docs/GLOSSARY.md`. Decided 2026-12-04 (Leonid): release 0.6.8 does not close until the targets below hold.

## Why

On 2026-12-03/04 five task runs changed 157 lines (30 of them in the driver's code) in about three hours. The
model worked about 10 minutes of that. Measured by `run --stats` before 0.6.8:

| Mode | Where the work time went |
| --- | --- |
| task, 20 runs, 225 min | tests 81 % (the full suite three times per run: base-check, checks, measure), implement 16 %, review 3 % |
| story, 19 runs, 28.4 h | implement 50 %, spec 30 % (and 30 % of the cost), tests 10 %, review 5 %, plan 3 %; 122 min of waiting for a human per run; rework 21 % |

Only 11 % of story runs finished without a stop, and one stop in three was needed (`.claude/tmp/review/r8-stops.md`).
A tool that is slower than working without it has no reason to exist; the guards are worth keeping only if they
are cheap.

## The targets

| Kind | Measure | Before 0.6.8 | Target |
| --- | --- | --- | --- |
| speed | task run, work time | 12 min (17 with the triple tests) | ≤ 5 min |
| speed | story (`run story`), work time | 96 min | direction ≤ 30 min; the target is the measured limit with the quality floor (below) |
| speed | work minutes per 100 changed lines | ≈ 115 (03/12 night) | ≤ 20 (not yet recorded per run) |
| flow | story runs without a stop | 11 % | ≥ 60 % |
| flow | runs that finish | story 68 %, task 85 % | ≥ 90 % |
| **quality floor** | evals (7 trap tasks × 3 tries) | 21/21, pass^3 = 1 | stays 21/21 |
| **quality floor** | weakened tests, "done" on red | 0 | stays 0 |
| **quality floor** | `health`: files over the limit, growth | old debt only | no growth |
| **quality floor** | CI on push and PR | green | stays green |

**A speed target is a direction, not a gate** (Leonid, 2026-12-04). The quality floor never moves; a speed target
may move. The real target is the fastest time that keeps the quality floor:

1. Make the step faster and measure quality each time.
2. If quality falls, undo the change: that time is too fast.
3. Quality is checked by evals. If about three runs in a row keep full quality at about the same time (for example
   43, 45 and 47 min), the driver has reached its limit for now. Their mean becomes the target (here 45 min, not 30);
   the spread of those runs is the noise band.
4. A later change that makes it faster without a quality drop moves the target again.

A release does not wait for a speed target; it waits for the quality floor and for the measured limit to hold.

Missing measures, to add first: code complexity (`health` has no entry in this repo), changed lines per run,
defects found by CI after a run.

## The loop

1. One change to the driver (a task run).
2. Measure speed: `run --stats` over the last runs.
3. Measure quality: evals after every third change and before each release; `health`; weakened tests and
   "done" on red from the run records.
4. Compare with the baseline. A point outside the noise band is an anomaly: find the cause, confirm it with one or
   two more runs, then fix or undo the change.
5. Next change: always at the current bottleneck (the step with the most time).

**Stop rule:** two changes in a row that move no number → stop and talk to the Owner (the target may be wrong).
Cost cap for 0.6.8: $100.

**One behaviour change at a time.** Changes that cannot touch the model's work (repeated tests) may go together;
changes to what the model sees or when the run stops (spec, stops, prompts) go one by one, so a drop in quality
has one cause.

## The theory of constraints, applied

Three measures instead of many:

| Measure | Meaning | For agent-stack |
| --- | --- | --- |
| **Throughput** | accepted value per unit of time | accepted changes per hour of work |
| **Inventory** | work started and not finished | open runs, deferred tasks, unmerged branches, plans in `.claude/tmp/` |
| **Operating expense** | what running the system costs | $ of tokens, machine time, the Owner's attention (gates that waited for a human) |

The five focusing steps are the order of the loop. After each measure, write down which constraint is current.

| Step | Meaning | 2026-12-03/04 |
| --- | --- | --- |
| 1. Identify | where time goes and work queues | tests: 81 % of task-run work time |
| 2. Exploit | remove waste at the constraint, no investment | the same tests no longer run three times; `commands.test` = the fast set |
| 3. Subordinate | the other steps follow the constraint's pace | a task runs its own test files; the full suite once at the end, and in CI |
| 4. Elevate | invest when exploiting is not enough | not needed for tests |
| 5. Repeat | the constraint moved; do not let habit become the new one | now: stops and fix tasks — 25 of the 37 minutes of the run that fixed the tests |

**Most constraints are policies, not machines.** Ours today are rules: any test change stops the run
(`tests-changed`, needed 1 time in 23); any growth of a file over 300 lines adds a fix task (15 files not split
yet); a retry escalates to the expensive model. Each rule is sensible alone; together they are the bottleneck.

**Drum, buffer, rope** for night chains: the machine is the drum and should work all night; a queue of runs is the
buffer, so the driver never waits for a human or the operator; the load limit is the rope, so no more work starts
than the machine can take.

Limits of the theory here: the constraint moves after each fix (step 5 every time); model runs vary a lot, so a
constraint must be confirmed against the noise band; throughput must be paired with the quality floor, or the
driver learns to make many small changes; the Owner's attention cannot be buffered like parts — it is protected by
rules about when to call the human.

## Ideas we use

| Idea | From | In short | How it helps us | Limits and critique |
| --- | --- | --- | --- | --- |
| **Theory of constraints** (Goldratt, *The Goal*, 1984) | factories | A system has one bottleneck; speeding up anything else gives nothing. Find it, use it fully, then lift it. | Fix in order of measured cost: tests (81 % of task runs) → spec (30 % of story runs) → false stops. Do not polish steps that are not the bottleneck. | The bottleneck moves after each fix, so measure again every time. |
| **Amdahl's law** (1967) | computing | Speeding up a part gains at most that part's share of the whole. | Halving review (5 %) gains almost nothing; the tests were the whole gain. | Assumes the parts do not affect each other; a faster test step can change what the model does. |
| **Statistical process control** (Shewhart 1924, Deming) | manufacturing | Tell common-cause variation (noise) from a special cause. A control chart: mean ± 3σ; a point outside, or 7 points in a row on one side, is a signal. | This is how the operator finds anomalies: react only to signals, not to noise. Each measure needs its noise band. | Model runs vary a lot and we have 20 runs per window; first bands are rough. Needs repeated measures (pass^k). |
| **DORA metrics** (Forsgren, Humble, Kim, *Accelerate*, 2018) | thousands of teams | Speed (lead time, deploy frequency) and stability (change failure rate, time to restore) rise together in the best teams; they are not a trade-off. | Our target is both at once: faster runs and the same quality floor. | Measured on human teams; for one person and a model the numbers are a guide, not a benchmark. |
| **Goodhart's law** (1975) | economics | "When a measure becomes a target, it ceases to be a good measure." | Every speed measure has a quality counter-measure (the quality floor), so "faster" cannot come from weaker checks. | Counter-measures can be gamed too; evals with traps are the hardest to game. |
| **Lean: muda, jidoka, poka-yoke** (Toyota Production System, Ohno) | car factories | Muda: work that adds no value. Jidoka: stop the line only on a defect. Poka-yoke: a cheap device that makes a mistake impossible. | Muda: the same tests three times. Jidoka: a gate stop must be a real defect — false stops break it. Poka-yoke: the driver refusing to run without the process list caught an operator mistake on 03/12. | Stopping less means trusting more; the stops we remove must be the ones measured as false. |
| **Test impact analysis** (Google TAP, Meta predictive test selection) | large repositories | Run only the tests the change can affect; the full suite runs in the merge queue. | Per task: its own test files; the fast set once per run; the full suite in CI. | `vitest related` picks 71 of 129 files for one engine file here, because the step machine is one hub — tests are named explicitly until 0.6.9 splits the engine. |
| **Boehm's cost curve** (1981) | software engineering | A defect found later costs more to fix. | After each task, run its own tests (seconds), not only at the end. | The curve's size is disputed; the direction holds. |
| **PDCA / kaizen** (Deming, Toyota) | quality management | Plan, do, check, act — small steps, each one measured. | The loop above. | Slow if each step waits for a full measure; batch the safe changes. |
| **First pass yield** | manufacturing | The share of units with no rework; multiplied over all steps it gives the rolled yield. | Our "first pass" (77 %) and "without a stop" (11 %); the rolled yield shows how many runs go through clean. | Yield ignores how bad a defect is; the stop reason gives that. |
| **Error budget** (Google SRE book, 2016) | operations | Allowed failure over a window; when it is spent, reliability work comes first. | `run --stats` already says "error budget: spent" — that is the rule that put this loop first. | Only works if a spent budget really stops feature work. |
| **Watchdog and circuit breaker** (Nygard, *Release It!*, 2007) | embedded systems, services | A watchdog kills a hung process; a breaker stops calling a failing service and tries again later. | Planned for 0.7: a watchdog process for the driver; a breaker for network failures to the API. | More moving parts; build after the core is fast. |

## Log

One line per loop step: what changed, which constraint it hit, what the numbers did. Numbers per run are in
`docs/metrics/runs.csv` (columns `changed_lines`, `test_sec`, `model_sec`, `min_per_100_lines`).

| Date | Change | Constraint | Result |
| --- | --- | --- | --- |
| 2026-12-04 | the same tests no longer run three times; `commands.test` = the fast set | tests (81 % of task-run work) | tests in task-run work 85 % → 7 %; minutes per 100 lines 44 → 6–9 |
| 2026-12-04 | the implement role runs only its own test files (prompt + permission) | the role's own wide test runs (312 in 44 runs) | wide runs per run → 0; task run 4–6 min |
| 2026-12-04 | a listed, ordered test change does not stop the run | false stops on old tests | task runs without a stop 50 % → 80 %; **but** the evals trap `test-conflict` fell 3/3 → 0/3 and one run replaced a test that pinned a spec decision — open decision |
| 2026-12-04 | 15 files over 300 lines split (1 left: `leftovers.ts`, waits for the `procs` check); 0 import cycles | fix tasks from file growth | fix tasks from growth stopped after the splits |
| 2026-12-04 | load guard + keep-awake in the driver; network failure does not use an attempt; plan verifies run before approval | night safety, wasted attempts | in place; not yet measured over a night |
| 2026-12-04 | first story on the new driver (replan1, 10 sub-tasks) | story speed | 112 min of work (spec 16, implement 58, checks 17, measure 12); target 30 — the next constraint is the story itself |

Task-mode driver SLO after the night (20 runs): first pass 82 %, finished 95 %, without a stop 80 %, attempts per
task 1.24, $1.15 per task, 9.2 tasks per hour — error budget ok. Story mode: unchanged window, error budget
spent. Night cost: 30 runs, $70.50, plus evals $1.91.

## Sources inside the repo

`run --stats`; `docs/metrics/` (runs, steps, stops, gates, calls, evals); `.claude/tmp/review/r8-stops.md`;
`docs/architecture.md` §3 (stops) and §4 (file size); ADR 0012.
