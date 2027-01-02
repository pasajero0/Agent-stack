/** Runs one step. Its keys in the file decide the kind: `role` calls a role, `run` runs commands, neither commits. */
import { commitPaths, mustGit, normaliseHeader } from "../adapters/git/git.js";
import { isCommitStep, isReviewNote, runsEvidence, runsHidden } from "../switchboard/words.js";
import type { Role, Step } from "../switchboard/types.js";
import { commandStep } from "../checks/commands.js";
import { evidenceStep } from "../checks/evidence-step.js";
import { hiddenStep } from "../checks/hidden-step.js";
import { leftToEnd, seenFrom } from "../checks/step-commands.js";
import { changedSince, treeNow } from "../guards/watch.js";
import { taskPaths } from "../guards/task-paths.js";
import type { CommandRecord, Deps, RoleAnswer, RoleRequest, Run, StepResult, Task } from "./types.js";
import { afterRole, beforeCommit, fresh, noted, stepWritesCode, wrongFiles } from "../guards/writes.js";

/** Calls a role and says which files it changed during the call, and the tree before the call. */
async function callRole(dir: string, request: RoleRequest, deps: Deps, heard: Heard): Promise<{ answer: RoleAnswer; wrote: string[]; before: string }> {
  const before = treeNow(dir);
  const answer = await deps.callRole(request);
  heard.answer = answer;
  return { answer, wrote: changedSince(dir, before), before };
}

/** The answer of the role, kept as soon as it is there: a failure after it must not lose its questions. */
interface Heard {
  answer?: RoleAnswer;
}

/** What the call of a role gave, for a step that failed after it: the questions and the facts of the call. */
function heardFacts(heard: Heard): Pick<StepResult, "questions" | "call"> {
  const { answer } = heard;
  return { ...(answer?.questions === undefined ? {} : { questions: answer.questions }), ...(answer?.call === undefined ? {} : { call: answer.call }) };
}

/** The commands of the steps after the last step that writes code, in the order they ran; `afterWriter` is false when no such step ran yet. A step that writes only docs does not reset them. */
function ranSinceWriter(run: Run): { ran: CommandRecord[]; afterWriter: boolean } {
  const last = run.records.map((r) => stepWritesCode(run, r.step)).lastIndexOf(true);
  // Records before `checksFrom` ran before a human changed code by hand: they are no check of this code.
  const from = Math.max(last + 1, run.checksFrom);
  return { ran: run.records.slice(from).flatMap((r) => r.commands ?? []), afterWriter: last !== -1 || run.checksFrom > 0 };
}

/** What the request tells a role about a story: where its diff starts, and which commands wait for the end. Nothing for a usual run. */
function storyFacts(run: Run): Pick<RoleRequest, "fromReviewBase" | "leftToEnd"> {
  const left = leftToEnd(run);
  return { ...(run.job.reviewBase === undefined ? {} : { fromReviewBase: true }), ...(left === undefined ? {} : { leftToEnd: left }) };
}

/** What the last review of this step found: from the newest record of the step that is red or ok. The state reader does not check the fields, so check them here. */
function earlierFindings(run: Run, role: Role, step: string): Pick<RoleRequest, "earlierFindings"> {
  if (role.writes.length > 0) return {};
  const last = [...run.records].reverse().find((r) => r.step === step && (r.outcome === "red" || r.outcome === "ok"));
  if (last === undefined) return {};
  const notes: unknown = last.call?.warnings;
  const text =
    last.outcome === "red"
      ? last.reason
      : Array.isArray(notes) && notes.every((n) => typeof n === "string")
        ? (notes as string[]).filter(isReviewNote).join("\n")
        : "";
  return typeof text === "string" && text.trim() !== "" ? { earlierFindings: text } : {};
}

/** The old test files a human or the operator allowed, and whose they are; nothing when none are allowed. */
const allowedFacts = (run: Run): Pick<RoleRequest, "allowedTests" | "operatorAllowed"> =>
  run.allowedTests.length === 0 ? {} : { allowedTests: run.allowedTests, ...(run.operatorAllowed === true ? { operatorAllowed: true } : {}) };

