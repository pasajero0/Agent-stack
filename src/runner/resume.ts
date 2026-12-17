/**
 * The second half of `agent-stack resume`, after the checks (`resume-checks.ts`) and the lock: the run is built again from its
 * state, and goes on from the step the options of the human point to. The run keeps its id, its folder and its journal.
 */
import { readFileSync } from "node:fs";
import { WRITE } from "../switchboard/words.js";
import { addAccepted } from "../guards/accepted-norms.js";
import { addAllowed, allowedLine } from "../guards/allowed-tests.js";
import { continueWorkflow } from "./cycle.js";
import { watch, changedSince } from "../guards/watch.js";
import { appendLine, stepLine } from "../journal/journal.js";
import type { ResumePlan } from "./resume-checks.js";
import { jobOfState } from "./resume-checks.js";
import { capOf } from "./resume-trust.js";
import { start } from "./start.js";
import type { Answer, Deps, Job, Run } from "./types.js";
import { afterRole, fresh, wordOf, wrongFiles } from "../guards/writes.js";

const unique = (list: string[]): string[] => [...new Set(list)];

/** The task text with the answers of the human added at its end, each as its own paragraph; the comment is the last. */
function textOf(plan: ResumePlan): string {
  const { options } = plan;
  const paths = unique([...plan.allowed, ...options.allowTest]);
  const added = [...(paths.length > 0 ? [allowedLine(paths)] : []), ...(options.comment === undefined ? [] : [`A human answered after a stop: ${options.comment}`])];
  return [plan.state.task.text, ...added].join("\n\n");
}

const isWriterAt = (run: Run, i: number): boolean => {
  const role = run.workflow.steps[i]?.role;
  return role !== undefined && (run.roles.get(role)?.writes.length ?? 0) > 0;
};

/** The nearest step of a writer at or before `from`; -1 when there is none. */
function writerAtOrBefore(run: Run, from: number): number {
  for (let i = Math.min(from, run.workflow.steps.length - 1); i >= 0; i--) if (isWriterAt(run, i)) return i;
  return -1;
}

/** A file that is not documentation was changed by hand: no check has seen it yet. */
const needsChecks = (run: Run, plan: ResumePlan): boolean => plan.handChanged.some((p) => wordOf(run.config.testGlobs, p) !== WRITE.docs);

/**
 * Where the run goes on: at the `onRed` step (or the nearest writer) for an answer; at the first step after the nearest writer when
 * a human changed code by hand, so that the checks see it; else at the step that stopped (the one after the commit that a kill hid).
 */
function startAt(run: Run, plan: ResumePlan): number {
  const { state, options } = plan;
  const steps = run.workflow.steps;
  const at = plan.recovered === null ? state.at : state.at + 1;
  if (options.comment !== undefined) {
    const stopped = Math.min(at, steps.length - 1);
    const onRed = steps.findIndex((s) => s.step === steps[stopped]?.onRed);
    if (onRed !== -1) return onRed;
    const writer = writerAtOrBefore(run, stopped);
    return writer === -1 ? stopped : writer;
  }
  // A writer that stopped runs again, also after a hand change; only a stop after the writer sends the run to the step after it.
  return needsChecks(run, plan) && !isWriterAt(run, at) ? writerAtOrBefore(run, at) + 1 : at;
}

/** The notes that only a resume has: what a human changed, and what a human accepted. */
function notesOf(plan: ResumePlan): string[] {
  const hand = plan.handChanged.length === 0 ? [] : [`files were changed by hand since the run stopped; they will be in the commit of the task: ${plan.handChanged.join(", ")}`];
  const norms = plan.measures.map((m) => `a human accepted a broken norm: ${m.name}${m.file === undefined ? "" : ` ${m.file}`} is ${m.value}: ${plan.options.acceptNorm ?? ""}`);
  return [...hand, ...norms];
}

/** The commit step made its commit, and the run was killed before its state was written: the record, and the line of the journal, are made now. */
function recoverCommit(run: Run, plan: ResumePlan, sha: string): void {
  const step = run.workflow.steps[plan.state.at];
  if (step === undefined) return;
  const record = { step: step.step, attempt: run.attempt, outcome: "ok" as const, commit: sha };
  run.records.push(record);
  run.warnings.push(`the commit ${sha.slice(0, 7)} was made before the state of the run was written (the run was killed after it); the run goes on after it`);
  const { journal } = run.job;
  if (journal === undefined) return;
  let text = "";
  try {
    text = readFileSync(journal, "utf8");
  } catch {
    // no journal yet: the line is the first
  }
  if (!text.includes(sha)) appendLine(journal, stepLine(run, step, record, { seconds: 0, load: null }));
}

