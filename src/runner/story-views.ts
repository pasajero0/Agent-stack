/**
 * What the state of each run of a story and git say of it (story1 AC-17, AC-19, AC-20): done, lost a commit, left out other
 * commands, stopped, at work in another process, or no state. The story never copies this into its own state.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { headSha } from "../adapters/git/git.js";
import { pidAlive } from "../utils/pid-alive.js";
import { readLock } from "./lock-file.js";
import { commitInHistory, uncommittedFiles } from "../guards/acceptance-mark.js";
import { runFolder } from "../journal/run-folder.js";
import { readState, STATE_FILE, type RunState } from "./state.js";
import type { RunView, StoryRun } from "./story-next.js";

/** What the story gave a run: the commands it leaves out, and the review base (none for a task or a fix run). */
export interface Given {
  leaveOut: string[];
  reviewBase: string | undefined;
}

/** The first commit of the run that is not in the history of HEAD; null when each one is. A commit that is no commit counts as lost. */
function lostCommit(dir: string, commits: string[]): string | null {
  return commits.find((c) => commitInHistory(dir, c) !== "ok")?.slice(0, 40) ?? null;
}

/**
 * How the state of a done run differs from what the story gives; null when it does not. A state can be changed by a role, so each
 * fact is compared. A run that left out less than the story gives now is fine (a human may add a name to `atEnd` in the middle of a
 * story); a name that `atEnd` has not is a difference. The review base is compared exactly.
 */
function difference(state: RunState, given: Given): string | null {
  const extra = (state.leaveOut ?? []).filter((n) => !given.leaveOut.includes(n));
  if (extra.length > 0) return `it left out ${extra.join(", ")}, which the story does not leave to the end`;
  if (state.reviewBase !== given.reviewBase) return `its review base is ${state.reviewBase?.slice(0, 7) ?? "the start of the run"}, and the story gives ${given.reviewBase?.slice(0, 7) ?? "the start of the run"}`;
  return null;
}

/** A state that says `done`: its commits, then the facts. An end run says whether HEAD moved since it. */
function ofDone(dir: string, run: StoryRun, state: RunState, given: Given): RunView {
  const commits = state.records.flatMap((r) => r.commit ?? []);
  const lost = lostCommit(dir, commits);
  if (lost !== null) return { kind: "gone", commit: lost };
  const what = difference(state, given);
  if (what !== null) return { kind: "differs", what };
  const guard = state.guaranteed ? {} : { unguarded: true as const };
  return run.kind === "end" ? { kind: "done", commits, moved: state.lastCommit !== headSha(dir), ...guard } : { kind: "done", commits, ...guard };
}

/** A run that is not done: at work in another process (the lock of the runs has its id and a live pid), or open. */
function ofOpen(dir: string, id: string, state: RunState): RunView {
  if (state.status !== "running") return state.stop?.name === "cost-limit" ? { kind: "open", money: true } : { kind: "open" };
  const lock = readLock(dir);
  return lock !== null && lock.id === id && pidAlive(lock.pid) ? { kind: "alive", pid: lock.pid } : { kind: "open", killed: true };
}

function viewOf(dir: string, run: StoryRun, given: Given): RunView {
  const file = join(runFolder(dir, run.id), STATE_FILE);
  // Only a file that is not there is "no state". A file that is there and cannot be used says so: the story must not start the run again.
  if (!existsSync(file)) return { kind: "none" };
  const read = readState(file, run.id);
  if ("why" in read) return { kind: "broken", why: read.why };
  return read.state.status === "done" ? ofDone(dir, run, read.state, given) : ofOpen(dir, run.id, read.state);
}

/** The view of each run, by id; `given` says what the story gave a run of that kind. */
export function viewsOf(dir: string, runs: StoryRun[], given: (run: StoryRun) => Given): Record<string, RunView> {
  return Object.fromEntries(runs.map((r) => [r.id, viewOf(dir, r, given(r))]));
}

/** The commits that each task made, by number, and the commits of the fix runs, from the runs that are done. */
export function commitsOf(runs: StoryRun[], views: Record<string, RunView>): { byTask: Record<string, string[]>; fix: string[] } {
  const made = (r: StoryRun): string[] => {
    const v = views[r.id];
    return v?.kind === "done" ? v.commits : [];
  };
  const byTask = Object.fromEntries(runs.flatMap((r) => (r.kind === "task" && r.task !== undefined ? [[r.task, made(r)] as const] : [])));
  return { byTask, fix: runs.filter((r) => r.kind === "fix").flatMap(made) };
}

/**
 * The last end run of the story, when a human may answer it with `resume --comment`: it is stopped, HEAD is where it stopped, and the
 * tree has no change (a fix run that wrote files has left its work in the tree, and a resume would be refused then). Else none.
 */
export function answerableEnd(dir: string, runs: StoryRun[]): string | undefined {
  const end = [...runs].reverse().find((r) => r.kind === "end");
  if (end === undefined) return undefined;
  const file = join(runFolder(dir, end.id), STATE_FILE);
  if (!existsSync(file)) return undefined;
  const read = readState(file, end.id);
  if ("why" in read || read.state.status !== "stopped") return undefined;
  return read.state.lastCommit === headSha(dir) && uncommittedFiles(dir).length === 0 ? end.id : undefined;
}
