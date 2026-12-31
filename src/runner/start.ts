/** The checks before the first step. They only read: a refusal leaves the folder as it was. */
import { dirtyPaths, git, headSha } from "../adapters/git/git.js";
import { loadRunnerConfig } from "../switchboard/run-config.js";
import { loadBoard } from "../switchboard/load.js";
import { checkRules, writesCode, type Findings } from "../switchboard/rules.js";
import { runsTaskVerify, taskWorkflowFaults } from "../switchboard/story-rules.js";
import { unknownWorkflow } from "../switchboard/suggest.js";
import { runsEvidence, TASK_VERIFY } from "../switchboard/words.js";
import { onlyVerifySteps, stepNames } from "../checks/step-commands.js";
import { guardProblem, guardWarning, libProblem } from "../guards/guard-check.js";
import { watch, type Watched } from "../guards/watch.js";
import { acceptedLine, gateCheck, uncommittedFiles, type Mark } from "../guards/acceptance-mark.js";
import { stoppedRun } from "./stopped-runs.js";
import { storyNotes } from "./story-notes.js";
import type { Board, Step, Workflow } from "../switchboard/types.js";
import type { Deps, Job, WorkflowNames, Run } from "./types.js";

type Started = { ok: true; run: Run } | { ok: false; reasons: string[] };

const no = (...reasons: string[]): Started => ({ ok: false, reasons });

/** How a start differs from the first start of a task: a resume goes on with the files that a stop left. */
export interface StartOptions {
  /** The working tree may hold changes: the files of the stopped run, and what a human changed by hand. */
  resume?: boolean;
  /** The base of the run that goes on: the accepted files of a gate are compared at it, not at HEAD, which holds the commits of the run. */
  base?: string;
}

/** The words that tell a human who meets a tree that is not clean: a stopped run of this branch and HEAD is there to go on with. */
function resumeHint(dir: string, branch: string): string {
  const id = stoppedRun(dir, branch, headSha(dir));
  return id === null ? "" : `; the files may be those of the stopped run ${id}: agent-stack resume ${id}`;
}

/** Why the state of git does not let a task start; null when it does. */
function gitProblem(dir: string, branch: string | null, baseBranch: string, resume: boolean): string | null {
  if (branch === null) return "HEAD is detached; check out the branch of the task";
  if (branch === baseBranch) return `the current branch is the base branch "${baseBranch}"; check out a branch for the task`;
  if (resume) return null;
  const dirty = uncommittedFiles(dir);
  return dirty.length > 0 ? `the working tree is not clean; commit or stash: ${dirty.join(", ")}${resumeHint(dir, branch)}` : null;
}

/** The problems of the roles that the steps of the workflow use; each text once. */
function roleProblems(board: Board, workflow: Workflow, deps: Deps): string[] {
  const names = new Set(workflow.steps.flatMap((s) => s.role ?? []));
  const found = [...names].flatMap((name) => {
    const role = board.roles?.get(name);
    return role === undefined ? [] : (deps.checkRole?.(name, role, board.files.roles) ?? []);
  });
  return [...new Set(found)];
}

/** A step that runs only the command of the task can run nothing when the task has no verify. */
function verifyProblems(workflow: Workflow, job: Job): string[] {
  if (job.task.verify.trim() !== "") {
    // A verify that no step runs would be a guarantee that nothing gives.
    const used = workflow.steps.some((s) => stepNames(s.run ?? [], job).includes(TASK_VERIFY));
    return used ? [] : [`the workflow "${job.workflow}" has no step that runs the command of the task (${TASK_VERIFY}); leave out --verify, or add "${TASK_VERIFY}" to a step`];
  }
  return onlyVerifySteps(workflow, job).map((s) => `step "${s.step}" runs only the command of the task (${TASK_VERIFY}), and this task has no verify; give --verify "<command>", or add a command to the step`);
}

/** Why a start in a sub-folder is refused: the paths of git are then not the paths of the project. Null in the root (a linked worktree has its own), or outside git. */
function subFolder(dir: string): string | null {
  const prefix = git(dir, ["rev-parse", "--show-prefix"]);
  if (!prefix.ok || prefix.stdout.trim() === "") return null;
  const top = git(dir, ["rev-parse", "--show-toplevel"]);
  return `${dir} is a sub-folder of the repository; run agent-stack start in the root of the repository${top.ok ? `: ${top.stdout.trim()}` : ""}`;
}

