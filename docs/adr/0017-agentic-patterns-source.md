# 0017. agentic-patterns.com is a standing source of ideas; trust follows each pattern's status

- **Status:** Accepted — the Owner in the chat, 2026-12-08 ("add it in one of the releases, the nearest is fine"); entered `docs/adr/` in 0.6.12
- **Decided:** 2026-12-08 (the Owner in the chat: take ideas from the site; use proven patterns, treat proposed
  ones with caution but still take their ideas)
- **Recorded:** 2026-12-08
- **Applies to:** the borrowed-ideas (know-how) list of the roadmap, the sources registry, the driver and the harness hooks
- **Supersedes:** —

## Context

- **The source.** <https://www.agentic-patterns.com/> is a catalogue of agent patterns. Each pattern page has a
  problem, a solution, trade-offs, references and a status; some pages also have an evidence grade. Index:
  <https://www.agentic-patterns.com/patterns/>.
- **Size and status on 2026-12-08** (the index filter bar): 197 patterns.

  | Status | Patterns |
  | --- | --- |
  | foundational | 16 |
  | production | 41 |
  | emerging | 89 |
  | proposed | 51 |

  The site does not define these statuses or the evidence grades (high, medium); we checked `/contribute`,
  `/guides` and `/decision`. Many pages state no evidence grade at all. So the status is the site's own label,
  not a measurement.
