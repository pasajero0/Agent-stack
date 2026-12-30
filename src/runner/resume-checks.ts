/**
 * `agent-stack resume`: the checks before a stopped run goes on. They only read: a refusal leaves the run folder as it was.
 * The second half of a resume (the lock, the files, the steps) is in `resume.ts`.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { currentBranch, git, headSha } from "../adapters/git/git.js";
import { isRunId } from "../shared/run-id.js";
import { judge, readAccepted, parseBroken, type Measure } from "../guards/accepted-norms.js";
import { notAllowable, readAllowed } from "../guards/allowed-tests.js";
import { changedSince } from "../guards/watch.js";
import { notAHuman, ownTerminal, popupProblem } from "../guards/human.js";
import { ownerMark } from "../guards/machine.js";
import { operatorCovers } from "../guards/operator-yes.js";
import type { CommentBy, YesBy } from "../shared/yes-by.js";
import { HEALTH_SCRIPT, isBroken } from "../checks/norms.js";
import { runHealth } from "../checks/norms-run.js";
import { moneyProblems } from "./resume-money.js";
import { baseProblem, stepProblem, storyProblems } from "./resume-trust.js";
import { resolveCommit } from "../guards/acceptance-mark.js";
import { loadBoard } from "../switchboard/load.js";
import { shellWord } from "../shared/shell-word.js";
import { isCommitStep } from "../switchboard/words.js";
import { WORKFLOW_RUNS_DIR, runFolder } from "../journal/run-folder.js";
import { start } from "./start.js";
import { storyOfRun } from "./story-state.js";
import { readState, STATE_FILE, type RunState } from "./state.js";
import type { Deps, Job, Run } from "./types.js";

/** What the human gave: an answer, old tests to allow, a norm to accept. */
export interface ResumeOptions {
  comment?: string;
  allowTest: string[];
  acceptNorm?: string;
  /** Dollars to add to the money limit of the run, as typed; a human at a terminal. */
  moreUsd?: string;
  /** The yes was given in the popup of Claude Code (the operator chat), not at a terminal. */
  popup?: boolean;
  /** The changed rule files that the popup yes covers; only with `popup`. */
  ruleFile?: string[];
}

/** The names that the story file leaves to the end now; read only for a state that leaves something out. */
const atEndOf = (dir: string, state: RunState): string[] => ((state.leaveOut ?? []).length === 0 ? [] : (loadBoard(dir).board?.story?.atEnd ?? []));

/** What the checks found, for the resume itself. */
export interface ResumePlan {
  state: RunState;
  options: ResumeOptions;
  /** The rule files that differ from the start of the run: only a human at a terminal goes on, after a yes. */
  ruleFiles: string[];
  /** The files that changed since the stop: a human changed them, and they will be in the commit of the task. */
  handChanged: string[];
  /** The broken measures to write to the accepted norms; empty unless `--accept-norm` is given. */
  measures: Measure[];
  /** The old test files that a human allowed in an earlier resume of this run (the permission file). */
  allowed: string[];
  /** HEAD when the plan was made: the lock is taken after, and then it must be the same. */
  head: string;
  /** A commit that a kill hid from the state (the run was killed after the commit step); null when none. */
  recovered: string | null;
  /** How the yes of the human came; a plan without it writes `terminal` in the yes line. */
  by?: YesBy;
  /** Who wrote the comment; a plan without it means a human. */
  commentBy?: CommentBy;
}

export type Prepared = { kind: "refused"; reasons: string[] } | { kind: "ready"; plan: ResumePlan };

const no = (...reasons: string[]): Prepared => ({ kind: "refused", reasons });

/** The job of a run that goes on: the task of the state, with the lines of the answers of a human added by `resume.ts`. */
export function jobOfState(dir: string, state: RunState): Job {
  // Only a commit that git knows goes on: any other text stays out of the job, and the resume is refused for it (`storyProblems`).
  const seen = state.reviewBase === undefined ? null : resolveCommit(dir, state.reviewBase);
  return {
    projectDir: dir,
    workflow: state.workflow,
    task: { id: state.id, text: state.task.text, verify: state.task.verify },
    ...(state.after === null ? {} : { after: state.after }),
    ...(state.leaveOut === undefined ? {} : { leaveOut: state.leaveOut }),
    ...(seen === null ? {} : { reviewBase: seen }),
    ...(state.story === undefined ? {} : { story: state.story }),
  };
}

