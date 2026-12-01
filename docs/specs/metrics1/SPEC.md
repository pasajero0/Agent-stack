---
stage: metrics1
---

# Metrics tables and a public-safe run archive: `agent-stack metrics [archive <version>]`

## Purpose

Since 0.6.1 the metrics live in git under `docs/metrics/`, and the repo is public. Today the numbers sit in
markdown notes a person writes by hand. The run archive `runs-0.6.1.tgz` was made by hand: `sed` on a copy to
replace machine paths, `grep` for secrets.

After this stage:
- `agent-stack metrics` writes three CSV files from the run records: `runs.csv`, `steps.csv`, `stops.csv`. A
  program writes them, so they compare across releases and, later, across installs.
- `agent-stack metrics archive <version>` packs the run folders of `.claude/tmp/runs/` that no earlier archive
  holds into `docs/metrics/runs/runs-<version>.tgz`. It replaces the machine paths in a temporary copy and refuses when the copy still holds a secret.
- `docs/metrics/README.md` describes the tables, their columns and the archive rules.

What exists: `run --stats` reads every run folder (stats1, [SPEC](../stats1/SPEC.md)). The metrics command reads
runs with the same code (`collectStats`, `countRun`, `readCalls`), and adds the call files' token fields and the
`progress.log` lines.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver alone writes the run file; metrics only reads it |

Leonid decided these in the grill (2026-12-01):
- **D1 Reserved test domains.** The archive passes an e-mail address in a reserved test domain and refuses every
  other one. Today's records hold `test@example.com` and `eval@example.invalid`. Later (human, 2026-12-01): four
  service addresses pass too (AC-15).
- **D2 Call to step by `progress.log`.** A call file does not name its step. The head line `-> … call N` in
  `progress.log`, inside a step entry's start..end, links call N to that step. A call with no such line counts
  only in `runs.csv`.
- **D3 One column per stop reason**, in the order of `STOP_REASONS`. A new reason later gets a new column at the end.
- **D4 A live run is left out.** `metrics` leaves a live run out of the CSV and names it. `metrics archive`
  refuses while any run is live.
- **D5 No override flag.** When the archive is refused, the human moves the named run folder out of
  `.claude/tmp/runs/` by hand and runs the command again.

The spec author added these (not asked in the grill):
- **D6 An open step entry has no seconds.** `run --stats` counts the last gate entry of a `waiting` run up to now.
  That would make two `metrics` calls give different files. So in metrics an entry with no `end` has an empty
  `seconds` cell and adds nothing to `work_sec` or `wait_sec`.
