# 0012. One job per file: aim for 100–200 lines, limit 300

- **Status:** Accepted — the human's decision in the chat, 2026-12-03
- **Decided:** 2026-12-03 (release 0.6.7 revision, step R4)
- **Recorded:** 2026-12-03
- **Applies to:** `src/` of this repository; the `health` limit `gates.json → slo.maxFileLines`
- **Supersedes:** the limit of 400 lines (`slo.maxFileLines: 400`)

## Context

- Most code here is written and changed by agents (the driver's roles); a human reads it when something goes
  wrong.
- An agent reads a whole file to change a part of it. Edit needs a unique piece of text to replace.
- State on 2026-12-03: 102 files in `src/`, mean 155 lines, median 113. 58 files are over 100 lines, 30 over 200,
  15 over 300, 6 over 400.
- The 6 files over 400 each mix two or three jobs. Example: `run/engine/gates.ts` (494) holds the shared gate
  functions, gate:accept and gate:limit; four other files import it back, which makes a runtime import cycle of
  5 files (`.claude/tmp/review/r3-modules.md` §2.3).
- `health` treats a file over the limit that did not grow as old debt, not a failure
  (`templates/claude/bin/health`, the over-limit branch). So a lower limit holds for new work at once.

## Decision

- **One file does one job.** The line count is how we measure it, not the rule itself.
- Aim for 100–200 lines. The hard limit is **300** (`slo.maxFileLines: 300`).
- Do not cut a file that is whole by nature (a table read as one piece, like `run/engine/transitions.ts`).
- All 15 files over 300 are split in one release (0.6.8; 0.6.9 was merged into it), so the limit is not lowered again in steps. The
  seams are in `docs/architecture.md` §4 "File size".

Why this size, from the agent's side:

| File | What it costs the agent |
| --- | --- |
| Large, several jobs (≈ 500 lines) | Reads 500 lines to change 20: tokens spent, and the context that matters is pushed out. Similar pieces repeat, so an Edit misses more often. A change touches the other jobs in the file. |
| One job, 100–200 lines | Reads exactly the job it changes, in one call. The context keeps what matters. |
| Cut too small (30–50 lines) | One feature spreads over many files: more reads and more switches between files, and the agent chases imports to build the picture. It needs a good map (CODEMAP) to find its way. |

For a human the same size reads in one sitting.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| Keep 400 | 6 files already over it, each with mixed jobs; the limit did not stop `gates.ts` from growing each release. |
| 100 lines as a hard limit | Cuts files that are whole by nature; more files, more reads, more switches. |
| Lower in steps (400 → 300 later) | Two rounds of the same work; Leonid: "take the target at once and not come back to it". |

## Consequences

- The release grows: about 3 runs instead of 1 for the splits (estimate).
- Measured by file reads per sub-task (`docs/metrics/calls.csv`) before and after the splits; if reads go up, this
  ADR is revisited.
- The generated CODEMAP (0.6.8) matters more with more files: it is how an agent finds the right one.

## Sources

`docs/architecture.md` §4 "File size"; `.claude/tmp/review/r3-modules.md`; chat 2026-12-03 (Leonid and the agent).
