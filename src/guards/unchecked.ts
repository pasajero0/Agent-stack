/** Code that no check saw: the run still ends as done, but it has no guarantees. */
import { isCommitStep } from "../switchboard/rules.js";
import { GENERATE, isCheck, WRITE } from "../switchboard/words.js";
import { taskPaths } from "./task-paths.js";
import type { CommandRecord, Run } from "../runner/types.js";
import { stepWritesCode, wordOf } from "./writes.js";

const UNCHECKED = "no check ran after the code was written: this run has no guarantees";

/** The commands of the steps after the last step of a role that writes code or tests and before the commit step, in the order they ran. */
function sinceWriter(run: Run): CommandRecord[] {
  const last = run.records.map((r) => stepWritesCode(run, r.step)).lastIndexOf(true);
  // Records before `checksFrom` ran before a human changed code by hand: they are no check of this code.
  // A check that stands after the commit step proves nothing for the commit (a workflow with no commit step has no such limit).
  const steps = run.workflow.steps;
  const commitAt = steps.find(isCommitStep)?.index ?? Infinity;
  const beforeCommit = (step: string): boolean => (steps.find((s) => s.step === step)?.index ?? 0) < commitAt;
  return run.records.slice(Math.max(last + 1, run.checksFrom)).filter((r) => beforeCommit(r.step)).flatMap((r) => r.commands ?? []);
}

/** A check ended with exit 0 after the last command that only generates and ran: it writes files that an earlier check did not see. `norms` and `plan-check` are no check. */
function checkedLast(commands: CommandRecord[]): boolean {
  const lastGenerate = commands.map((c) => c.name === GENERATE && c.exit !== null).lastIndexOf(true);
  return commands.slice(lastGenerate + 1).some((c) => isCheck(c.name) && c.exit === 0);
}

/** The note when the task changed a file that is not documentation and no check saw it; else null. */
function uncheckedNote(run: Run): string | null {
  const changed = taskPaths(run.job.projectDir, run.base).some((p) => wordOf(run.config.testGlobs, p) !== WRITE.docs);
  return changed && !checkedLast(sinceWriter(run)) ? UNCHECKED : null;
}

/** `uncheckedNote`, but a throw (git) is a note too: it must not lose the answer after the commit. */
export function uncheckedWarning(run: Run): string | null {
  try {
    return uncheckedNote(run);
  } catch (e) {
    return `could not tell whether a check saw the code (${e instanceof Error ? e.message : String(e)}): this run has no guarantees`;
  }
}