- **D7 Two extra columns in `steps.csv`:** `step_no` (the entry's place in `steps`, from 1) and `start`. The same
  step name can repeat in a run; `step_no` keeps each row unique, and `start` puts it in time.

### Minor decisions

- m1: Token cells come from the top-level `result.usage` fields only, never `modelUsage` or `iterations`. A step
  cell is the sum over its linked calls; it is empty when any of them lacks the field.
- m2: `reads` counts only the progress lines `· Read <path>` in the step's window; not Grep or Glob.
- m3: A secret needs a real token shape; a bare prefix such as `github_pat_` in a grep line is not a hit.
- m4: Replacement order: repo path → `<repo>`, then temp folders → `<tmp>`, then home → `~`.
- m5: `<version>` must match `^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$`.
- m6: An existing `runs-<version>.tgz` is never overwritten; no overwrite flag.
- m7: The archive is built with the system `tar` through execa; no new dependency.
- m8: The format column is `format`, starts at 1, and comes from one constant in code; tests read it.
- m9: An open stop gets a `stops.csv` row with an empty answer, reason `limitReason` (or `unknown`).
- m10: `gate_answers` is the number of `gates` records; `date` is the start of the first step, or empty.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, step, live run, mode, stage, gate, limit gate,
attempt, deferred task, role, run stats, first-pass success, quiet stop, metrics tables, run archive. The stats1
local terms *run folder*, *call file*, *started task*, *open stop*, *shown status* and *skipped run* keep their
stats1 meaning here.

- **Format version** (local): the number in the first column `format` of every CSV row. A new column at the end
  does not raise it; a removed, renamed or reordered column, or a changed meaning, raises it.
- **Step entry** (local): one item of the run file's `steps`: `{ step, start, end }`.
- **Step window** (local): the time from a step entry's `start` to its `end`, both included. When `end` is null,
  the window ends just before the next entry's `start`; only the last entry's open window runs to no end. A
  `progress.log` line in two windows belongs to the earlier entry.
- **Head line** (local): a `progress.log` line whose text matches `^-> .* · call ([1-9][0-9]*)(/[0-9]+)? \.\.\.$`.
  It links call N to the step entry whose window holds the line's time.
- **Linked call** (local): a call that a head line links to a step entry.
- **Clean copy** (local): the temporary copy of `.claude/tmp/runs/` in which `metrics archive` replaces paths and
  looks for secrets.
- **New run folder** (local): a run folder that `metrics archive` packs; defined in the Contract (Archive).
- **Hit** (local): a line of the clean copy that holds the home path or a secret of one of the four kinds (AC-9).

## Model and state transitions

`metrics` has no state. `metrics archive` goes through fixed steps and stops at the first refusal:

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| start | version, target file, live runs, earlier archives, new run folders checked | copying | AC-5, AC-10 |
| copying | the new run folders copied to the clean copy | replacing | AC-5, AC-10 |
| replacing | three path kinds replaced | scanning | AC-5 |
| scanning | no hit | packing | AC-5 |
| scanning | one or more hits | refused (clean copy removed) | AC-9 |
| packing | `tar` exit 0, file renamed into place | done (clean copy removed) | AC-5 |
| packing | `tar` fails | refused (clean copy and partial file removed) | AC-10 |

## Contract

**CLI**

```text
agent-stack metrics [--out <dir>]       write runs.csv, steps.csv, stops.csv into docs/metrics/ or <dir>; exit 0
agent-stack metrics archive <version>   write docs/metrics/runs/runs-<version>.tgz; exit 0, or 1 when refused
```

**Output of `metrics`**, in this order: `left out: <run id> is live` per live run; `skipped: <folder> — <reason>`
per skipped run (the stats1 AC-9 reasons); then `wrote <path> (<n> rows)` for runs.csv, steps.csv, stops.csv.
`<path>` is relative to the repo when it is inside it; `<n>` does not count the header row.

**Output of `metrics archive`:** on success `wrote docs/metrics/runs/runs-<version>.tgz (<n> run folders)`. On
refusal, the lines of AC-9 or AC-10, then `no archive written`.

**CSV form** (all three files): UTF-8, `\n` line ends, a header row, then data rows. A cell with a comma, a `"`, a
CR or an LF is put in `"…"`, with each `"` doubled (RFC 4180). An unknown value is an empty cell. Integers are
plain decimals; `cost_usd` is `toFixed(6)`. Times are ISO strings as the run file holds them. Every row starts
with `format` (now `1`). Rows are sorted by run id; within a run, by `step_no` or by stop order.

**`runs.csv`** — one row per counted run that is not live:

| Column | Value |
| --- | --- |
| `format`, `run_id` | the format version; the run id |
| `date` | the `start` of the first step entry; empty when `steps` is empty |
| `mode`, `stage`, `status` | `mode`; `stage` (empty when null); the shown status (stats1 AC-2) |
| `tasks`, `first_pass`, `attempts` | started tasks, first-pass tasks, sum of `attempts` over started tasks (stats1 AC-3) |
| `gate_answers` | the number of `gates` records |
| `stops_attempts` … `stops_unknown` | nine columns, one per `STOP_REASONS` entry in its order, `-` written `_` (stats1 AC-4) |
| `quiet_stops`, `deferred` | length of `quietStops` (absent: 0); tasks with `deferred` |
| `calls` | counted call files plus missing calls, as `calls.total` of `run --stats --json` |
| `work_sec`, `wait_sec` | seconds of ended non-gate and gate entries (D6); empty when `steps` is empty |
| `cost_usd`, `cost_unknown_calls` | `costUsd`, `costUnknownCalls` of the run file |

**`steps.csv`** — one row per step entry of each row of `runs.csv`: `format`, `run_id`, `step_no`, `step`, `task`
(the id in `implement|checks|review|commit:<id>`, else empty), `start`, `seconds` (empty when `end` is null),
`calls` (linked calls), `cost_usd`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`,
`reads`. The four token columns sum `result.usage.input_tokens`, `.output_tokens`, `.cache_read_input_tokens`,
`.cache_creation_input_tokens` of the linked calls (m1); `cost_usd` sums their `result.total_cost_usd`.

**`stops.csv`** — one row per limit stop of each row of `runs.csv`: `format`, `run_id`, `task`, `reason`, `answer`,
`time`. The stop's entry is the last `gate:limit` step entry whose `start` ≤ the record's `at` (an open stop: the
last `gate:limit` entry). `time` is that entry's `start`; `task` is the task of the entry just before it, if that
is a task step. `answer` is the record's `decision` (`retry`, `raise`, `cancel`, `defer`, …); empty for an open stop.

**Archive:** `runs-<version>.tgz` holds one folder `runs/` with the new run folders after replacement. A *new run
folder* (local) is an entry of `.claude/tmp/runs/` whose name is a run id (`isRunId` in `src/run/store.ts`) and
that no earlier archive holds. An earlier archive is any `docs/metrics/runs/*.tgz`; `tar -tzf` lists its entries,
and an entry path part that is a run id marks that run as held. Other entries of `.claude/tmp/runs/` (the lock
file, any name that is not a run id) are skipped without a line.

## Constraints

- **Must not:** add a dependency, write to `.claude/tmp/runs/`, take the lock, start Claude, or use the network.
  Check: review of `package.json`; the AC-14 test hashes every record before and after.
- **Must not:** touch `CHANGELOG.md` or the version in `package.json`. Check: review of the diff.
- **Must keep:** one reader of runs. Metrics takes runs, shown status, counts and skip reasons from `collectStats`;
  it does not read `run.json` a second way. Check: review; the AC-2 test compares with `run --stats --json`.
- **Must keep:** the CSV columns only grow at the end; `format` comes from one exported constant. Check: the AC-1
  test reads the constant and the column lists from code.
- **Must keep:** tests find spec Changes entries and README parts by text, never by position, and read versions
  from code (`toolVersion()`, the format constant). Check: review.
- **Must keep:** `<version>` is checked before any path is built from it. Check: the AC-10 test with `../x`.
- **When goals conflict:** no secret published > a true number > a complete number > speed. An unknown number is an
  empty cell, never 0 or a guess.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `agent-stack metrics` runs, THE SYSTEM SHALL write `runs.csv`, `steps.csv` and `stops.csv` into
  `docs/metrics/` (or `--out <dir>`, created when missing) in the Contract's CSV form, print the Contract's lines,
  and exit 0.
  - Each file SHALL have its header row also when it has no data rows.
  - Each file SHALL be written to a temporary file in the same folder, then renamed into place.
- **AC-2:** WHEN metrics writes a `runs.csv` row, THE SYSTEM SHALL fill each column as the Contract's table says
  (D3).
  - `mode`, `stage`, `status`, `tasks`, `first_pass`, the nine `stops_*`, `deferred`, `calls`, `cost_usd` and
    `cost_unknown_calls` SHALL equal the run's values in `run --stats --json` (`stage` null → empty cell).
  - `attempts` SHALL be `countRun`'s `iterations`; `gate_answers` and `quiet_stops` come from the run file.
  - `date` (first step start, not the run-id date of stats1) and `work_sec`, `wait_sec` (D6) are metrics' own.
- **AC-3:** WHEN metrics writes a `steps.csv` row, THE SYSTEM SHALL link calls to the step entry by head lines in
  its step window (D2), and fill `calls`, `cost_usd` and the token columns from the linked calls (m1).
  - `reads` SHALL count the `progress.log` lines in the window whose text starts with `· Read ` (m2).
  - A call with no head line, or a head line outside every window, SHALL count in no step row.
- **AC-4:** WHEN metrics writes `stops.csv`, THE SYSTEM SHALL write one row per limit stop as stats1 AC-4 and
  AC-23 count them, with the reason stats1 gives, and `task`, `answer` and `time` as the Contract says (m9).
- **AC-5:** WHEN `agent-stack metrics archive <version>` runs and no check refuses, THE SYSTEM SHALL copy the
  new run folders (Contract, Archive) into a clean copy under `os.tmpdir()`, replace paths in every file of it,
  pack it with `tar -czf` into `docs/metrics/runs/runs-<version>.tgz`, remove the clean copy, and exit 0 (m4, m7).
  - A run folder that an earlier archive holds SHALL not be in the new archive (test: a fixture archive that
    holds one of two run ids).
  - In this order (m4): the repo path → `<repo>`; then `os.tmpdir()`, `/private/var/folders/<a>/<b>/T`,
    `/var/folders/<a>/<b>/T`, `/private/tmp`, `/tmp` → `<tmp>`; then the home folder → `~`. The repo, temp and
    home paths are taken both as given and by `realpath`.
  - A path SHALL match only when the next character is not one of `A-Za-z0-9._-`. `/private/tmp` and `/tmp` SHALL
    also need a previous character that is not one of `A-Za-z0-9._~-`, so `.claude/tmp` stays.
  - `tar` SHALL write `runs-<version>.tgz.partial`, renamed to `runs-<version>.tgz` after exit 0.
  - Every archive entry SHALL have owner and group 0 with empty names, and no macOS `._` entry. When
    `tar --version` names `bsdtar`: `COPYFILE_DISABLE=1 tar --uid 0 --gid 0 --uname '' --gname '' -czf …`
    (checked on this machine 2026-12-01, bsdtar 3.5.3). When it names `GNU tar`:
    `tar --owner=0 --group=0 --numeric-owner -czf …`. The test lists the archive with `tar -tvzf` and checks
    owner 0, group 0 and no `._` entry.
- **AC-6:** THE SYSTEM SHALL ship `docs/metrics/README.md` that names the three tables, every column of each with
  one line of meaning, the format version rule, the empty-cell rule, both commands, and the archive rules (paths
  replaced, only new run folders packed, the five hit kinds, the reserved test domains and service addresses, no
  override). The test SHALL read the column names from
  the code constants and find each in the README.

### Unhappy path

- **AC-7:** IF a value cannot be known, THEN THE SYSTEM SHALL write an empty cell, never 0 or a guess (partner of
  AC-2, AC-3, AC-4):
  - a linked call whose call file is missing, unreadable, has more than one file for its number, or has no
    `result` object: that step's `cost_usd` and four token cells;
  - a linked call without a non-negative integer in a usage field: that token cell; without a number in
    `total_cost_usd`: that `cost_usd` cell;
  - no readable `progress.log`: `calls`, `cost_usd`, the token cells and `reads` of every step row of the run;
  - a stop with no matching `gate:limit` entry: its `task` and `time`;
  - a step entry with no `end` that is not the last one (a crash): its `seconds`. Its window still ends at the next
    entry's `start`, so later rows keep their calls and reads (test: an open entry in the middle of a run).
- **AC-8:** IF a folder under `.claude/tmp/runs/` is a skipped run (stats1 AC-9), or a run is live, THEN THE
  SYSTEM SHALL leave it out of all three files, print its line (Contract), write the other runs, and exit 0
  (partner of AC-1) (D4).
  - With no runs folder or no counted run, the three files SHALL hold only their header rows.
- **AC-9:** IF the clean copy has one or more hits, THEN THE SYSTEM SHALL print one line per hit,
  `archive refused: <path under runs/>:<line>: <kind>`, sorted by path then line, write no archive, remove the
  clean copy, and exit 1 (partner of AC-5) (D5). It SHALL never print the matched text. The kinds:
  - `home path`: the home folder, as given or by `realpath`, anywhere in the line;
  - `api key`: `sk-ant-` followed by 20 or more of `A-Za-z0-9_-` (m3);
  - `github token`: `ghp_`, `gho_` or `ghs_` followed by 36 of `A-Za-z0-9`, or `github_pat_` followed by 22 or more
    of `A-Za-z0-9_` (m3);
  - `private key`: `-----BEGIN ` then any `A-Z ` then `PRIVATE KEY-----` (m3);
  - `e-mail`: an address that is not in a reserved test domain and not a service address (AC-15) (D1).
- **AC-10:** IF `metrics archive` meets one of these, THEN THE SYSTEM SHALL print the line below, write nothing
  under `docs/metrics/runs/`, leave no clean copy, and exit 1 (partner of AC-5), checked in this order:
  - `<version>` does not match m5: `version must look like 1.2.3 or 1.2.3-rc.1`;
  - the target exists: `docs/metrics/runs/runs-<version>.tgz exists; choose another version` (m6);
  - a run is live: `run <id> is live; archive it when it ends` (D4);
  - an earlier archive cannot be listed: `cannot list <path of the archive>`;
  - no runs folder, or no new run folder: `no new runs to archive`;
  - an entry of a new run folder is not a plain file or folder (a symlink): `<path under runs/>: not a file or folder`;
  - `tar` fails: `tar failed: exit <code>`, and the `.partial` file is removed.
- **AC-11:** IF metrics cannot create the out folder or write a file, THEN THE SYSTEM SHALL print `cannot write
  <path>`, remove its temporary file, and exit 1 (partner of AC-1). A file already renamed stays.

### Edge cases

- **AC-12:** WHEN `metrics` runs twice with no run record changed in between, THE SYSTEM SHALL write byte-equal
  files. No cell SHALL depend on the time now (D6).
- **AC-13:** WHEN a text cell (`stage`, `mode`, `step`, `task`) holds a comma, a `"`, a CR or an LF, THE SYSTEM
  SHALL quote it as the Contract's CSV form says, so a reader gets the value back unchanged.
- **AC-14:** WHILE `metrics` or `metrics archive` runs, THE SYSTEM SHALL change no file under
  `.claude/tmp/runs/`, also when the archive is refused. A test hashes every file before and after both commands.
- **AC-15:** WHEN the clean copy holds an e-mail address whose domain (lowercase) is `example.com`, `example.org`,
  `example.net`, a subdomain of one of them, or ends with `.example`, `.invalid`, `.test` or `.localhost`, THE
  SYSTEM SHALL not count it as a hit (D1).
  - The service addresses `noreply@anthropic.com`, `noreply@github.com`, `git@github.com` and any address in the
    domain `users.noreply.github.com` SHALL not be a hit. Every other real address stays a hit.
  - A bare `github_pat_` or `sk-ant-` with fewer characters than AC-9 needs SHALL not be a hit (m3).

## Non-functional requirements

- `metrics` over 100 run folders with 40 call files of about 20 KB each and a 500-line `progress.log` each
  (fixture) ends in under 3 s on the developer's laptop. A vitest test fails above 3 s.
- `metrics archive` over 50 run folders with 10 call files of about 20 KB each (about 10 MB) ends in under 10 s.

## Out of scope

- Sending metrics anywhere over the network; `metrics export` for other installs; charts; a settings page.
- `CHANGELOG.md` and the version in `package.json`.
- `modelUsage` and `usage.iterations` of a call file (m1); Grep and Glob lines as reads (m2).
- Secret kinds beyond the five of AC-9 (for example `ghu_`, `ghr_`, AWS keys); a user name inside a folder slug
  such as `-Users-<name>-projects-…`. The human reads the archive before the commit.
- Unpacking an archive, or removing older archives.
- The CSV order of columns other than "new ones at the end"; merging tables from several installs.

## How to verify

```bash
pnpm test -- -t "metrics1 AC-"    # every criterion, with fixture run folders in temp dirs (no real claude)
pnpm test                         # stats1 and v04 tests stay green
pnpm typecheck
.claude/bin/trace --terms metrics1
# Manual, on this repo:
pnpm build && node bin/cli.mjs metrics --out "$(mktemp -d)"     # three files, then run it again and diff
node bin/cli.mjs metrics archive 0.0.0-check && tar -tzf docs/metrics/runs/runs-0.0.0-check.tgz | head
rm docs/metrics/runs/runs-0.0.0-check.tgz                        # the check archive is not kept
```

## Changes

- 2026-12-01 — AC-5, AC-10, Contract (Archive): the archive packs only new run folders; AC-15, AC-9: four service
  addresses pass; AC-5: tar owner and group 0, no `._` entries — the human's review of the first draft.
