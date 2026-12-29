/**
 * What a story does next (story1 AC-16 to AC-30). `next` has no side effect: from the plan, the tasks done by hand, the runs of
 * the story with what is known of each, and how the last run of this call ended, it says what comes next. `applyFrom` is the
 * same for `--from`. The command reads the facts and does what these say.
 */
import { numberOf } from "../checks/plan-parse.js";
import type { StepRecord } from "./types.js";

export type RunKind = "task" | "end" | "fix";

/** One run of the story, as the story state keeps it. */
export interface StoryRun {
  id: string;
  kind: RunKind;
  /** The number of the task; only for a run of kind `task`. */
  task?: string;
}

/** What git and the state of one run say of it. */
export type RunView =
  /** No state: the start was refused, or the run was killed before its state was written. */
  | { kind: "none" }
  /** The state says done, each commit is in the history of HEAD, and the facts are those that the story gave. */
  | { kind: "done"; commits: string[]; /** An end run only: HEAD is not the commit that it saw. */ moved?: boolean; /** The run had no guarantees. */ unguarded?: true }
  /** The state says done, and a commit of it is not in the history of HEAD. */
  | { kind: "gone"; commit: string }
  /** The state says done, but it leaves out other commands, or has another review base, than the story gave. */
  | { kind: "differs"; what: string }
  /** Stopped, aborted, or killed: nobody went on with it. */
  | { kind: "open"; /** The state says `running` and no live process holds the lock for it. */ killed?: true; /** The stop of its state is `cost-limit`. */ money?: true }
  /** At work in another process. */
  | { kind: "alive"; pid: number }
  /** The state file is there and cannot be used (or the state of a run that ended done was not written). Never "no state". */
  | { kind: "broken"; why: string };

/** How the run that ended in this call ended. `red`: a stop that its last red step caused. */
export interface Just {
  kind: RunKind;
  result: "done" | "stop" | "red" | "aborted" | "refused";
}

export interface Facts {
  /** The numbers of the tasks of the plan, in order. */
  tasks: string[];
  /** The tasks that a human did by hand. */
  byHand: string[];
  runs: StoryRun[];
  /** The view of each run of `runs`, by id; a run with no entry is `none`. */
  views: Record<string, RunView>;
  /** How many fix runs this call may still start. */
  fixesLeft: number;
  /** The run that ended in this call; null before the first run of the call. */
  just: Just | null;
}

export type Why = "unsaved" | "moved" | "broken" | "stopped" | "ended" | "open" | "alive" | "gone" | "differs" | "red-no-fix" | "end-stopped";

export type Next =
  | { kind: "task"; n: string }
  | { kind: "end" }
  | { kind: "fix" }
  | { kind: "stop"; code: 1 | 3; why: Why; run?: StoryRun; detail?: string }
  /** `again`: the story was done before this call; no end run ran in it. */
  | { kind: "done"; again: boolean };

const viewOf = (f: Pick<Facts, "views">, run: StoryRun): RunView => f.views[run.id] ?? { kind: "none" };

/** The stop for a run that is not done and not usable as it is; null for a view that has no such reason. */
function blocked(run: StoryRun, view: RunView): Next | null {
  switch (view.kind) {
    case "alive":
      return { kind: "stop", code: 1, why: "alive", run, detail: String(view.pid) };
    case "open":
      return { kind: "stop", code: 3, why: "open", run };
    case "gone":
      return { kind: "stop", code: 1, why: "gone", run, detail: view.commit };
    case "differs":
      return { kind: "stop", code: 1, why: "differs", run, detail: view.what };
    case "broken":
      return { kind: "stop", code: 1, why: "broken", run, detail: view.why };
    default:
      return null;
  }
}

/** A run that ended done in this call but has no state that says so (no file, or a state that is still open): nothing starts again in one call, and no paid run is repeated. */
function unsaved(f: Facts, run: StoryRun | undefined): Next | null {
  if (run === undefined) return null;
  const kind = viewOf(f, run).kind;
  return kind === "none" || kind === "open" ? { kind: "stop", code: 1, why: "unsaved", run, detail: kind === "none" ? "no state of the run" : "its state is not done" } : null;
}

/** The end of a call that a run of this call decided: a stop, a fix run, or null when the facts of the runs go on. */
function afterJust(f: Facts): Next | null {
  const { just } = f;
  if (just === null) return null;
  const run = f.runs.at(-1);
  const at = run === undefined ? {} : { run };
  if (just.result === "done") return unsaved(f, run);
  if (just.result === "aborted" || just.result === "refused") return { kind: "stop", code: 1, why: "ended", ...at };
  if (just.kind !== "end") return { kind: "stop", code: 3, why: "stopped", ...at };
  if (just.result === "stop") return { kind: "stop", code: 3, why: "end-stopped", ...at };
  return f.fixesLeft > 0 ? { kind: "fix" } : { kind: "stop", code: 3, why: "red-no-fix", ...at };
}

