/**
 * The second half of `agent-stack resume`, after the checks (`resume-checks.ts`) and the lock: the run is built again from its
 * state, and goes on from the step the options of the human point to. The run keeps its id, its folder and its journal.
 */
import { readJournal } from "../journal/read-journal.js";
import { isReviewNote, WRITE } from "../switchboard/words.js";
import { addAccepted } from "../guards/accepted-norms.js";
import { addMoney } from "../guards/added-money.js";
import { centsOf } from "./resume-money.js";
import { addAllowed, allowedLine, readAllowed, withoutAllowedLine } from "../guards/allowed-tests.js";
import { continueWorkflow } from "./cycle.js";
import { watch, changedSince } from "../guards/watch.js";
import { appendLine, commentLine, QUESTION_PREFIX, questionNotes, stepLine, yesLine, type YesDecision } from "../journal/journal.js";
import type { ResumePlan } from "./resume-checks.js";
import { jobOfState } from "./resume-checks.js";
import { capOf } from "./resume-trust.js";
import { start } from "./start.js";
import { wallUp } from "./wall-proof.js";
import type { Answer, Deps, Job, Run } from "./types.js";
import { afterRole, fresh, stepWritesCode, wordOf, wrongFiles } from "../guards/writes.js";
import { measureText } from "../guards/accepted-norms.js";

const unique = (list: string[]): string[] => [...new Set(list)];

/** The answer line of a comment: a human's as given; the operator's is one paragraph, each line break a space. */
const answerLine = (plan: ResumePlan, comment: string): string =>
  plan.commentBy === "operator" ? `The operator answered after a stop: ${comment.replace(/\r\n|\r|\n/g, " ")}` : `A human answered after a stop: ${comment}`;

/** The task text with the answers added at its end, each as its own paragraph; the comment is the last. `operator`: the operator allowed old tests. */
function textOf(plan: ResumePlan, operator: boolean): string {
  const { options } = plan;
  const paths = unique([...plan.allowed, ...options.allowTest]);
  const added = [...(paths.length > 0 ? [allowedLine(paths, operator)] : []), ...(options.comment === undefined ? [] : [answerLine(plan, options.comment)])];
  // The text of the state holds the line of an earlier resume: it is said again with the whole list, never twice.
  return [withoutAllowedLine(plan.state.task.text), ...added].join("\n\n");
}

const isWriterAt = (run: Run, i: number): boolean => {
  const role = run.workflow.steps[i]?.role;
  return role !== undefined && (run.roles.get(role)?.writes.length ?? 0) > 0;
};

/** Does the step at `i` write code or tests? The same rule as the end of a run: a step that writes only docs does not. */
const isCodeWriterAt = (run: Run, i: number): boolean => {
  const step = run.workflow.steps[i];
  return step !== undefined && stepWritesCode(run, step.step);
};

/** The nearest step at or before `from` that `is` true for; -1 when there is none. */
function writerAtOrBefore(run: Run, from: number, is: (run: Run, i: number) => boolean = isWriterAt): number {
  for (let i = Math.min(from, run.workflow.steps.length - 1); i >= 0; i--) if (is(run, i)) return i;
  return -1;
}

/** A file that is not documentation was changed by hand: no check has seen it yet. */
const needsChecks = (run: Run, plan: ResumePlan): boolean => plan.handChanged.some((p) => wordOf(run.config.testGlobs, p) !== WRITE.docs);

/**
 * Where the checks of code that a human changed begin: the step after the last step that writes code before `at`; a workflow with no
 * such step (spec, plan) goes on at its first `run` step before `at`, else at `at`.
 */
function checksFrom(run: Run, at: number): number {
  const writer = writerAtOrBefore(run, at, isCodeWriterAt);
  if (writer !== -1) return writer + 1;
  const first = run.workflow.steps.findIndex((s, i) => i < at && s.run !== undefined);
  return first === -1 ? at : first;
}

