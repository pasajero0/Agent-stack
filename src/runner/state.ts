/**
 * The state of a run: `state.json` in the run folder. It holds what `Run` cannot read again, so a human can go on with
 * `agent-stack resume`. It is written before the first step and after each step, so a crash or a kill is covered too.
 */
import { readFileSync } from "node:fs";
import { isTexts } from "../shared/is-texts.js";
import { isRecord } from "../utils/is-record.js";
import { writeAtomic } from "../utils/write-atomic.js";
import { STOP_NAMES, type StopName } from "../switchboard/words.js";
import { treeNow } from "../guards/watch.js";
import type { Answer, Run, StepRecord, Wrong } from "./types.js";

export const STATE_FILE = "state.json";

type RunStatus = "running" | "stopped" | "aborted" | "done";

const STATUSES: readonly string[] = ["running", "stopped", "aborted", "done"];

export interface RunState {
  version: 1;
  id: string;
  workflow: string;
  /** The text is the one the roles see: the given text, with the accepted input and the answers of a human added. */
  task: { text: string; verify: string };
  /** `--after`: the accepted run the run started with; null when none. */
  after: string | null;
  base: string;
  lastCommit: string;
  branch: string | null;
  /** The rule files with the hash of each, as they were when this part of the run began. */
  watched: Record<string, string>;
  /** The index of the step that stopped, or that runs next. */
  at: number;
  /** Its name; null when the steps are all done. */
  step: string | null;
  status: RunStatus;
  /** How a stopped run ended; null for any other status. */
  stop: { name: StopName; reason: string; questions: string[] } | null;
  attempt: number;
  attemptCap: number;
  feedback: string | null;
  commitText: Run["commitText"];
  records: StepRecord[];
  warnings: string[];
  guaranteed: boolean;
  switchboard: string | null;
  lastReport: string;
  /** A step was at work when the state was written: a killed run then has the changes of that role. */
  atWork: boolean;
  /** The files that a role wrote against the rules of writes; a resume is refused while one of them still differs from `before`. */
  wrongFiles: Wrong | null;
  /** The files of the work tree at the end of the last step, as a git tree: a resume names what a human changed since. */
  treeNow: string;
  /** The commands the job leaves out (the story of 0.7.1); absent in the state of 0.7.0 and of a usual run. */
  leaveOut?: string[];
  /** The review base of the job; absent in the state of 0.7.0 and of a usual run. A resume checks it before it gives it to git. */
  reviewBase?: string;
  /** The plan run id and the spec path of the story, for the step `hidden`; absent in a state of an older version and of a run outside a story. */
  story?: { plan: string; spec: string };
}

const isText = (v: unknown): v is string => typeof v === "string";
const isNullable = (v: unknown, is: (x: unknown) => boolean): boolean => v === null || is(v);

const isRecordOfTexts = (v: unknown): v is Record<string, string> => isRecord(v) && Object.values(v).every(isText);

const isStepRecord = (v: unknown): v is StepRecord => isRecord(v) && isText(v.step) && typeof v.attempt === "number" && isText(v.outcome);

function isStop(v: unknown): boolean {
  return isRecord(v) && STOP_NAMES.some((n) => n === v.name) && isText(v.reason) && isTexts(v.questions);
}

/** A tree is hex only, so that a state cannot put an option into a git command. */
function isWrong(v: unknown): boolean {
  return isRecord(v) && isText(v.role) && isText(v.before) && /^[0-9a-f]{40,64}$/.test(v.before) && isTexts(v.paths);
}

function isCommitText(v: unknown): boolean {
  return isRecord(v) && isText(v.type) && isText(v.subject);
}

type Fields = Record<string, unknown>;

/** The keys that hold a text. */
const hasTexts = (v: Fields): boolean =>
  [v.workflow, v.base, v.lastCommit, v.lastReport, v.treeNow].every(isText) && isRecord(v.task) && isText(v.task.text) && isText(v.task.verify);

/** The keys that hold a text or null. */
const hasNullable = (v: Fields): boolean => [v.after, v.branch, v.step, v.feedback, v.switchboard].every((x) => isNullable(x, isText));