function check(job: Job, deps: Deps, options: StartOptions): Started {
  const dir = job.projectDir;
  const inside = subFolder(dir);
  if (inside !== null) return no(inside);
  // Before the files are read: a change between the two then shows after the first step.
  const watched = watch(dir);
  const { board, mistakes } = loadBoard(dir);
  if (board === null) return no(...mistakes);
  const found = checkRules(board);
  const all = [...mistakes, ...found.mistakes];
  if (all.length > 0) return no(...all);
  const workflow = board.workflows.get(job.workflow);
  if (workflow === undefined) return no(unknownWorkflow(board.files.workflows, [...board.workflows.keys()], job.workflow));
  const gate = gateCheck(dir, job.workflow, board.gates.get(job.workflow), { run: job.after, ...(options.base === undefined ? {} : { until: options.base }) });
  const unfit = [...("problems" in gate ? gate.problems : []), ...roleProblems(board, workflow, deps), ...verifyProblems(workflow, job)];
  if (unfit.length > 0) return no(...unfit);
  return build(job, { board, workflow, found, watched, mark: "mark" in gate ? gate.mark : null }, options);
}

/** What the checks of the start found, for the run that follows. */
interface Checked {
  board: Board;
  workflow: Workflow;
  found: Findings;
  watched: Watched;
  /** The accepted run the start builds on; null for a workflow with no gate. */
  mark: Mark | null;
}

/** The names of the workflows, those that run the command of the task, those that have a role that writes code or tests, and why each cannot run a task of a story. */
function workflowNames(board: Board): WorkflowNames {
  const all = [...board.workflows.keys()];
  const has = (n: string, f: (s: Step) => boolean): boolean => board.workflows.get(n)?.steps.some(f) === true;
  return {
    all,
    verifying: all.filter((n) => runsTaskVerify(board.workflows.get(n)!)),
    writing: all.filter((n) => has(n, (s) => s.role !== undefined && writesCode(board.roles?.get(s.role)))),
    faults: Object.fromEntries(all.map((n) => [n, taskWorkflowFaults(board, n)])),
    ...(board.story !== null && has(board.story.end, runsEvidence) ? { showing: true } : {}),
  };
}

/** The last checks (git, the guard) and the run itself. The task text names the accepted input, when there is one. */
function build(job: Job, c: Checked, options: StartOptions): Started {
  const dir = job.projectDir;
  const config = loadRunnerConfig(dir);
  const problem = gitProblem(dir, c.watched.branch, config.baseBranch, options.resume === true);
  if (problem !== null) return no(problem);
  const lib = libProblem(dir);
  if (lib !== null) return no(lib);
  const off = guardProblem(dir);
  const warnings = [...(off === null ? [] : [guardWarning(off)]), ...(job.notes ?? []), ...c.found.warnings.filter((w) => w.workflow === job.workflow).map((w) => w.text)];
  const files = { workflow: c.workflow, workflows: workflowNames(c.board), roles: c.board.roles ?? new Map(), commands: c.board.commands, config, boardFiles: c.board.files };
  const given = c.mark === null ? job : { ...job, task: { ...job.task, text: `${job.task.text}\n\n${acceptedLine(c.mark)}` } };
  const run: Run = { job: given, ...files, base: c.watched.lastCommit, watched: c.watched, attempt: 1, attemptCap: c.workflow.attempts ?? 1, allowedTests: [], wrong: null, atWork: false, checksFrom: 0, lastReport: "", guaranteed: off === null, switchboard: null, feedback: null, commitText: null, records: [], warnings };
  return { ok: true, run: { ...run, warnings: [...warnings, ...storyNotes(run)] } };
}

export function start(job: Job, deps: Deps, options: StartOptions = {}): Started {
  try {
    return check(job, deps, options);
  } catch (e) {
    return no(e instanceof Error ? e.message : String(e));
  }
}
