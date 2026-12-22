/**
 * One run at a time in a repository: a run of the runner takes the lock of the old driver (`.claude/tmp/runs/lock`)
 * and writes `.claude/tmp/workflow-runs/<id>/run.json`, which the hook spec-gate reads to open code to the writer.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { currentBranch } from "../adapters/git/git.js";
import { isRunId } from "../shared/run-id.js";
import { pidAlive } from "../utils/pid-alive.js";
import { acquireLock, readLock, releaseLock, takeOverLock } from "./lock-file.js";
import { runWorkflow } from "./cycle.js";
import { cleanDead, startAwake } from "../guards/machine.js";
import { resumeWorkflow } from "./resume.js";
import { planProblems, type ResumePlan } from "./resume-checks.js";
import { WORKFLOW_RUNS_DIR, runFolder } from "../journal/run-folder.js";
import type { Answer, Deps, Job } from "./types.js";

const runFileOf = (dir: string, id: string): string => join(runFolder(dir, id), "run.json");

const refuse = (...reasons: string[]): Answer => ({ kind: "refused", reasons });

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Atomic: a temp file, then a rename; the hook never reads half a file. */
function writeRunFile(dir: string, id: string, branch: string | null, status: "running" | "ended"): void {
  const file = runFileOf(dir, id);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ id, branch, status }, null, 2) + "\n");
  renameSync(tmp, file);
}

/** The folder of the run, made exclusively: false when it exists, so the folder of another run is never touched. */
function makeRunFolder(dir: string, id: string): boolean {
  mkdirSync(join(dir, WORKFLOW_RUNS_DIR), { recursive: true });
  const folder = runFolder(dir, id);
  try {
    mkdirSync(folder);
    return true;
  } catch (e) {
    // It failed because the folder is there (EEXIST), or for another reason that must not be hidden.
    if (existsSync(folder)) return false;
    throw e;
  }
}

/** A refused start leaves no run file: the folder this start made goes, and `workflow-runs` with it when it is empty. */
function forgetRunFolder(dir: string, id: string): void {
  rmSync(runFolder(dir, id), { recursive: true, force: true });
  try {
    rmdirSync(join(dir, WORKFLOW_RUNS_DIR));
  } catch {
    // not empty, or already gone
  }
}

/** The dead run is over: its run file says so. A file that cannot be read or written is left as it is. */
function endDeadRun(dir: string, id: string): void {
  try {
    const old: unknown = JSON.parse(readFileSync(runFileOf(dir, id), "utf8"));
    const branch = typeof old === "object" && old !== null && "branch" in old && typeof old.branch === "string" ? old.branch : null;
    writeRunFile(dir, id, branch, "ended");
  } catch {
    // the run file of a dead run is not worth a failed start
  }
}

/** Why this run no longer holds the lock; null while the lock has its id and its pid. */
function lostReason(dir: string, id: string): string | null {
  const lock = readLock(dir);
  if (lock === null) return "the lock of the run is gone or cannot be read, so another run may have started";
  if (lock.id !== id || lock.pid !== process.pid) return `the lock now belongs to run ${lock.id} (pid ${lock.pid})`;
  return null;
}

type Taken = { ok: true; notes: string[] } | { ok: false; answer: Answer };

/** The second line of a refusal whose lock no live run of the runner can be shown to hold. */
const DELETE_IT = "if no run of agent-stack works in this repository, delete the file and start again";

/** The refusal of a live run of the runner. The lock file goes only when the pid is not agent-stack: the run is live else. */
const working = (id: string, pid: number): Answer =>
  refuse(
    `run ${id} of the runner is working (pid ${pid}); one run at a time`,
    "if that pid is not agent-stack (the system reused the number), delete the file .claude/tmp/runs/lock and start again",
  );