/** The keys that hold a number, a status, or a flag. */
const hasCounters = (v: Fields): boolean =>
  [v.at, v.attempt, v.attemptCap].every(Number.isInteger) && isText(v.status) && STATUSES.includes(v.status) && typeof v.guaranteed === "boolean" && typeof v.atWork === "boolean";

/** The keys that hold a list or a record. */
const hasLists = (v: Fields): boolean =>
  isRecordOfTexts(v.watched) && Array.isArray(v.records) && v.records.every(isStepRecord) && isTexts(v.warnings) && isNullable(v.stop, isStop) && isNullable(v.commitText, isCommitText) && isNullable(v.wrongFiles, isWrong);

/** The two keys of a story: both may be absent (a state of 0.7.0), and when they are there they are a list of texts and a text. */
const hasStory = (v: Fields): boolean =>
  (v.leaveOut === undefined || isTexts(v.leaveOut)) &&
  (v.reviewBase === undefined || isText(v.reviewBase)) &&
  (v.story === undefined || (isRecord(v.story) && isText(v.story.plan) && isText(v.story.spec)));

/** Does the value have the shape of a state of the run `id`? Each key is checked, so a hand-made or old file is refused. */
function isState(v: unknown, id: string): v is RunState {
  return isRecord(v) && v.version === 1 && v.id === id && hasTexts(v) && hasNullable(v) && hasCounters(v) && hasLists(v) && hasStory(v);
}

/** The state of a run, or why it cannot be used. The one reader of `state.json`. */
export function readState(file: string, id: string): { state: RunState } | { why: string } {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { why: `run ${id} has no state (${file} is missing); only a run that wrote its state can go on` };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { why: `${file} cannot be read (${e instanceof Error ? e.message : String(e)}); nothing is changed` };
  }
  return isState(data, id) ? { state: data } : { why: `${file} is not the state of run ${id}; nothing is changed` };
}

/** How the answer ended the run: the status, and the stop with its reason. */
function endOf(answer: Answer | null): { status: RunStatus; stop: RunState["stop"] } {
  if (answer === null) return { status: "running", stop: null };
  if (answer.kind === "stop") return { status: "stopped", stop: { name: answer.name, reason: answer.reason, questions: answer.questions } };
  return { status: answer.kind === "done" ? "done" : "aborted", stop: null };
}

/** The state of the run now. `at` is the step that stopped, or the one that runs next. */
function buildState(run: Run, at: number, answer: Answer | null): RunState {
  const { job } = run;
  return {
    version: 1,
    id: job.task.id,
    workflow: job.workflow,
    task: { text: job.task.text, verify: job.task.verify },
    after: job.after ?? null,
    base: run.base,
    lastCommit: run.watched.lastCommit,
    branch: run.watched.branch,
    watched: Object.fromEntries(run.watched.files),
    at,
    step: run.workflow.steps[at]?.step ?? null,
    ...endOf(answer),
    attempt: run.attempt,
    attemptCap: run.attemptCap,
    feedback: run.feedback,
    commitText: run.commitText,
    records: run.records,
    warnings: run.warnings,
    guaranteed: run.guaranteed,
    switchboard: run.switchboard,
    lastReport: run.lastReport,
    atWork: run.atWork,
    wrongFiles: run.wrong,
    treeNow: treeNow(job.projectDir),
    ...(job.leaveOut === undefined ? {} : { leaveOut: job.leaveOut }),
    ...(job.reviewBase === undefined ? {} : { reviewBase: job.reviewBase }),
    ...(job.story === undefined ? {} : { story: job.story }),
  };
}

/**
 * Writes the state of the run, when the job has a state file. Never throws: a state that cannot be written is a warning of
 * the run, and of the answer when there is one.
 */
export function keepState(run: Run, at: number, answer: Answer | null): void {
  const file = run.job.stateFile;
  if (file === undefined) return;
  try {
    writeAtomic(file, JSON.stringify(buildState(run, at, answer), null, 2) + "\n");
  } catch (e) {
    const lost = `the state of the run could not be written (${e instanceof Error ? e.message : String(e)}); agent-stack resume may not work for this run`;
    if (!run.warnings.includes(lost)) run.warnings.push(lost);
    if (answer !== null && answer.kind !== "refused" && !answer.warnings.includes(lost)) answer.warnings.push(lost);
  }
}