async function roleStep(run: Run, who: { name: string; step: string }, deps: Deps, heard: Heard): Promise<StepResult> {
  const { name, step } = who;
  const role = run.roles.get(name);
  if (role === undefined) throw new Error(`${run.boardFiles.roles} has no role "${name}"`);
  const { projectDir, task, signal } = run.job;
  const { attempt, feedback } = run;
  run.feedback = null;
  const request = { name, step, role, task, attempt, feedback, base: seenFrom(run), report: run.lastReport, ...storyFacts(run), ...earlierFindings(run, role, step), ...allowedFacts(run), ...ranSinceWriter(run), ...(run.money ? { money: run.money } : {}), ...(signal ? { signal } : {}), ...(run.wall ? { wall: run.wall } : {}) };
  const { answer, wrote, before } = await callRole(projectDir, request, deps, heard);
  if (answer.report !== undefined) run.lastReport = answer.report;
  const call = answer.call === undefined ? {} : { call: answer.call };
  // The notes of a role reach the final answer, not only the journal.
  run.warnings.push(...(answer.call?.warnings ?? []));
  const checked = afterRole(run, name, wrote, before);
  const { stop, warnings } = checked;
  run.wrong = wrongFiles(name, before, checked);
  const questions = answer.questions === undefined ? {} : { questions: answer.questions };
  return settle(run, answer, stop, { ...call, ...questions, ...noted(fresh(run, warnings)) });
}

/** The program's stop wins over the answer of the role; if the role also gave a reason, both stay. */
function settle(run: Run, answer: RoleAnswer, stop: StepResult | null, extra: Partial<StepResult>): StepResult {
  if (stop !== null) return { ...stop, ...(answer.kind === "ok" ? {} : { reason: bothReasons(stop, answer) }), ...extra };
  if (answer.kind !== "ok") return { outcome: answer.kind, reason: answer.reason, ...extra };
  if (answer.commit !== undefined && answer.commit.subject.trim() !== "") run.commitText = answer.commit;
  return { outcome: "ok", ...extra };
}

/** The reason of the program, and what the role itself answered (BLOCKED, TEST_CONFLICT, red). */
function bothReasons(stop: StepResult, answer: Exclude<RoleAnswer, { kind: "ok" }>): string {
  return `${stop.reason ?? ""}\nthe role itself answered (${answer.kind}): ${answer.reason}`;
}

/** The first line of the task text, or its id, when no role gave a subject. */
const defaultSubject = (task: Task): string => task.text.trim().split("\n")[0] || `task ${task.id}`;

/** Commits what changed since the last commit of the runner (the start, when it made none). */
function commitStep(run: Run): StepResult {
  const { projectDir: dir, task } = run.job;
  // This resets the whole index to HEAD, and no file on the disk. It is safe here: the start refuses a tree that is not
  // clean, so nothing was staged before the task, and what is staged now is from a role or from a commit that git
  // refused. Without it, a staged file that is no longer on the disk stays in the index after the commit.
  mustGit(dir, ["reset", "-q"]);
  // A command (a generating command, for example) may have changed what no role did, so the rules of writes run again here.
  const { stop, warnings } = beforeCommit(run);
  const notes = noted(fresh(run, warnings));
  if (stop !== null) return { ...stop, ...notes };
  const paths = taskPaths(dir, run.watched.lastCommit);
  if (paths.length === 0) return { outcome: "blocked", reason: "the task changed no file; there is nothing to commit" };
  // The scope is that of a single task.
  const header = normaliseHeader(run.commitText?.type ?? "chore", "task", run.commitText?.subject ?? defaultSubject(task));
  const c = commitPaths(dir, paths, header, `Run: ${task.id}`);
  if (!c.ok || c.sha === null) return { outcome: "red", reason: `git refused the commit "${header}":\n${c.output.trim()}` };
  run.watched.lastCommit = c.sha;
  return { outcome: "ok", commit: c.sha, ...notes };
}

/** An error thrown in a step (the role call, git) ends it as blocked, so the records are not lost. */
export async function runStep(run: Run, step: Step, deps: Deps): Promise<StepResult> {
  const heard: Heard = {};
  try {
    // Only the step with the reserved name "commit" has neither key: the start refuses any other one (rules.ts), so a step
    // that forgot its role does not become a commit.
    if (isCommitStep(step)) return commitStep(run);
    if (runsHidden(step)) return await hiddenStep(run, step.step, deps);
    if (runsEvidence(step)) return await evidenceStep(run, step.step);
    if (step.role !== undefined) return await roleStep(run, { name: step.role, step: step.step }, deps, heard);
    return await commandStep(run, step.run ?? []);
  } catch (e) {
    return { outcome: "blocked", reason: `an error in the step: ${e instanceof Error ? e.message : String(e)}`, ...heardFacts(heard) };
  }
}