/** Takes the lock, or says why not; touches nothing when it refuses. */
function take(dir: string, id: string, deps: Deps): Taken {
  if (acquireLock(dir, id, process.pid)) return { ok: true, notes: [] };
  const lock = readLock(dir);
  if (lock === null) return { ok: false, answer: refuse("an unreadable lock is in .claude/tmp/runs/lock; nothing is changed", DELETE_IT) };
  const alive = pidAlive(lock.pid);
  const ofLine = existsSync(runFileOf(dir, lock.id));
  // A run of the runner that took the lock a moment ago has no run file yet; the driver has its folder from the start.
  const ofDriver = existsSync(join(dir, ".claude", "tmp", "runs", lock.id, "run.json"));
  if (alive && (ofLine || !ofDriver)) return { ok: false, answer: working(lock.id, lock.pid) };
  if (!ofLine) {
    const who = `the lock of run ${lock.id} (pid ${lock.pid})`;
    return { ok: false, answer: refuse(`${who} is in .claude/tmp/runs/lock and it is not a run of the runner; nothing is changed`, DELETE_IT) };
  }
  try {
    takeOverLock(dir, id, process.pid, lock);
  } catch (e) {
    return { ok: false, answer: refuse(message(e)) };
  }
  endDeadRun(dir, lock.id);
  // What the dead run left alive carries its mark `<run id>:<pid>`: it is cleaned now, as the old driver does at a resume.
  const left = cleanDead(deps, `${lock.id}:${lock.pid}`);
  return { ok: true, notes: [`the lock of run ${lock.id} (pid ${lock.pid}) was left by a dead run of the runner; it was taken over`, ...left] };
}

/** What this start has done so far, for the end. */
interface Progress {
  /** The folder of the run was made by this start. */
  made: boolean;
  /** The first run file was written. */
  wrote: boolean;
  answer: Answer | null;
}

/** The last run file, or the removal of the folder of a start that did not begin. Never throws: the answer must not get lost. */
function finish(dir: string, id: string, p: Progress): string | null {
  if (!p.made) return null;
  try {
    if (!p.wrote || p.answer?.kind === "refused") forgetRunFolder(dir, id);
    else writeRunFile(dir, id, currentBranch(dir), "ended");
    return null;
  } catch (e) {
    return `the run file ${join(WORKFLOW_RUNS_DIR, id, "run.json")} could not be set to ended (${message(e)})`;
  }
}

/** The end of every run: the run file, a warning if it failed, and the lock when it is still ours (a foreign lock stays). */
function close(dir: string, id: string, p: Progress): void {
  const lost = finish(dir, id, p);
  const { answer } = p;
  if (lost !== null && answer !== null && answer.kind !== "refused" && !answer.warnings.includes(lost)) answer.warnings.push(lost);
  if (lostReason(dir, id) === null) releaseLock(dir);
}

/** What the lock gives the cycle: the notes of a taken-over lock, and the check that the run still holds it. */
interface Held {
  taken: string[];
  held: () => string | null;
}

/**
 * `runWorkflow` while the machine is kept awake; the tool is stopped when the run ends in any way. A note of the tool (it
 * is missing) is a warning of the run: the start has the ones that came at once, the answer the ones that came later.
 */
async function awakeWorkflow(job: Job, deps: Deps, lock: Held, go: (job: Job, deps: Deps) => Promise<Answer> = runWorkflow): Promise<Answer> {
  const notes: string[] = [];
  const stopAwake = startAwake(deps, (line) => {
    if (!notes.includes(line)) notes.push(line);
  });
  try {
    const answer = await go({ ...job, held: lock.held, notes: [...(job.notes ?? []), ...lock.taken, ...notes] }, deps);
    // A refusal of the start has no run of its own to put the note in: the reasons carry it.
    if (answer.kind === "refused") answer.reasons.push(...lock.taken);
    else answer.warnings.push(...notes.filter((n) => !answer.warnings.includes(n)));
    return answer;
  } finally {
    stopAwake();
  }
}

/** The run file as it is now: a refused resume puts it back byte for byte. Null when there is none. */
function runFileBytes(dir: string, id: string): string | null {
  try {
    return readFileSync(runFileOf(dir, id), "utf8");
  } catch {
    return null;
  }
}