/** The step an answer goes to: the `onRed` of the step that stopped, or its nearest writer. After a hand change of code it is no later than the writer of code (or the first check), so the checks see the change. */
function answerAt(run: Run, plan: ResumePlan, stopped: number): number {
  const steps = run.workflow.steps;
  const onRed = steps.findIndex((s) => s.step === steps[stopped]?.onRed);
  const writer = writerAtOrBefore(run, stopped);
  const start = onRed !== -1 ? onRed : writer === -1 ? stopped : writer;
  if (!needsChecks(run, plan)) return start;
  const code = writerAtOrBefore(run, stopped, isCodeWriterAt);
  return Math.min(start, code !== -1 ? code : checksFrom(run, stopped));
}

/**
 * Where the run goes on: at the `onRed` step (or the nearest writer) for an answer; at the first step after the last step that
 * writes code when a human changed code by hand, so that the checks see it (a step that writes only docs is no such step); else at the step that stopped (the one after the commit that a kill hid).
 */
function startAt(run: Run, plan: ResumePlan): number {
  const { state, options } = plan;
  const at = plan.recovered === null ? state.at : state.at + 1;
  if (options.comment !== undefined) return answerAt(run, plan, Math.min(at, run.workflow.steps.length - 1));
  // A writer of code that stopped runs again, also after a hand change; only a stop after it sends the run to the step after it.
  return needsChecks(run, plan) && !isCodeWriterAt(run, at) ? checksFrom(run, at) : at;
}

/** A human answered with a comment: the questions and the review notes of the attempts before the answer are no longer open. They stay in the journal. */
const closedByAnswer = (options: ResumePlan["options"], note: string): boolean => options.comment !== undefined && (note.startsWith(QUESTION_PREFIX) || isReviewNote(note));

/** After a stop `old-test`, a question that names a file that the human allowed (`--allow-test`) is answered by that. Every other question stays open. */
const closedByAllow = (plan: ResumePlan, note: string): boolean =>
  plan.state.stop?.name === "old-test" && note.startsWith(QUESTION_PREFIX) && plan.options.allowTest.some((file) => note.includes(file));

/** A resume with no comment is no answer: the questions of the step that stopped are still open, so they are warnings of the run again. */
const openQuestions = (plan: ResumePlan): string[] =>
  plan.options.comment === undefined ? questionNotes({ questions: plan.state.stop?.questions ?? [] }).filter((note) => !closedByAllow(plan, note)) : [];

/** The notes that only a resume has: what a human changed, and what a human accepted. */
function notesOf(plan: ResumePlan): string[] {
  const hand = plan.handChanged.length === 0 ? [] : [`files were changed by hand since the run stopped; they will be in the commit of the task: ${plan.handChanged.join(", ")}`];
  const who = plan.by === "operator" ? "the operator" : "a human";
  const norms = plan.measures.map((m) => `${who} accepted a broken norm: ${measureText(m)}: ${plan.options.acceptNorm ?? ""}`);
  return [...hand, ...norms];
}

/** Does a step line of the journal have this commit? Only its `commit` counts, so a comment that names the sha hides nothing. A journal that is not there has none. */
function hasCommitLine(file: string, sha: string): boolean {
  try {
    return readJournal(file).lines.some((l) => l["type"] === "step" && l["commit"] === sha);
  } catch {
    return false;
  }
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
  if (!hasCommitLine(journal, sha)) appendLine(journal, stepLine(run, step, record, { seconds: 0, load: null }));
}

/**
 * The attempts: a comment gives as many new ones as the workflow has; the cap of the state is cut to what the workflow allows.
 * With `--allow-test` and a comment the attempt stays, and the cap counts it: the old test was the only reason of the stop.
 */
function setAttempts(run: Run, plan: ResumePlan): void {
  const { state } = plan;
  const answered = plan.options.comment !== undefined;
  const sameAttempt = answered && plan.options.allowTest.length > 0;
  const attempts = run.workflow.attempts ?? 1;
  const { attempt, cap } = capOf(state, attempts);
  run.attempt = answered && !sameAttempt ? attempt + 1 : attempt;
  run.attemptCap = sameAttempt ? attempt + attempts - 1 : answered ? attempt + attempts : cap;
  run.feedback = answered ? (state.stop?.reason ?? null) : state.feedback;
}

