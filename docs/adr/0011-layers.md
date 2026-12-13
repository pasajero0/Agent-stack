# 0011. Modules, a shared kernel and dependency rules in `src/`

- **Status:** Accepted — the human added the `layers` block to `.claude/gates.json` on 2026-12-03
- **Decided:** 2026-12-03 (release 0.6.7 revision, step R5)
- **Recorded:** 2026-12-03
- **Applies to:** `src/` of this repository
- **Supersedes:** —

## Context

- arch-guard reads `gates.json → layers`. In this repo the list is empty, so arch-guard checks nothing.
- The import graph on `47846df` (`.claude/tmp/review/r3-modules.md`, parsed with the TypeScript parser):
  - `claude/` and `run/` import each other (2 and 4 imports).
  - 24 imports go the wrong way: the driver core and the reports import the step machine, the step machine
    imports the reports, and `claude/` and `run/` import each other.
  - The step machine (`run/engine/`) holds files that many folders share: `command.ts`, `timing.ts`,
    `progress.ts`, `skip-marks.ts`, `spec-findings.ts`.
- arch-guard counts forbidden import lines before and after an edit. An old violation does not block other work;
  a new one does.

## Decision

Layers, from the bottom up. A layer may import only layers below it.

| Layer | Folder | May import |
| --- | --- | --- |
| Helpers | `src/utils/` | nothing in `src/` |
| Leaves | `src/detect/`, `src/usage/` | helpers |
| MCP | `src/mcp/` | helpers, `claude/` (the provider) |
| Deploy | `src/claude/` | helpers, leaves, MCP |
| Driver core | `src/run/*.ts` (run file, config, git, one claude call, checks) | helpers, deploy (today; see Consequences) |
| Step machine | `src/run/engine/` | driver core |
| Reports | `src/run/stats/`, `src/run/metrics/` | driver core; `metrics/` may import `stats/` |
| Commands | `src/commands/`, `src/cli.ts` | everything |

The `layers` block for `.claude/gates.json` is in `.claude/tmp/layers-block.json` (8 rules). Each forbid pattern
starts with the quote of the import path (`"\./engine/`), so a rule on `src/run/*` does not fire on the deeper
folders that the same glob matches.

Checked on 2026-12-03 with the real `arch-guard.sh` in a scratch copy, 14 cases: each new wrong-way import was
blocked (exit 2), each allowed import passed (exit 0), and an edit next to an existing wrong-way import passed.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| Fix the 24 wrong-way imports first, then add the rules | The tangle grows in each run until then; arch-guard can freeze it today at no cost. |
| A dependency graph tool (dependency-cruiser, madge) | A new dependency; it also needs a decision. Kept as an option for later (roadmap, R5 input). |
| No layers | `gates.ts` and `engine/index.ts` keep growing; every split costs more. |

## Consequences

- From the day the block is added, an agent cannot add a new wrong-way import. The message names this ADR.
- Audit 2026-12-03 (`.claude/tmp/review/r5-layers.md`): the 8 rules find exactly the 24 known wrong-way imports.
  By fix: move 1 — 13, move 2 — 6, move 3 — 3, move 4 — 2.
- The 24 existing wrong-way imports stay until release 0.6.8 (0.6.9 was merged into it). Planned moves:
  1. Shared files out of `run/engine/` into the driver core: `command.ts`, `timing.ts`, `progress.ts`,
     `skip-marks.ts`, the parser of `spec-findings.ts`. Removes 7 core → engine and 6 of 7 reports → engine imports.
  2. A small shared settings module under both `claude/` and `run/` (gates defaults, routing, spec flow, skip
     marks, tool version). Removes the `claude/` ↔ `run/` imports.
  3. The `run --stats` wiring from `run/engine/index.ts` to `src/commands/run.ts`. Removes engine → stats (3).
  4. `stats/split.ts` → `metrics/steps-table.ts` and `metrics/runs-table.ts` → `engine/gates.ts`: move the shared
     piece down.
- The runtime import cycle of 5 files inside `run/engine/` (`gates`, `measure`, `defer`, `replace-verify`,
  `spec-change`) is not a layer rule; step R4 (`gates.ts` split) handles it.

## Amendments

- 2026-12-03 — **Two modules on a shared kernel, five rules** (Leonid: "5 is better than 8: easier to keep; we can
  add more later"). The eight floors above were not a real stack: the installer and the driver stand side by side
  and take no code from each other; `utils/` (and the shared settings, planned in 0.6.8) is a shared kernel under both;
  `commands/` and `cli.ts` are the entry. Layers exist only inside the driver: the step machine over the driver
  core, with the reports beside it. The words are in `docs/GLOSSARY.md` → Architecture; the picture in
  `docs/architecture.md` §4. The `layers` block becomes five rules (`.claude/tmp/layers-block.json`): the shared
  kernel takes nothing; the installer takes nothing from the driver or the entry; the driver core nothing from the
  step machine, the reports or the installer; the step machine nothing from the reports or the installer; the
  reports nothing from the step machine or the installer. `stats/` and `metrics/` are one part now, so
  `stats/split.ts` → `metrics/steps-table.ts` is no longer wrong: **23** wrong-way imports remain. Checked with
  the real `arch-guard.sh` in a scratch copy: 14 of 14 cases as meant. The model adapter goes to
  `run/model/`, not `run/claude/`, because rule 3 reads `../claude/` as the installer.

- 2026-12-13 — **dependency-cruiser checks the layers of this repo** (the Owner: "Standard tool first"). The row
  "A dependency graph tool" in the alternatives is no longer "for later": see ADR 0019 → Amendments. The `arch-guard`
  hook and the `layers` block of `.claude/gates.json` stay as they are for repos with no packages.

## Sources

`.claude/tmp/review/r3-modules.md` §2; `templates/claude/hooks/arch-guard.sh`; plan 0.6.8.
