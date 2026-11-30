# Metrics

What the driver runs of this repo cost and where their time went. Kept in git so the numbers survive a lost disk
(until 0.6.1 they lived only in the git-ignored `.claude/tmp/`).

| File | What | Language |
|---|---|---|
| `measures-2026-11.md` | one row per notable step: time, cost, actions, what took the time and why, the candidate fix | Russian (operator notes) |
| `operator-log-2026-11.md` | the operator's log of runs and gate answers, with the reason for each answer | Russian (operator notes) |
| `runs/runs-<version>.tgz` | the raw run records of `.claude/tmp/runs/` at the release: `run.json`, `progress.log`, `calls/*.json`, scout maps | — |

The raw records are the source: every number in the notes can be counted again from them, for example with
`agent-stack run --stats --json` after unpacking the archive into `.claude/tmp/`.

Before an archive is committed, it is searched for API keys, tokens, private keys and e-mail addresses, and the
machine paths are replaced: the repo path becomes `<repo>`, temp folders become `<tmp>`, the home folder becomes
`~`. The archive still holds the full prompts and answers of the roles (this repo is public, and so is its code).

Planned (see the roadmap): `runs.csv`, `steps.csv` and `stops.csv` built from `run --stats --json` — numbers in
CSV, explanations in markdown.
