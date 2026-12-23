/** Code that no check saw: the run still ends as done, but it has no guarantees. */
import { canProve, GENERATE, isCheck, isCommitStep, LINT, TASK_VERIFY, WRITE } from "../switchboard/words.js";
import { taskPaths } from "./task-paths.js";
import { isTheVerify } from "./the-verify.js";
import type { CommandRecord, Run } from "../runner/types.js";
import { stepWritesCode, wordOf } from "./writes.js";

const UNCHECKED = "no check ran after the code was written: this run has no guarantees";
const LINT_ONLY = "only lint ran after the code was written, no test: this run has no guarantees";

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

/** The commands that ended with exit 0 after the last command that only generates and ran: it writes files that an earlier check did not see. */
function greenLast(commands: CommandRecord[]): CommandRecord[] {
  const lastGenerate = commands.map((c) => c.name === GENERATE && c.exit !== null).lastIndexOf(true);
  return commands.slice(lastGenerate + 1).filter((c) => c.exit === 0);
}

/** The command of the task counts not when its whole text is the text of `lint`: a fix run after a red `lint` gets that text. */
const lintOnly = (run: Run, name: string): boolean => name === TASK_VERIFY && isTheVerify(run, LINT);

/** The note when the task changed a file that is not documentation and no command that can prove behaviour saw it; else null. */
function uncheckedNote(run: Run): string | null {
  const changed = taskPaths(run.job.projectDir, run.base).some((p) => wordOf(run.config.testGlobs, p) !== WRITE.docs);
  if (!changed) return null;
  const green = greenLast(sinceWriter(run));
  if (green.some((c) => canProve(c.name) && !lintOnly(run, c.name))) return null;
  return green.some((c) => isCheck(c.name)) ? LINT_ONLY : UNCHECKED;
}

/** `uncheckedNote`, but a throw (git) is a note too: it must not lose the answer after the commit. */
export function uncheckedWarning(run: Run): string | null {
  try {
    return uncheckedNote(run);
  } catch (e) {
    return `could not tell whether a check saw the code (${e instanceof Error ? e.message : String(e)}): this run has no guarantees`;
  }
}