/** The run of the state, with the answers of the human applied. */
function apply(run: Run, plan: ResumePlan): void {
  const { state, options } = plan;
  const permit = readAllowed(run.job.projectDir, state.id);
  const operator = "paths" in permit && permit.operator === true;
  run.job = { ...run.job, task: { ...run.job.task, text: textOf(plan, operator) } };
  run.base = state.base;
  run.watched = { ...watch(run.job.projectDir), lastCommit: plan.recovered ?? state.lastCommit };
  run.records = [...state.records];
  run.warnings = unique([...state.warnings.filter((w) => !closedByAnswer(options, w) && !closedByAllow(plan, w)), ...run.warnings, ...openQuestions(plan), ...notesOf(plan)]);
  run.guaranteed = state.guaranteed && run.guaranteed;
  run.switchboard = state.switchboard;
  run.allowedTests = unique([...plan.allowed, ...options.allowTest]);
  if (operator) run.operatorAllowed = true;
  run.lastReport = state.lastReport;
  run.commitText = state.commitText;
  setAttempts(run, plan);
  if (plan.recovered !== null) recoverCommit(run, plan, plan.recovered);
  // Code that a human wrote by hand is seen by no check yet: what ran before does not count for it.
  if (needsChecks(run, plan)) run.checksFrom = run.records.length;
}

/**
 * Writes the permission file and the accepted norms (the operator's yes marks both), then the comment line, right before the yes line.
 * A failed write of a file throws before the comment line, so a refused resume leaves no comment line in the journal.
 */
function writeFiles(run: Run, plan: ResumePlan): void {
  const { acceptNorm, allowTest, comment } = plan.options;
  const { journal } = run.job;
  const operator = plan.by === "operator";
  if (allowTest.length > 0) addAllowed(run.job.projectDir, plan.state.id, allowTest, operator);
  if (acceptNorm !== undefined) addAccepted(run.job.projectDir, plan.measures, { branch: plan.state.branch ?? "", run: plan.state.id, reason: acceptNorm.trim(), ...(operator ? { by: "operator" as const } : {}) });
  if (journal !== undefined && comment !== undefined) appendLine(journal, commentLine(plan.state.id, plan.commentBy ?? "human", comment));
}

/** Writes the yes line only (answer A10): last, after the files and the comment line; no yes line when the human decided nothing. `cents` is the added money, or null. */
function writeYes(run: Run, plan: ResumePlan, cents: number | null): void {
  const { acceptNorm, allowTest } = plan.options;
  const decisions: YesDecision[] = [
    ...(allowTest.length > 0 ? [{ allowTest }] : []),
    ...(acceptNorm === undefined ? [] : [{ acceptNorm: acceptNorm.trim(), norms: plan.measures.map(measureText) }]),
    ...(cents === null ? [] : [{ moreUsd: cents / 100 }]),
    ...(plan.ruleFiles.length > 0 ? [{ ruleFiles: plan.ruleFiles }] : []),
  ];
  const { journal } = run.job;
  if (journal !== undefined && decisions.length > 0) appendLine(journal, yesLine(plan.state.id, plan.by ?? "terminal", decisions));
}

/**
 * The decisions of the human are written first: the rule files are read after, so the new files are no change of the run.
 * The added money is written last: after a failed write of another decision there is no money entry, so a second try adds it once.
 */
function writeDecisions(run: Run, plan: ResumePlan): string | null {
  const { moreUsd } = plan.options;
  try {
    writeFiles(run, plan);
    const cents = moreUsd === undefined ? null : centsOf(moreUsd);
    writeYes(run, plan, cents);
    if (cents !== null) addMoney(run.job.projectDir, plan.state.id, cents / 100, new Date().toISOString());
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
  const started = start({ ...job, ...jobOfState(job.projectDir, plan.state) }, deps, { resume: true, base: plan.state.base });
  if (!started.ok) return { kind: "refused", reasons: started.reasons };
  const { run } = started;
  const walled = await wallUp(run, deps);
  if (walled !== null) return { kind: "refused", reasons: walled };
  try {
    const why = writeDecisions(run, plan);
    if (why !== null) return { kind: "refused", reasons: [why] };
    apply(run, plan);
    const early = interrupted(run, plan);
    if (early !== undefined) run.earlyStop = early;
    return await continueWorkflow(run, deps, startAt(run, plan));
  } finally {
    run.wall?.close();
  }
}
