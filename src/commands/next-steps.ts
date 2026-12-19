/** The next-steps text that `generate` and `init` print after the harness is written. */
import { log } from "../utils/logger.js";

/** What to do right after the harness lands in a repo — shared by `generate` and `init`. */
export function printNextSteps(): void {
  log.dim("  Next steps:");
  log.dim("  • Review .claude/gates.json — base branch, specGate (strict|stage|off), test/lint commands, mode");
  log.dim("  • Personal harness? Add /.claude/, /.agents/ and /CLAUDE.md to .git/info/exclude (else each start is refused: the working tree is not clean); keep CODEMAP.md tracked — it is the project's map");
  log.dim('  • The runner: commit the harness, then in a terminal: agent-stack start task "<what to do>" --verify "<command>"');
  log.dim("  • Work a stage: /grill → /spec <stage> → human merges the spec MR → /plan <stage> → implement");
  log.dim("  • Code edits stay blocked until the stage's spec is merged — that is the spec-gate working");
  log.dim("  • Generate rules: run the pattern-scout subagent (.claude/rules/ is empty by design)");
}