/** The attempts: a comment gives as many new ones as the workflow has; the cap of the state is cut to what the workflow allows. */
function setAttempts(run: Run, plan: ResumePlan): void {
  const { state } = plan;
  const answered = plan.options.comment !== undefined;
  const attempts = run.workflow.attempts ?? 1;
  const { attempt, cap } = capOf(state, attempts);
  run.attempt = answered ? attempt + 1 : attempt;
  run.attemptCap = answered ? attempt + attempts : cap;
  run.feedback = answered ? (state.stop?.reason ?? null) : state.feedback;
}

/** The run of the state, with the answers of the human applied. */
function apply(run: Run, plan: ResumePlan): void {
  const { state, options } = plan;
  run.job = { ...run.job, task: { ...run.job.task, text: textOf(plan) } };
  run.base = state.base;
  run.watched = { ...watch(run.job.projectDir), lastCommit: plan.recovered ?? state.lastCommit };
  run.records = [...state.records];
  run.warnings = unique([...state.warnings, ...run.warnings, ...notesOf(plan)]);
  run.guaranteed = state.guaranteed && run.guaranteed;
  run.switchboard = state.switchboard;
  run.allowedTests = unique([...plan.allowed, ...options.allowTest]);
  run.lastReport = state.lastReport;
  run.commitText = state.commitText;
  setAttempts(run, plan);
  if (plan.recovered !== null) recoverCommit(run, plan, plan.recovered);
  // Code that a human wrote by hand is seen by no check yet: what ran before does not count for it.
  if (needsChecks(run, plan)) run.checksFrom = run.records.length;
}

/** The decisions of the human are written first: the rule files are read after, so the new files are no change of the run. */
function writeDecisions(run: Run, plan: ResumePlan): string | null {
  const { acceptNorm, allowTest } = plan.options;
  try {
    if (allowTest.length > 0) addAllowed(run.job.projectDir, plan.state.id, allowTest);
    if (acceptNorm !== undefined) addAccepted(run.job.projectDir, plan.measures, { branch: plan.state.branch ?? "", run: plan.state.id, reason: acceptNorm.trim() });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * A run that was killed in a role step: what its role changed goes through the rules of writes now, with the put-back of
 * deleted old tests, before the step runs again. A stop here is the stop of the resume.
 */
function interrupted(run: Run, plan: ResumePlan): Run["earlyStop"] {
  const { state } = plan;
  const role = run.workflow.steps[state.at]?.role;
  if (state.status !== "running" || !state.atWork || role === undefined) return undefined;
  const checked = afterRole(run, role, changedSince(run.job.projectDir, state.treeNow), state.treeNow);
  fresh(run, checked.warnings);
  // The same list as after a call: the next resume is refused while one of these files is there.
  run.wrong = wrongFiles(role, state.treeNow, checked);
  const { stop } = checked;
  if (stop === null) return undefined;
  return { name: stop.outcome === "old-test" ? "old-test" : "blocked", reason: stop.reason ?? "", ...(stop.oldTests === undefined ? {} : { oldTests: stop.oldTests }) };
}

/** Goes on with the stopped run. A refusal here (the files changed since the checks) leaves the run folder as it was. */
export async function resumeWorkflow(job: Job, deps: Deps, plan: ResumePlan): Promise<Answer> {
  // What the caller gave (the journal, the state file, the signal, the lock check) stays; the task is that of the state.
  const started = start({ ...job, ...jobOfState(job.projectDir, plan.state) }, deps, { resume: true });
  if (!started.ok) return { kind: "refused", reasons: started.reasons };
  const { run } = started;
  const why = writeDecisions(run, plan);
  if (why !== null) return { kind: "refused", reasons: [why] };
  apply(run, plan);
  const early = interrupted(run, plan);
  if (early !== undefined) run.earlyStop = early;
  return continueWorkflow(run, deps, startAt(run, plan));
}