- **The trigger.** The Owner asked where
  [Stop Hook Auto-Continue](https://www.agentic-patterns.com/patterns/stop-hook-auto-continue-pattern/) fits us.
  Its idea: a `Stop` hook runs a check after each turn; if the check is red, the hook returns
  `{"decision":"block","reason":…}` and the agent goes on; `stop_hook_active` guards against an endless loop.
- **What we already do.** Several patterns are already in the harness, often in a stronger form (order held by
  code, not by the model):

  | Pattern | Status / evidence | Where it is in agent-stack |
  | --- | --- | --- |
  | [Hook-Based Safety Guard Rails](https://www.agentic-patterns.com/patterns/hook-based-safety-guard-rails) | foundational / high | `guard-bash`, `guard-file`, `cheat-guard` |
  | [Stop Hook Auto-Continue](https://www.agentic-patterns.com/patterns/stop-hook-auto-continue-pattern) | emerging / high | the driver: implement → checks → review → retry, `run.attempts` = 2 (ADR 0001, 0014) |
  | [Feature List as Immutable Contract](https://www.agentic-patterns.com/patterns/feature-list-as-immutable-contract) | emerging / not stated | `subtasks.json` and the `tests-changed` stop |
  | [Deterministic Zero-LLM Orchestration](https://www.agentic-patterns.com/patterns/deterministic-zero-llm-orchestration) | proposed / not stated | the driver holds the order in code (ADR 0001, 0016) |

  We built the last three before reading the site, and we measure them in our own runs (`run --stats`). So our
  numbers, not the site's status, show whether they work for us.
- **Already rejected.** The roadmap lists the Ralph loop under "not taken". An unbounded auto-continue loop is
  the same idea and stays rejected.
- **Numbers at the time** (`agent-stack run --stats`, commit `90ea526`, 2026-12-08): 180 runs; first pass
  292/393 (74 %); iterations per task 1.31; permission denials 313; limit stops `test-conflict` 59,
  `tests-changed` 34, `attempts` 17. Not checked: which share of second attempts comes from red checks and which
  from review findings.

## Decision

1. We keep agentic-patterns.com as a **standing source of ideas**. It gets a row in
   `.claude/tmp/sources/repos-registry.md` (the roadmap sources table is frozen in `.claude/tmp/archive/roadmap-2026-12-08.md`). ADRs, specs and roadmap rows may
   cite a pattern by its URL.
2. **Trust follows the pattern's status.** We read the status and the evidence grade before we take a pattern:

   | Status on the site | How we use it |
   | --- | --- |
   | foundational, production | may serve as a reference design; we still measure it on our runs before a release |
   | emerging | we take the idea; we do not trust its numbers; build → try → measure before it enters the driver core |
   | proposed | we take the idea only; the first try goes to a trial repo (`agent-stack-scratch`), never straight into the driver core; the roadmap row says "proposed" |

   A missing evidence grade counts one level down: «production» without a grade is treated as «emerging». We also
   check whether the evidence is independent: a page whose only example is its author's own tool counts as one
   level lower.
3. **An idea from the site is not a plan item.** It enters the borrowed-ideas (know-how) list of the roadmap as a row: how others
   solved it / what we try / how we measure it / the site status.
4. **Filter.** We keep only patterns that help the pipeline code → requirements → plan → tasks → result. We skip
   payments, RL training, voice, multi-tenant and agent-to-agent trust patterns.
5. **Each new idea states cost / value / cost of not doing it**, and names the number it moves.
6. **Next reading.** We read only patterns dated after 2026-12-08 (the index shows a date per pattern), and we
   re-check the status of the patterns we took: a status that moved up or down changes how we treat it.

**Candidates from the first pass (2026-12-08), in order of value:**

| # | Pattern | Status / evidence | What we would do | Cost / value / without it |
| --- | --- | --- | --- | --- |
| 1 | [Own-Check Fault Injection](https://www.agentic-patterns.com/patterns/own-check-fault-injection) | emerging / not stated; the worked example is the author's own tool | plant a known bug in a trial repo; count whether checks and review catch it | ≈ 3–4 h (guess) / first number for reviewer quality / the roadmap gap «reviewer quality not measured» stays |
| 2 | [Context Budget as a Governed Resource](https://www.agentic-patterns.com/patterns/context-budget-as-a-governed-resource) | emerging / medium; one workspace, its thresholds are local tuning | a script counts tokens always loaded (CLAUDE.md, MEMORY.md, rules) and writes the number to the measures journal (`docs/metrics/measures-<yyyy>-<mm>.md`); we set our own thresholds | ≈ 1 h (guess) / we see growth before it raises cost / MEMORY.md keeps growing unseen |
| 3 | [Denial Tracking & Permission Escalation](https://www.agentic-patterns.com/patterns/denial-tracking-permission-escalation) | proposed / not stated; no measured data | idea only: first count repeated denials in our run records; build a driver stop only if repeats are a large share | count ≈ 30 min, build ≈ 2 h (guesses) / 313 denials, part may be wasted turns (not checked) / turns keep going to repeated denials |
| 4 | [Stop Hook Auto-Continue](https://www.agentic-patterns.com/patterns/stop-hook-auto-continue-pattern), bounded | emerging / high | a `Stop` hook in the implementer call runs the task's verify; if red, one `block` with the error; `stop_hook_active` and the driver's limit stop it | ≈ 2 h (guess) / some second attempts become a fix in the same context, without a new call / **first** measure the share of second attempts caused by red checks (≈ 30 min, reading run records); below a useful share, we do not build it |

None of the four is «foundational» or «production». So all four go through build → try → measure, and number 3
starts as a count only. Recommended order: 2 and 1 first (they produce measurements), then the two counts for
3 and 4.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Take a pattern directly into a release when it looks good | breaks «build → try → measure»; past borrowed ideas without a number added text, not checks |
| Take only «foundational» and «production» patterns | 92 of 197 (47 %) would remain, and our first-pass candidates would all be lost; ideas from «emerging» and «proposed» are cheap to try in a trial repo |
| Trust the site status without checking the page | the site does not define its statuses; many pages state no evidence grade |
| Adopt Stop Hook Auto-Continue as the main loop (no limit) | it is the Ralph loop, already rejected; the driver holds the order in code, which is stronger than a hook the model can ignore (the page itself cites reports of models ignoring the hook) |
| Ignore the site | it is a maintained catalogue with references; one pass took ≈ 1 h and found 4 candidates tied to our own numbers |

## Consequences

- **Good:** one place to look for ideas, read by date, so passes do not repeat; every idea arrives with its site
  status and our own number.
- **Bad, accepted:** each pass costs reading time; most patterns do not fit (≈ 4 of 197 in the first pass); the
  site status is a label we cannot verify, so we re-check the page each time.
- **Follow-ups:** add the site to the sources registry; add candidates 1–4 to the borrowed-ideas list with their status; run
  the two counts (denials, cause of second attempts) before candidates 3 and 4.
