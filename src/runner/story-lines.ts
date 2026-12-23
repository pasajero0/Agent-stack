/**
 * What the story command prints besides the lines of each run: why the story stops and which command goes on (story1 AC-16, AC-19
 * to AC-21, AC-25, AC-27), and how it ends (AC-28 to AC-30). Short plain sentences; each says which command to type.
 */
import type { Next, StoryRun, Why } from "./story-next.js";

/** What the lines need to name: the plan run, the numbers of the tasks, and what the end run found. */
export interface Say {
  plan: string;
  tasks: string[];
  /** The end run that is red or stopped: its id, its reason, and whether a role (a review) ended it red. */
  end?: { id: string; reason: string; review: boolean; /** The commands that no step ran because the run stopped before them. */ notRun: string[] };
  /** The end run that a human may answer with `resume`, when a fix run stopped and HEAD and the tree are as that end run left them. */
  answerEnd?: string;
  /** The commit that a task run made, when its answer says done but its state does not (it is probably in the history of HEAD). */
  unsavedCommit?: string | undefined;
  /** The last run of the call stopped with `cost-limit` (limit1 AC-15): the lines name `resume --more-usd`. */
  moreMoney?: boolean;
}

type Stop = Extract<Next, { kind: "stop" }>;

const story = (plan: string, more = ""): string => `agent-stack story ${plan}${more}`;

/** The task number that follows `n`, or `end` after the last task. */
const after = (tasks: string[], n: string): string => tasks[tasks.indexOf(n) + 1] ?? "end";

function what(run: StoryRun): string {
  if (run.kind === "task") return `task ${run.task ?? "?"}`;
  return run.kind === "end" ? "the end run" : "the fix run";
}

/** The way of AC-21 for a run that is not usable: run the task again, or tell the program that a human did it. */
function fromLines(run: StoryRun, s: Say): string[] {
  if (run.kind !== "task") return [`next: ${story(s.plan, " --from end")}   (a new end run starts; the fix run is forgotten)`];
  const n = run.task ?? "?";
  return [
    `next: ${story(s.plan, ` --from ${n}`)}   (after you put aside or commit the files that the run left: task ${n} runs again from nothing; the tasks before it count as done by hand)`,
    `next: ${story(s.plan, ` --from ${after(s.tasks, n)}`)}   (use this when you did task ${n} by hand and committed it)`,
  ];
}

/** The lines of the end run that did not end done, for a red end run with no fix left (AC-25). */
function foundLines(s: Say, end: NonNullable<Say["end"]>): string[] {
  const found = end.reason.split("\n").map((l) => `found: ${l}`);
  const mend = `next: mend it yourself, commit, then ${story(s.plan)}`;
  const answer = `next: if you do not agree with the review: agent-stack resume ${end.id} --comment "<your answer>", then ${story(s.plan)}`;
  const later = end.notRun.length === 0 ? [] : [`not run: ${end.notRun.join(", ")}; ${end.review ? "the review" : "the red step"} stopped the end run before ${end.notRun.length === 1 ? "it" : "them"}`];
  return [`story stop: the end run ${end.id} is red and no fix run is left`, ...found, ...later, mend, ...(end.review ? [answer] : [])];
}

/** What one stop prints: the stop, how the run is named, and what the lines need to name. */
interface Ask {
  stop: Stop;
  say: Say;
  /** `task 2 (run r-...)`, or `the last run` when the stop names none. */
  name: string;
}

/** The way of AC-21 for the run of a stop, when it names one. */
const ways = (a: Ask): string[] => (a.stop.run === undefined ? [] : fromLines(a.stop.run, a.say));

const detail = (a: Ask, fallback: string): string => a.stop.detail ?? fallback;

/** The run ended done, so it probably made its commit: the way "done by hand" comes first, and the commit is named when it is known. */
function unsavedWays(a: Ask): string[] {
  const run = a.stop.run;
  if (run === undefined) return [];
  const made = a.say.unsavedCommit === undefined ? [] : [`the run made the commit ${a.say.unsavedCommit.slice(0, 7)}; check that it is in the history of HEAD`];
  const [first = "", ...rest] = fromLines(run, a.say).reverse();
  return [first, ...made, ...rest];
}