/** Where the run must be: the same branch, and HEAD at the last commit of the run; or one commit after it when a kill hid the commit. */
function whereOf(dir: string, state: RunState, steps: readonly { role?: string; run?: string[] }[]): { reasons: string[]; recovered: string | null } {
  const branch = currentBranch(dir);
  const head = headSha(dir);
  const reasons: string[] = [];
  if (branch !== state.branch) reasons.push(`the run is on the branch ${state.branch ?? "(none)"}, and the current branch is ${branch ?? "(none)"}; check out ${state.branch ?? "its branch"}`);
  if (head === state.lastCommit) return { reasons, recovered: null };
  if (killedAtCommit(dir, state, steps)) return { reasons, recovered: head };
  return { reasons: [...reasons, movedHead(dir, state.lastCommit, head)], recovered: null };
}

/**
 * Only a run that was at work at its commit step may have made the commit that the state does not know: HEAD is one commit after the
 * last one. A run that was not at work (killed before the step began) made none: a commit on top of it is a commit of a human.
 */
function killedAtCommit(dir: string, state: RunState, steps: readonly { role?: string; run?: string[] }[]): boolean {
  const step = steps[state.at];
  const atCommit = state.status === "running" && state.atWork && step !== undefined && isCommitStep(step);
  return atCommit && git(dir, ["rev-parse", "HEAD^"]).stdout.trim() === state.lastCommit;
}

/** HEAD is not where the run left it: a commit on top of it is put back with a soft reset; another place is checked out again. */
function movedHead(dir: string, last: string, head: string): string {
  const where = `HEAD is ${head.slice(0, 7)}, and the run waits at ${last.slice(0, 7)}`;
  if (git(dir, ["merge-base", "--is-ancestor", last, head]).ok) return `${where}; a commit was made after the run stopped: put it back with \`git reset --soft ${last}\` (your changes stay), then resume`;
  return `${where}; check out that commit, or start a new task`;
}

/** `--allow-test` and `--accept-norm` are the decisions of a human: never from inside Claude Code, and only at a terminal. */
function humanProblems(id: string, options: ResumeOptions, who: { human: Record<string, string | undefined>; tty: boolean }): string[] {
  if (options.popup === true) return [popupProblem(`agent-stack resume ${id}`, who.human) ?? []].flat();
  const asks = options.allowTest.length > 0 || options.acceptNorm !== undefined || options.moreUsd !== undefined;
  if (!asks) return [];
  const names = "--allow-test, --accept-norm and --more-usd";
  if (notAHuman(who.human)) return [`${ownTerminal(`agent-stack resume ${id}`, who.human)} (${names} are decisions of a human)`];
  return who.tty ? [] : [`there is no terminal to ask in; ${names} are decisions of a human: run agent-stack resume ${id} in your own terminal`];
}

/** How the yes came: `operator` when the list of the settings covers a `--popup` call, `popup` for another one, else `terminal`. */
const yesBy = (run: Run, options: ResumeOptions): YesBy => {
  if (options.popup !== true) return "terminal";
  return operatorCovers(run.config.operatorAnswers, { resume: options }) ? "operator" : "popup";
};

const NEEDS_COMMENT = `--allow-test of the operator needs --comment "<why each old test must change>"`;

function allowProblems(run: Run, state: RunState, options: ResumeOptions, by: YesBy): string[] {
  if (options.allowTest.length === 0) return [];
  const bare = by === "operator" && (options.comment ?? "").trim() === "" ? [NEEDS_COMMENT] : [];
  return [...bare, ...allowedProblems(run, state, options)];
}

function allowedProblems(run: Run, state: RunState, options: ResumeOptions): string[] {
  if (state.stop?.name !== "old-test") return [`--allow-test needs a run that stopped with old-test; this run ${state.stop === null ? `is ${state.status}` : `stopped with ${state.stop.name}`}`];
  return options.allowTest.flatMap((p) => notAllowable(run.job.projectDir, state.base, run.config.testGlobs, p) ?? []);
}

