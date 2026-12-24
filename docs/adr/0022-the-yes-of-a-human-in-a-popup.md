# 0022. The yes of a human is given in a popup of Claude Code

- **Status:** Accepted — the Owner answered Q1 and Q2 of the spec `approve1`
- **Decided:** 2026-12-23
- **Recorded:** 2026-12-23
- **Applies to:** `templates/claude/hooks/guard-bash.sh`, `src/claude/sandbox.ts`, `src/commands/accept.ts`,
  `src/commands/resume.ts`
- **Changes:** one rule of `docs/specs/sandbox1/SPEC.md`: until now the sandbox block held no `excludedCommands` of its own

## Context

- Five decisions of a human work only in a terminal of the human: `accept`, `resume --allow-test`,
  `resume --accept-norm`, `resume --more-usd`, and a resume after a rule file changed.
- Goal of the Owner: when they are away from the computer, they confirm from the phone, through Remote Control.
- A live probe on 2026-12-23: an `ask` answer of guard-bash showed the popup on the phone in `auto` mode, and a yes ran
  the command.
- The sandbox of Claude Code closes `.agents/accepted/` and `.claude/tmp/workflow-runs/` to Bash, so a command that
  writes there must leave the sandbox.

## Decision

1. **Q1 — the popup of Claude Code.** guard-bash answers `ask` for a popup form (`agent-stack accept <run-id> --popup`,
   `agent-stack resume <run-id> [options] --popup`). Claude Code shows its permission popup, also on the phone.
2. **Q2 — `sandbox.excludedCommands` with the exact popup forms only.** `generate` and `update` write two entries that
   end in `--popup`: one for `accept` and one for `resume`. A hidden form (`xargs`, a variable, a script) does not start
   with an entry, so it stays inside the sandbox and cannot write.
3. This changes one rule of `docs/specs/sandbox1/SPEC.md`: until now the sandbox block held no `excludedCommands` of its
   own. `allowUnsandboxedCommands` stays `false`.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| A question with buttons | A second way to ask, with its own code and its own probe; the popup is already tested on the phone. |
| A wider `excludedCommands` entry (for example all of `agent-stack`) | Any `agent-stack` command, also one that a role or a hidden form starts, would leave the sandbox. |

## Consequences

- The hook is the lock against the chat for the exact form. The program cannot see the popup. Where the sandbox is off,
  the hook is the only lock.
- A role of a run and a subagent are still refused, and no refusal line of guard-bash tells them about `--popup`. Four
  texts of the program, guard-file and `accept` name the popup form to every caller, because they cannot tell the operator
  chat from a role (`onloop2`).
- The terminal way keeps working. The acceptance mark and the yes line say how the yes came: `by` is `popup` or
  `terminal`.
- A user who has an older harness removes an old `excludedCommands` entry by hand. Exception (`onloop2`): in the project of agent-stack `update` takes the
  two old `node bin/cli.mjs … --popup` entries out.