/** The first task that is neither done by hand nor done: start it, or stop for the reason its newest run gives. Null when all are done. */
function nextTask(f: Facts): Next | null {
  for (const n of f.tasks) {
    if (f.byHand.includes(n)) continue;
    const run = f.runs.filter((r) => r.kind === "task" && r.task === n).at(-1);
    if (run === undefined) return { kind: "task", n };
    const view = viewOf(f, run);
    if (view.kind === "none") return { kind: "task", n };
    const stop = blocked(run, view);
    if (stop !== null) return stop;
  }
  return null;
}

/** After the last run, a fix run: it waits for a human while it is stopped; else (done, lost, no state) a new end run follows. */
function afterFix(last: StoryRun, view: RunView): Next {
  return (view.kind === "open" ? blocked(last, view) : null) ?? { kind: "end" };
}

/** The last run is an end run: done and HEAD as it saw ends the story; HEAD moved starts a new end run, but not in the call whose end run it was. */
function afterEnd(f: Facts, last: StoryRun, view: RunView): Next {
  if (view.kind !== "done") return { kind: "end" };
  if (view.moved !== true) return { kind: "done", again: f.just?.kind !== "end" };
  // HEAD moved while the end run of this call was at work: a second paid end run in one call would meet the same change.
  return f.just?.kind === "end" ? { kind: "stop", code: 3, why: "moved", run: last } : { kind: "end" };
}

/** All tasks are done: the last run says whether the end run, a fix run or the end of the story comes. */
function nextEnd(f: Facts): Next {
  const last = f.runs.at(-1);
  if (last === undefined || last.kind === "task") return { kind: "end" };
  const view = viewOf(f, last);
  if (view.kind === "alive" || view.kind === "broken") return blocked(last, view) ?? { kind: "end" };
  if (last.kind === "fix") return afterFix(last, view);
  return afterEnd(f, last, view);
}

export function next(f: Facts): Next {
  return afterJust(f) ?? nextTask(f) ?? nextEnd(f);
}

export type From = { ok: true; byHand: string[]; runs: StoryRun[] } | { ok: false; why: string };

/** Is the newest run of the task done? */
const taskDone = (f: Pick<Facts, "runs" | "views">, n: string): boolean => {
  const run = f.runs.filter((r) => r.kind === "task" && r.task === n).at(-1);
  return run !== undefined && viewOf(f, run).kind === "done";
};

/**
 * `--from <n>` and `--from end`: a human did the tasks before `n` by hand. A task whose run is done stays done. Each other task
 * before `n` counts as done by hand. Each run that is not done is forgotten: the program goes on with the first task that is not
 * done, or with a new end run.
 */
export function applyFrom(f: Pick<Facts, "tasks" | "byHand" | "runs" | "views">, from: string): From {
  const working = f.runs.find((r) => viewOf(f, r).kind === "alive");
  const view = working === undefined ? null : viewOf(f, working);
  if (working !== undefined && view?.kind === "alive") return { ok: false, why: `run ${working.id} is at work in another process (pid ${view.pid}); wait for it, then call the command again` };
  const at = from === "end" ? f.tasks.length : f.tasks.indexOf(numberOf(from));
  if (at === -1) return { ok: false, why: `--from ${from}: the plan has no task ${from}; the tasks are: ${f.tasks.join(", ")}` };
  const hand = f.tasks.slice(0, at).filter((n) => f.byHand.includes(n) || !taskDone(f, n));
  return {
    ok: true,
    byHand: hand,
    runs: f.runs.filter((r) => viewOf(f, r).kind === "done"),
  };
}

/** What a red step of the end run ran: the verify of the fix run is the command of gates.json that was red; none for a review or a built-in check, or for a command with `{files}` or `{file}`. */
export function fixVerify(steps: Pick<StepRecord, "outcome" | "commands">[], commands: Map<string, string[]>): string {
  const last = steps.at(-1);
  if (last?.outcome !== "red") return "";
  const bad = (last.commands ?? []).find((c) => c.exit !== null && c.exit !== 0);
  const templates = bad === undefined ? undefined : commands.get(bad.name);
  if (bad === undefined || templates === undefined) return "";
  return templates.some((t) => /\{files?\}/.test(t)) ? "" : bad.cmd;
}