/** The broken measures now, from the output of the script; or why there are none to accept. The script runs only when nothing else refuses. */
async function normsToAccept(run: Run, state: RunState, options: ResumeOptions): Promise<{ measures: Measure[] } | { why: string[] }> {
  if (options.acceptNorm === undefined) return { measures: [] };
  const { projectDir: dir, task } = run.job;
  const r = await runHealth(dir, { timeoutMin: run.config.checkTimeoutMin, silentMin: run.config.checkSilentMin, owner: ownerMark(task.id) });
  if (r.exit === 0) return { why: [`no norm is broken now (${HEALTH_SCRIPT} ended with exit 0); go on with agent-stack resume ${task.id}, with no --accept-norm`] };
  if (!isBroken(r)) return { why: [`${HEALTH_SCRIPT} could not measure (exit ${r.exit}); nothing is accepted`] };
  const read = parseBroken(r.full ?? r.tail, dir);
  if (read.unread.length > 0) return { why: [`these broken measures could not be read from the output of ${HEALTH_SCRIPT}: ${read.unread.join(", ")}; they are not accepted`] };
  if (read.measures.length === 0) return { why: [`no broken measure could be read from the output of ${HEALTH_SCRIPT}; nothing is accepted`] };
  const file = readAccepted(dir);
  if ("why" in file) return { why: [`${file.why}; repair or remove the file, then accept again`] };
  const { missing } = judge(read.measures, file.entries, state.branch);
  if (missing.length === 0) return { why: [`every broken norm is accepted already on this branch; go on with agent-stack resume ${task.id}, with no --accept-norm`] };
  return { measures: missing };
}

/** The rule files that differ from the start of the run, sorted. */
function differing(was: Record<string, string>, run: Run): string[] {
  const now = run.watched.files;
  // The marks and norms of `.agents/accepted/` count: a role could forge one. What a resume writes itself after the yes is
  // read into `run.watched` after that, so it is no change at the next resume.
  return [...new Set([...Object.keys(was), ...now.keys()])].filter((f) => was[f] !== now.get(f)).sort();
}

/** The files of a stop of the write rules that are still there: no option skips this; a human puts them back first. */
function wrongProblems(dir: string, state: RunState): string[] {
  const w = state.wrongFiles;
  if (w === null) return [];
  let changed: string[];
  try {
    changed = changedSince(dir, w.before);
  } catch (e) {
    return [`the files of the stop of the role "${w.role}" cannot be compared (${e instanceof Error ? e.message : String(e)}); nothing is changed`];
  }
  const left = w.paths.filter((p) => changed.includes(p));
  if (left.length === 0) return [];
  return [`the role "${w.role}" wrote files against the rules of writes, and they are still there: ${left.join(", ")}; put them back with \`git checkout ${w.before} -- ${left.map(shellWord).join(" ")}\` (a new file is removed by the human), then resume`];
}

/**
 * The files that changed since the state was written; the changes of a run that was killed in a role step belong to the role of that step.
 * A tree that git cannot compare is a refusal, never "nothing changed": the checks of the state would then count for changed code.
 */
function changedByHand(dir: string, state: RunState, steps: readonly { role?: string }[]): { files: string[] } | { why: string } {
  // Only a role step leaves changes that are its own; a `run` step or the commit step writes no file of a role (a human's edit is the human's).
  if (state.status === "running" && state.atWork && steps[state.at]?.role !== undefined) return { files: [] };
  try {
    return { files: changedSince(dir, state.treeNow) };
  } catch (e) {
    return { why: `the files that changed since the run stopped cannot be listed (${e instanceof Error ? e.message : String(e)}); git no longer has the tree of the state (git gc may have removed it), so the checks that ran before cannot count; start the task again` };
  }
}

/** Which run, where, and who asks: `human` is the environment that the check of a human reads, `tty` says whether stdin is a terminal. */
export interface ResumeCall {
  dir: string;
  id: string;
  human: Record<string, string | undefined>;
  tty: boolean;
}

