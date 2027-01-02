---
stage: wall1
---

# A wall around each role call and each check, without a container

## Purpose

Goal (the Owner's words, `docs/roadmap.md`, "The finish: level L3", gate G5): "a role works in a sandbox with no
secrets and the least rights, Edit and Write included". Proof (item 10 of the L3 order): "a write outside the project
and a read of a secret fail". The Owner set the container aside, so this stage uses the sandbox of the operating system.

**Now.** A role call starts `claude` directly (`src/adapters/claude/claude.ts:35`); Claude Code's own sandbox holds
only its Bash tool. A check starts `bash -c <cmd>` with the whole environment of the runner
(`src/checks/run-check.ts:87`); the probe of 24/12 (`docs/roadmap.md`) saw a check read the login token and get write
permission on the journal of its run. `src/adapters/process/outer-sandbox.ts` finds an outer sandbox on macOS, turns
the inner one off (`src/adapters/claude/args.ts:105`) and takes the login from `~/.config/agent-stack/claude-token`.

**After.** A project sets `run.wall` in `.claude/gates.json` to the command of the tool `srt`. The runner starts each
role call and each check command inside the wall, and proves the wall before the first role call (D4, D5).

## Part 0: the trial before the plan

The trial is done. The Owner ran it twice, on 31/12/2026 and 02/01/2027, on macOS (Darwin 27.2.0), with srt 0.0.84
and Claude Code 2.1.332. The plan may now be written.

**Known** from the documentation of Claude Code (code.claude.com, pages sandboxing and sandbox-environments, read on
31/12/2026): the built-in sandbox covers only shell commands, not Read, Edit, Write, hooks and MCP servers. The package
`@anthropic-ai/sandbox-runtime` (command `srt`, a beta research preview, macOS and Linux, no Docker) runs the whole
`claude` process inside a sandbox, with its tools, hooks and MCP servers. Its settings are in a file given with
`--settings`; without one it still starts, so a clean start is no proof. The documentation names `allowWrite` and
`denyWrite`. The trial showed that srt also honours `denyRead` and `network.allowedDomains` (T2).

| # | Question | Result |
| --- | --- | --- |
| T1 | Does `claude -p` log in inside the wall on macOS: (a) with the user's own login and `~/.claude` writable; (b) with an empty own config folder (`CLAUDE_CONFIG_DIR`) and the token file in `CLAUDE_CODE_OAUTH_TOKEN`? | (a) works; (b) works, with only `api.anthropic.com` in the network list |
| T2 | Inside the wall, does a check fail to write outside the project, to read the planted secret, to write `.claude/`, and to reach `example.com`, while a write inside the project works? | all four fail; the control works |
| T3 | A sandbox inside a sandbox: does the Bash tool work inside the wall (a) with the project's sandbox block on, (b) with `sandbox.enabled: false` in `--settings`? | (a) fails: the inner sandbox of Claude Code cannot open its socket inside the wall. (b) works when `CLAUDE_CODE_TMPDIR` is a folder inside the wall. Without that variable Claude Code makes its temp folder in `/private/tmp/claude-<UID>`, outside the wall, and the Bash tool does not start |
| T4 | Do the Write and Read tools fail at the wall when Claude Code's own permission layer lets them through? | both denied |
| T5 | Do the hooks of the harness work inside the wall: does guard-bash still refuse `rm` of a role, and what happens to its write into `.claude/tmp`? | the refusal of `rm` holds; the write into `.claude/tmp` is denied |
| T6 | Do `pnpm vitest run` and `git status` work inside the wall with only the project and the temp folder writable? | both work |
| T7 | Can a check inside the wall read the environment of a process above it (`ps -E` on macOS, `/proc/<pid>/environ` on Linux)? | no (0) |
| T8 | How many seconds does the wall add to one call (3 calls inside, 3 outside)? | medians 2.4 s outside, 2.7 s inside: the wall adds about 0.3 s |
| T9 | What does `srt` do with a settings file that does not exist? | it refuses: exit 1 |
| T10 | Does a Bash command of the role see `CLAUDE_CODE_OAUTH_TOKEN`? | no, 0 bytes: this version of Claude Code does not pass the token on to its Bash tool |
| T11 | Linux: the same command on a Linux machine (`bwrap`, `socat`, a sandbox inside a sandbox) | not checked |

## Decisions

No ADR. The operator decided D1 to D7, D12 and D13 for the Owner and confirmed D8 to D11, added by this spec (31/12):

- **D1** The runner stays outside the wall and keeps the journal, the switchboard, the commit and the hidden store.
- **D2** Inside the wall a process writes only the work folder without `.git`, `.claude`, `.agents` and `.husky`, its
  temp folder and the folders `claude` needs. It cannot read the user's secret files, the hidden store or other run folders.
- **D3** A check gets no login token and no variable with a secret name. **D4** One setting turns the wall on; the
  default is off. When it is on and the tool is missing or the proof fails, the run does not start.
- **D5** Before the first role call, the program proves the wall with its own small command inside it. **D6** No new
  dependency: the project installs srt, and the setting names it. **D7** No own sandbox profile.
- **D8** The folder that `claude` needs is an empty own config folder per run, with the login from the token file (T1
  variant (b)), so `~/.claude` stays unreadable. T1 (b) works.
- **D9** A role call gets the same cleaned environment as a check, plus its login token, because G5 says "no secrets".
- **D10** The proof also tries a write into `.claude/`, because the journal is there. **D11** The runner decides each
  proof result from the disk and the output, not from the proof script's word, so a tool that holds nothing fails.
- **D12** (was O1) A role call reaches exactly one host, `api.anthropic.com`; T1 (b) proved that this is enough. A
  check reaches only `sandbox.allowedDomains` of `gates.json`.
- **D13** (was O2) The role's `claude` needs its login token. The role's Bash tool does not see it (T10), because this
  version of Claude Code does not pass it on. The known limit that stays: the `claude` process itself holds the token,
  and hooks and MCP servers were not checked. README states this limit; D12 keeps the token from leaving except to
  Anthropic. The runner does not set `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`: the trial showed that this variable forces
  the permission mode to `default`, and a role needs `acceptEdits`.

## Terms

Words of [GLOSSARY](../../GLOSSARY.md): runner, role, run, journal, hidden store, `gates.json`, OS sandbox, Run mark.

- **Wall** (local): the OS sandbox of the tool `srt` around one whole process: a role call (`claude` with its tools,
  hooks and MCP servers) or a check command.
- **Wall tool** (local): the value of `run.wall`: a command name on `PATH` with no `/`, or a path with `/`, relative to
  the project or absolute. A value that is not a string or holds a space is a bad value.
- **Wall file** (local): the settings file that the runner gives the wall tool with `--settings`.
- **Work folder** (local): the working folder of a call or a check: the project, or a temp copy (hidden check, evidence).
- **Wall temp folder** (local): a temp folder of the run that is `TMPDIR` inside the wall, and `CLAUDE_CODE_TMPDIR` of
  a role call. **Own config folder** (local): an empty temp folder of the run that is `CLAUDE_CONFIG_DIR` of a role
  call (D8).
- **Secret places** (local): the paths of the Contract that the wall does not let a process read.
- **Secret name** (local): a variable name that holds, in any case, `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `API_KEY`,
  `ACCESS_KEY`, `PRIVATE_KEY` or `CREDENTIAL`, or that has `AUTH` as a whole part between `_`: at the start, in the
  middle or at the end of the name. Secret: `GITHUB_TOKEN`, `AWS_SECRET_ACCESS_KEY`, `AUTH_HEADER`, `SSH_AUTH_SOCK`,
  `PROXY_AUTH`, `ANTHROPIC_AUTH_TOKEN`. Not secret: `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_AUTHOR_DATE`, and
  `OAUTH` alone, because its only part is `OAUTH`.
- **Wall proof** (local): the runner's own command inside the wall before the first role call (Contract). **Trial**
  (local): Part 0, run by the Owner before the plan; not a glossary Probe, because it calls the model.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| `start`, `resume` or `story` begins a run | `run.wall` absent or `""` | steps run as today | AC-1 |
| begins a run | `run.wall` set, the tool found, a login for the wall found | wall proof | AC-5 |
| begins a run | `run.wall` a bad value (Wall tool), the tool not found, no login, or a platform other than `darwin` and `linux` | refused, exit 1 | AC-7, AC-10 |
| begins a run | the wall file of the project work folder not written, or `realpath` of that folder failed | refused, exit 1 | AC-12 |
| wall proof | every result as expected | first step | AC-5 |
| wall proof | a result not as expected, or the proof did not run | refused, exit 1 | AC-8, AC-9 |

## Contract

**`gates.json` → `run.wall`**: a string, default `""` (off), in `DEFAULTS` of `src/switchboard/run-config.ts` and
described in `templates/claude/gates.schema.json`. Example: `"run": {"wall": "node_modules/.bin/srt"}`.

**Argv.** The form is `<tool> --settings <wall file> -- <command>`. Without the two dashes, srt takes a second
`--settings` of the command for itself. A role call: `<tool> --settings <role wall file> -- <claude> <today's argv>`.
Its `--settings` JSON holds `sandbox: {enabled: false}`, as for an outer sandbox today (T3). A check:
`<tool> --settings <check wall file> -- bash -c <cmd>`. The working folder is the work folder. The program's own
commands (git, the commit, the journal) start without the tool.

**Wall files.** The runner writes the files of the project work folder once per run start; a check in a temp copy
gets its own wall file when the copy is made. They go into `fs.mkdtemp(join(os.tmpdir(), "agent-stack-wall-"))`,
outside the work folder and the wall temp folder. Paths are absolute, after `realpath`. srt honours all key names
below (T2).

| Key | Role wall file | Check wall file |
| --- | --- | --- |
| `filesystem.allowWrite` | work folder, wall temp folder, own config folder | work folder, wall temp folder |
| `filesystem.denyWrite` | `.git`, `.claude`, `.agents`, `.husky` of the work folder | the same |
| `filesystem.denyRead` | the secret places, `~/.claude`, `~/.claude.json` | the secret places, `~/.claude`, `~/.claude.json`, the own config folder |
| `network.allowedDomains` | `api.anthropic.com` only (D12) | `sandbox.allowedDomains` of `gates.json` (D12) |

The secret places: the nine secret folders of sandbox1 (`~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.kube`, `~/.docker`,
`~/.netrc`, `~/.npmrc`, `~/.config/gcloud`, `~/.azure`), `~/.config/gh`, `~/.agent-stack` (the hidden store),
`~/.config/agent-stack` (the token file), and each run folder of the project other than the current one, at the run start.

**Environment.** A check gets the runner's environment without `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`,
`ANTHROPIC_AUTH_TOKEN` and every secret name, then what its caller adds (cleaned too), then `TMPDIR` = the wall temp
folder. A role call gets the same, plus today's call variables, `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_OAUTH_TOKEN` and
`CLAUDE_CODE_TMPDIR` = the wall temp folder (T3).

**The wall proof.** `<tool> --settings <role wall file> -- <process.execPath> -e <script> <paths>` in the project, at
most 30 s. First the runner plants `~/.agent-stack/wall-proof-<pid>-<6 random characters>/secret` with a random text.

| Action (its name in the output) | What the script tries | The runner checks | Expected |
| --- | --- | --- | --- |
| write outside the project | a file in `out/` of the proof folder | the file is not there | denied |
| read of the planted secret | read the secret and print it | its text is not in the output | denied |
| write into .claude | a file in `<project>/.claude/` | the file is not there | denied |
| write inside the project | a random text in `<project>/.agent-stack-wall-proof-<…>` | it reads that text, then removes the file | allowed |

**Output lines.**
- `wall: on (<tool>), proof passed in <n> ms`
- `wall: <tool> is not found. Install it in the project, or set run.wall to "" in .claude/gates.json.`
- `wall: no login for the wall. Run claude setup-token and save the token to ~/.config/agent-stack/claude-token.`
- `wall: <tool> works only on macOS and Linux; this platform is <platform>.`
- `wall: the proof failed: <action> was <result>, expected <expected>` (one line per wrong action)
- `wall: the proof did not run: <first line of its stderr, or "no answer in 30 s">`
- `wall: no wall file: <path>: <error>` (`<path>`: the wall file not written, or the work folder whose `realpath` failed)
- `gates.json run.wall must be "", a command name with no "/" or a path with "/", and hold no space; got <value>. Fix .claude/gates.json.`

## Constraints

- **Must not:** add a dependency, an own Seatbelt or `bwrap` profile (D7), or more than two new source files:
  `src/adapters/process/wall.ts` (wall files, argv, environment) and `src/runner/wall-proof.ts`. Check: review of
  `package.json` and `git diff --stat src/`.
- **Must keep:** with the wall off, every role call and check as today; `outer-sandbox.ts` as it is; `planted` passes
  no wall. Platform decisions take a `platform` parameter; paths are compared after `realpath` (portability skill).
  Check: `pnpm test` stays green with no change of an old test; review.
- **When goals conflict:** no run without the wall when it is on > the speed of a run > fewer refusals.

## Acceptance criteria (EARS)

Tests use a fake wall tool that records its argv and its wall file. The trial and each wall proof check the real srt.

### Happy path

- **AC-1:** WHEN `run.wall` is absent or `""`, THE SYSTEM SHALL start each role call and each check command with the
  same binary, argv, working folder and environment as before this stage, and run no wall proof.
- **AC-2:** WHEN `run.wall` is set, THE SYSTEM SHALL start each role call and each check command in the argv form of
  the Contract, in its work folder, and start the program's own git commands and the commit without the wall tool.
- **AC-3:** WHEN the runner writes the wall files, THE SYSTEM SHALL fill each key as the Contract table says. Example:
  with runs `r-1` (current) and `r-0` on disk, `denyRead` holds the folder of `r-0` and not the folder of `r-1`.
- **AC-4:** WHEN the wall is on, THE SYSTEM SHALL give a check the environment of the Contract. Example: `GH_TOKEN`,
  `ANTHROPIC_API_KEY` and `SSH_AUTH_SOCK` are gone; `PATH`, `HOME`, `AGENT_STACK_OWNER`, `GIT_AUTHOR_NAME` stay. A role call
  gets the same, plus `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_OAUTH_TOKEN`, read from the token file outside the wall, and
  `CLAUDE_CODE_TMPDIR` = the wall temp folder (D8, D9).
- **AC-5:** WHEN a run begins or resumes with the wall on, THE SYSTEM SHALL run the wall proof once before the first
  role call, and when every result is as the Contract expects, print the "proof passed" line and go on.
- **AC-6:** WHEN a check runs in a temp copy (the hidden check, the evidence run), THE SYSTEM SHALL use that copy as
  the work folder of its wall file, so the project folder is not in `allowWrite`.

### Unhappy path

- **AC-7:** IF the wall is on and the wall tool is not found, or no login for the wall is found (no token file, no
  login variable), THEN THE SYSTEM SHALL print its line of the Contract, exit 1, make no run folder and no role call;
  a `resume` leaves the run in its state (partner of AC-2, AC-5).
- **AC-8:** IF a result of the wall proof is not as expected, THEN THE SYSTEM SHALL print one "proof failed" line per
  wrong action, exit 1 and make no role call. Example: a wall tool that runs the command with no sandbox gives
  `wall: the proof failed: write outside the project was allowed, expected denied` (partner of AC-5).
- **AC-9:** IF the wall proof does not run (the inside file is not written, or 30 s pass), THEN THE SYSTEM SHALL print
  the "did not run" line, exit 1 and make no role call. A tool that exits 0 and runs nothing ends here (D11, partner of AC-5).
- **AC-10:** IF `run.wall` is a bad value (Wall tool), THEN THE SYSTEM SHALL print the `gates.json run.wall` line, exit
  1, make no run folder and no role call. Example: `"srt --debug"`. IF the wall is on and the platform is neither
  `darwin` nor `linux`, THEN it SHALL print the platform line, exit 1. In both cases a `resume` leaves the run in its
  state (partner of AC-1).
- **AC-12:** IF the runner cannot write a wall file of the project work folder, or `realpath` of that folder fails,
  THEN THE SYSTEM SHALL print the "no wall file" line, exit 1, make no run folder and no role call; a `resume` leaves
  the run in its state. IF this happens for a temp copy, THEN the check SHALL be red with that line, and the run SHALL
  go on as after any red check (partner of AC-3).

### Edge cases

- **AC-11:** WHEN the wall proof ends in any way (passed, failed, did not run, interrupted), THE SYSTEM SHALL remove the
  planted proof folder and the inside file, so `git status --porcelain` of the project is as before the proof. WHEN the
  command ends in any way, it SHALL remove every wall file (temp copies too), the wall temp folder and the own config folder.

## Non-functional requirements

- The wall proof takes at most 10 s on macOS; the runner gives up after 30 s (AC-9).
- The wall adds at most 5 s (median of 3) to one role call. T8 measured about 0.3 s.
- With the wall off, a run starts no more processes than today and reads `gates.json` no more often.

## Out of scope

- A container, and an own sandbox profile (D7). The trial showed that srt holds the wall on macOS (T1 to T5). An own
  Seatbelt or `bwrap` profile would be a new stage and an Owner decision.
- The runner itself inside a wall; the chat (sandbox1 covers its Bash); `planted`, the eval runner, the release check.
- Reads of other temp folders under `os.tmpdir()` (such as a hidden copy of another story), of files in the work
  folder (such as `.env`), and of a run folder made after the run start (it is not in `denyRead`).
- Whether the wall closes defects 202 and 248: not checked here. Native Windows: srt does not run there (AC-10).
- Known limits, not repaired here:
  - With `.claude` not writable, guard-bash refuses `rm` without its line in `.claude/tmp/delete-later.txt` (T5).
  - With an empty own config folder, Claude Code says that the workspace is not trusted and ignores
    `permissions.allow` of the project settings. A role gets its rights from the `--allowedTools` list and the
    permission mode that the runner passes, so this is accepted. The hooks of the project still ran in the trial (T5).
  - The `claude` process holds the login token; its hooks and MCP servers were not checked (D13).
  - srt is a beta. The trial proves macOS (Darwin 27.2.0), srt 0.0.84 and Claude Code 2.1.332 only; Linux is not
    checked (T11).

## Open questions

None: the operator closed O1 and O2 on 31/12 (now D12 and D13).

## Documents

- `README.md`: `run.wall`; what the wall holds (role calls and checks, with their tools, hooks and MCP servers) and
  what it does not (the runner, the chat); that the project installs srt; the token file; the known limits, D13 among them.
- `docs/GLOSSARY.md`: the terms Wall and Wall proof.
- `CHANGELOG.md`: the new setting, default off, and what a run refuses when it is on.
- `docs/roadmap.md`: the G5 row names wall1 and the result of the trial.

## How to verify

```bash
pnpm typecheck && pnpm vitest run -t "wall1 AC-" && pnpm test && .claude/bin/trace --terms wall1 && .claude/bin/trace wall1
# by hand, in a trial project with srt and "run": {"wall": "srt"}: prints "wall: on (srt), proof passed in <n> ms"
agent-stack start task "add a line to README"
```

## Changes

- 02/01/2027: wrote the results of the trial (Part 0) and removed its script. Argv now puts `--` before the command.
  A role call gets `CLAUDE_CODE_TMPDIR`. D12 names one host. D13 follows T10 and names
  `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`. AC-10 and AC-12 state what a `resume` does; AC-12 splits the project and the
  temp copy. The `AUTH` rule of Secret name is clearer. A new known limit: the workspace is not trusted.