/** After a stop `cost-limit`: the human adds money to the run; for an end run, then calls the story again. */
const more = (a: Ask, then: string): string[] =>
  a.say.moreMoney === true && a.stop.run !== undefined ? [`next: agent-stack resume ${a.stop.run.id} --more-usd <n>${then}`] : [];

/** The lines for each reason to stop. */
const LINES: Record<Why, (a: Ask) => string[]> = {
  stopped: (a) => [`story stop: ${a.name} stopped; answer it as the lines above say`, `next: ${story(a.say.plan)}   (after the answer)`, ...disagree(a), ...more(a, "")],
  ended: (a) => [`story stop: ${a.name} did not end; no later run was started`, `next: ${story(a.say.plan)}   (after you fixed what the lines above name)`],
  "end-stopped": (a) => [`story stop: ${a.name} stopped, and it is not red, so no fix run follows`, `next: ${story(a.say.plan)}   (after the answer)`, ...more(a, `, then ${story(a.say.plan)}`)],
  "red-no-fix": (a) => (a.say.end === undefined ? [`story stop: ${a.name} is red and no fix run is left`] : foundLines(a.say, a.say.end)),
  alive: (a) => [`story stop: ${a.name} is at work in another process (pid ${detail(a, "?")}); wait for it, then call the command again`],
  open: (a) => [`story stop: ${a.name} stopped, and nobody went on with it`, ...(a.stop.run === undefined ? [] : [`next: agent-stack resume ${a.stop.run.id}`]), ...ways(a), ...disagree(a)],
  broken: (a) => [`story stop: the state of ${a.name} cannot be used: ${detail(a, "?")}`, "the story does not start it again, because it may have made commits", ...ways(a)],
  unsaved: (a) => [`story stop: ${a.name} ended done, but its state does not say so (${detail(a, "?")}); nothing is started again in one call`, ...unsavedWays(a)],
  moved: (a) => [`story stop: HEAD moved while ${a.name} was at work, so it did not see the work as it is now; no second end run was started`, `next: ${story(a.say.plan)}   (a new end run starts)`],
  gone: (a) => [`story stop: the commit ${detail(a, "?")} of ${a.name} is not in the history of HEAD`, ...ways(a)],
  differs: (a) => [`story stop: ${a.name} is not counted: ${detail(a, "it differs from what the story gives")}`, ...ways(a)],
};

/** A fix run that stopped: when the fixer thinks the review is wrong, the human answers the end run, then the story starts a new one. */
function disagree(a: Ask): string[] {
  const id = a.say.answerEnd;
  if (a.stop.run?.kind !== "fix" || id === undefined) return [];
  return [`next: if you do not agree with the review: agent-stack resume ${id} --comment "<your answer>", then ${story(a.say.plan, " --from end")}`];
}

/** The lines for a stop of the story. */
export function stopLines(stop: Stop, say: Say): string[] {
  const name = stop.run === undefined ? "the last run" : `${what(stop.run)} (run ${stop.run.id})`;
  return LINES[stop.why]({ stop, say, name });
}

/** What the end of a story says: the counts, the commits, the work and the cost, and the commands that nothing ran (AC-28, AC-29). */
export interface Done {
  again: boolean;
  tasks: number;
  runs: number;
  fixRuns: number;
  commits: string[];
  minutes: number;
  cost: string;
  /** The commands of `atEnd` that no step of the end workflow runs. */
  notRun: string[];
  /** The runs that had no guarantees (the guard of the switchboard was off). */
  unguarded: string[];
}

export function doneLines(d: Done): string[] {
  const fixes = d.fixRuns === 1 ? "1 fix run" : `${d.fixRuns} fix runs`;
  return [
    ...(d.again ? ["the story is already done; no run was started"] : []),
    "story done",
    `tasks: ${d.tasks}`,
    `runs: ${d.runs} (${fixes})`,
    `commits: ${d.commits.length === 0 ? "none" : d.commits.map((c) => c.slice(0, 7)).join(", ")}`,
    `minutes: ${d.minutes}`,
    `cost: ${d.cost}`,
    ...(d.unguarded.length === 0 ? [] : [`no guarantees: ${d.unguarded.join(", ")}; the guard of the switchboard was off in these runs`]),
    ...(d.notRun.length === 0 ? [] : [`not run: ${d.notRun.join(", ")}; no step of the end workflow runs it. Push the branch yourself; CI decides.`]),
  ];
}