/** The state of run `id`, or why a resume cannot use it. */
function stateOfRun(dir: string, id: string): { state: RunState } | { why: string } {
  if (!isRunId(id)) return { why: `the run id ${JSON.stringify(id)} is not of the form r-<yyyymmdd>-<hhmmss>` };
  if (!existsSync(runFolder(dir, id))) return { why: `run ${id} is unknown: there is no folder ${join(WORKFLOW_RUNS_DIR, id)}` };
  const read = readState(join(runFolder(dir, id), STATE_FILE), id);
  if ("why" in read) return read;
  if (read.state.status !== "done") return read;
  // `accept` refuses a run with no commit: it is no advice there.
  const made = read.state.records.some((r) => r.commit !== undefined);
  const story = storyOfRun(dir, id);
  if (story !== undefined) return { why: `run ${id} is done; there is nothing to go on with. It is a run of a story: agent-stack story ${story}` };
  return { why: `run ${id} is done; there is nothing to go on with. ${made ? `Accept it with: agent-stack accept ${id}` : "It made no commit, so there is nothing to accept either; start a new task"}` };
}

/** What the resume found, for the refusals that need the run, the state and where HEAD is. */
interface Found {
  run: Run;
  state: RunState;
  options: ResumeOptions;
  where: { recovered: string | null };
  by: YesBy;
}

/** The refusals of the state against the repository and the options of the human, in the order they are told. */
function refusals(f: Found, permit: ReturnType<typeof readAllowed>, hand: ReturnType<typeof changedByHand>): string[] {
  const { run, state, options, where, by } = f;
  const dir = run.job.projectDir;
  return [
    ...[stepProblem(state, run.workflow.steps), baseProblem(dir, state, where.recovered)].flatMap((p) => p ?? []),
    ...storyProblems(dir, state, atEndOf(dir, state)),
    ...("why" in permit ? [permit.why] : []),
    ...wrongProblems(dir, state),
    ...("why" in hand ? [hand.why] : []),
    ...allowProblems(run, state, options, by),
    ...moneyProblems(run, state, options.moreUsd),
    ...(options.acceptNorm === undefined ? [] : acceptProblems(state, options.acceptNorm)),
  ];
}

/** All checks of a resume. Nothing is written. */
export async function prepareResume(call: ResumeCall, options: ResumeOptions, deps: Deps): Promise<Prepared> {
  const { dir, id } = call;
  const got = stateOfRun(dir, id);
  if ("why" in got) return no(got.why);
  const { state } = got;
  // The checks of a normal start, on the switchboard, the roles, the verify and the gate; only the clean tree does not hold.
  const started = start(jobOfState(dir, state), deps, { resume: true, base: state.base });
  const where = whereOf(dir, state, started.ok ? started.run.workflow.steps : []);
  const early = [...where.reasons, ...humanProblems(id, options, call)];
  if (!started.ok) return no(...early, ...started.reasons);
  const { run } = started;
  const permit = readAllowed(dir, id);
  const by = yesBy(run, options);
  const hand = changedByHand(dir, state, run.workflow.steps);
  const reasons = [...early, ...refusals({ run, state, options, where, by }, permit, hand)];
  if (reasons.length > 0) return no(...reasons);
  const norms = await normsToAccept(run, state, options);
  if ("why" in norms) return no(...norms.why);
  const allowed = "paths" in permit ? permit.paths : [];
  const plan = { state, options, ruleFiles: differing(state.watched, run), handChanged: "files" in hand ? hand.files : [], measures: norms.measures, allowed, head: headSha(dir), recovered: where.recovered, by, commentBy: notAHuman(call.human) ? ("operator" as const) : ("human" as const) };
  return { kind: "ready", plan };
}

/** After the lock is taken: the state, HEAD and the branch are what the plan was made from; else the reasons why not. */
export function planProblems(dir: string, plan: ResumePlan): string[] {
  const read = readState(join(runFolder(dir, plan.state.id), STATE_FILE), plan.state.id);
  if ("why" in read) return [read.why];
  const same = JSON.stringify(read.state) === JSON.stringify(plan.state) && headSha(dir) === plan.head && currentBranch(dir) === plan.state.branch;
  return same ? [] : [`the state of run ${plan.state.id}, HEAD or the branch changed while the resume was getting ready; nothing is changed, run it again`];
}

/** The refusals of `--accept-norm` that need no run of the script. */
function acceptProblems(state: RunState, reason: string): string[] {
  if (reason.trim() === "") return ["--accept-norm needs a reason: --accept-norm \"<why this limit may be broken>\""];
  if (state.stop?.name !== "norms") return [`--accept-norm needs a run that stopped with norms; this run ${state.stop === null ? `is ${state.status}` : `stopped with ${state.stop.name}`}`];
  return [];
}