/** The end of a resume: the run file says ended (a refusal puts the old one back), and the lock goes when it is still ours. */
function closeResume(dir: string, id: string, answer: Answer | null, before: string | null): void {
  let lost: string | null = null;
  try {
    if (answer?.kind === "refused" && before !== null) writeFileSync(runFileOf(dir, id), before);
    else writeRunFile(dir, id, currentBranch(dir), "ended");
  } catch (e) {
    lost = `the run file ${join(WORKFLOW_RUNS_DIR, id, "run.json")} could not be set to ended (${message(e)})`;
  }
  if (lost !== null && answer !== null && answer.kind !== "refused" && !answer.warnings.includes(lost)) answer.warnings.push(lost);
  if (lostReason(dir, id) === null) releaseLock(dir);
}

/**
 * `resumeWorkflow` with the lock. The run keeps its id, its folder and its journal: the folder is not made again, and a
 * refusal leaves it as it was. The checks have passed before (`prepareResume` only reads).
 */
export async function resumeLocked(job: Job, deps: Deps, plan: ResumePlan): Promise<Answer> {
  const dir = job.projectDir;
  const id = job.task.id;
  if (!isRunId(id)) return refuse(`the run id ${JSON.stringify(id)} is not of the form r-<yyyymmdd>-<hhmmss>`);
  // Before the lock is taken: the takeover of a dead lock writes the run file, and a refusal must put back what was there.
  const before = runFileBytes(dir, id);
  const taken = take(dir, id, deps);
  if (!taken.ok) return taken.answer;
  let answer: Answer | null = null;
  try {
    const changed = planProblems(dir, plan);
    if (changed.length > 0) return (answer = refuse(...changed));
    const closed = markRunning(dir, id);
    if (closed !== null) return (answer = closed);
    answer = await awakeWorkflow(job, deps, { taken: taken.notes, held: () => lostReason(dir, id) }, (j, d) => resumeWorkflow(j, d, plan));
    return answer;
  } finally {
    closeResume(dir, id, answer, before);
  }
}

/** The refusal of a start (and of a story) that cannot write the folder of the runs. */
export const SANDBOX = "the runner cannot write .claude/tmp/workflow-runs: it does not run inside the sandbox of Claude Code; start it in your own terminal";

/** Does the error say that the folder is closed (EPERM, EACCES, EROFS: the sandbox closes it to Bash)? */
export function isClosedFolder(e: unknown): boolean {
  const errno = (e as NodeJS.ErrnoException | null)?.code;
  return errno === "EPERM" || errno === "EACCES" || errno === "EROFS";
}

/** The refusal for an error that says the folder is closed; null for any other error. */
const closedFolder = (e: unknown): Answer | null => (isClosedFolder(e) ? refuse(SANDBOX) : null);

/** The run file says `running` for a resume; a refusal when the folder is closed. */
function markRunning(dir: string, id: string): Answer | null {
  try {
    writeRunFile(dir, id, currentBranch(dir), "running");
    return null;
  } catch (e) {
    const closed = closedFolder(e);
    if (closed === null) throw e;
    return closed;
  }
}

/** The folder of a new run and its first run file: a refusal when it exists or when the folder is closed; null when both are made. */
function openRun(dir: string, id: string, p: Progress, notes: string[]): Answer | null {
  try {
    p.made = makeRunFolder(dir, id);
    if (!p.made) return refuse(`the folder of run ${id} exists; wait a second and start again`, ...notes);
    writeRunFile(dir, id, currentBranch(dir), "running");
    p.wrote = true;
    return null;
  } catch (e) {
    const closed = closedFolder(e);
    if (closed === null) throw e;
    return closed;
  }
}

/** `runWorkflow` with the lock: the id of the task is the id of the run. */
export async function runWorkflowLocked(job: Job, deps: Deps): Promise<Answer> {
  const dir = job.projectDir;
  const id = job.task.id;
  if (!isRunId(id)) return refuse(`the run id ${JSON.stringify(id)} is not of the form r-<yyyymmdd>-<hhmmss>`);
  const taken = take(dir, id, deps);
  if (!taken.ok) return taken.answer;
  const p: Progress = { made: false, wrote: false, answer: null };
  try {
    const opened = openRun(dir, id, p, taken.notes);
    if (opened !== null) return (p.answer = opened);
    return (p.answer = await awakeWorkflow(job, deps, { taken: taken.notes, held: () => lostReason(dir, id) }));
  } finally {
    close(dir, id, p);
  }
}
