/**
 * `agent-stack story <plan-run-id> [--from <n>|end]`: runs the tasks of an accepted plan one after the other, then one run that
 * judges the whole story, and a fix run when that is red. Thin: the checks, the decision and the texts are in `src/runner/story-*`;
 * each run is a usual run (`one-run.ts`). It does not push, open a pull request, accept a run or answer a stop.
 * Exit codes: 0 done, 3 stop (a human answers, then calls the command again), 1 refused or aborted.
 */
import { existsSync } from "node:fs";
import { headSha } from "../adapters/git/git.js";
import { isRunId, newRunId } from "../shared/run-id.js";
import { runFolder } from "../journal/run-folder.js";
import { uncommittedFiles } from "../guards/acceptance-mark.js";
import { doneOf, notRunOf } from "../runner/story-done.js";
import { doneLines, stopLines, type Say } from "../runner/story-lines.js";
import { applyFrom, fixVerify, next, type Just, type Next, type RunKind, type RunView, type StoryRun } from "../runner/story-next.js";
import { storyMoneyStop } from "../runner/story-money.js";
import { reportLine } from "../runner/story-report.js";
import { prepareStory, type StoryPlan } from "../runner/story-plan.js";
import { takeStoryLock } from "../runner/story-lock.js";
import { readStoryState, writeStoryState, type StoryState } from "../runner/story-state.js";
import { endText, fixText, permitsOf, taskText, type Paths } from "../runner/story-text.js";
import { answerableEnd, commitsOf, viewsOf, type Given } from "../runner/story-views.js";
import type { Answer, Deps } from "../runner/types.js";
import { outOf } from "../utils/out-of.js";
import { signalOf } from "./line-output.js";
import { oneRun, type OneRun, type Ran } from "./one-run.js";

export interface StoryOptions {
  /** A task number, or `end`: a human did the tasks before it by hand. */
  from?: string;
}

export interface StoryIo {
  projectDir?: string;
  out?: (line: string) => void;
  /** Extra environment of the roles; tests give the fake `claude` here. */
  env?: Record<string, string>;
  /** Tests give their own signal; else SIGINT and SIGTERM abort. */
  signal?: AbortSignal;
  /** Tests give fakes of keep awake, the process list and the load source; else the real ones. */
  machine?: Pick<Deps, "keepAwake" | "processes" | "load" | "env">;
  /** The clock of the run ids; tests fix it to prove that two runs of one second get two ids. */
  now?: () => Date;
}

/** What one call knows, and the lines it prints. */
interface Ctx {
  dir: string;
  planId: string;
  out: (line: string) => void;
  io: StoryIo;
  signal: AbortSignal;
  /** True once this call wrote the state of the story: a refusal before that leaves no file. */
  wrote: boolean;
}

/** What the story knows while it goes: the plan, the state, the run that ended last, and the fix runs that are left. */
interface Live {
  plan: StoryPlan;
  st: StoryState;
  just: Just | null;
  last: Ran | null;
  fixesLeft: number;
  /** The runs whose difference was said in this call. */
  told: Set<string>;
}

type Step = Extract<Next, { kind: RunKind | "task" }>;

function refuse(out: (line: string) => void, reasons: string[]): 1 {
  out("refused: the story did not start, and nothing is changed");
  for (const r of reasons) out(`- ${r}`);
  return 1;
}

/** What the story gives a run of each kind (AC-17): a task and a fix run leave out `atEnd`; the end run has the review base. */
const givenOf =
  (plan: StoryPlan) =>
  (run: StoryRun): Given =>
    run.kind === "end" ? { leaveOut: [], reviewBase: plan.last } : { leaveOut: plan.story.atEnd, reviewBase: undefined };

const pathsOf = (plan: StoryPlan): Paths => ({ plan: plan.planPath, spec: plan.specPath });

const left = (plan: StoryPlan): { leaveOut?: string[] } => (plan.story.atEnd.length === 0 ? {} : { leaveOut: plan.story.atEnd });

/** The first id of the clock that no run of the story and no folder has: the next free second, with no wait. */
function freshId(ctx: Ctx, st: StoryState): string {
  const taken = new Set(st.runs.map((r) => r.id));
  for (let t = (ctx.io.now?.() ?? new Date()).getTime(); ; t += 1000) {
    const id = newRunId(new Date(t));
    if (!taken.has(id) && !existsSync(runFolder(ctx.dir, id))) return id;
  }
}

type Spec = { kind: RunKind; task?: string; run: Omit<OneRun, "id"> };

function taskSpec(plan: StoryPlan, n: string): Spec {
  const t = plan.tasks.find((x) => x.n === n);
  if (t === undefined) throw new Error(`task ${n} is not a task of the plan; the story state names a task that the plan does not have`);
  return { kind: "task", task: t.n, run: { workflow: t.workflow, text: taskText(t, pathsOf(plan)), verify: t.verify, extra: left(plan) } };
}

function endSpec(live: Live, views: Record<string, RunView>, dir: string): Spec {
  const { plan, st } = live;
  const made = commitsOf(st.runs, views);
  const text = endText({ paths: pathsOf(plan), tasks: plan.tasks, commits: made.byTask, byHand: st.byHand, fixCommits: made.fix, allowed: permitsOf(dir, st.runs) });
  return { kind: "end", run: { workflow: plan.story.end, text, verify: "", extra: { reviewBase: plan.last } } };
}

/** The fix run mends what the end run of this call found; its verify is the command that was red, when there is one. */
function fixSpec(live: Live): Spec {
  const { plan } = live;
  const answer = live.last?.answer;
  const stop = answer?.kind === "stop" ? answer : null;
  const endId = [...live.st.runs].reverse().find((r) => r.kind === "end")?.id ?? "";
  const verify = stop === null ? "" : fixVerify(stop.steps, plan.board.commands);
  return { kind: "fix", run: { workflow: plan.story.fix, text: fixText(pathsOf(plan), endId, stop?.reason ?? ""), verify, extra: left(plan) } };
}

/** What a run of this step is: the entry of the state, and the job. */
function specOf(live: Live, views: Record<string, RunView>, step: Step, dir: string): Spec {
  if (step.kind === "task") return taskSpec(live.plan, step.n);
  return step.kind === "end" ? endSpec(live, views, dir) : fixSpec(live);
}

function resultOf(answer: Answer): Just["result"] {
  if (answer.kind === "stop") return answer.red === true ? "red" : "stop";
  return answer.kind;
}

/** Writes the state with the new run, then runs it: a kill between the two loses no run (AC-31). */
async function launch(ctx: Ctx, live: Live, step: Step, views: Record<string, RunView>): Promise<void> {
  const spec = specOf(live, views, step, ctx.dir);
  const id = freshId(ctx, live.st);
  const entry: StoryRun = { id, kind: spec.kind, ...(spec.task === undefined ? {} : { task: spec.task }) };
  live.st = { ...live.st, runs: [...live.st.runs, entry] };
  writeStoryState(ctx.dir, live.st);
  ctx.wrote = true;
  if (spec.kind === "fix") live.fixesLeft--;
  const { out, signal, io } = ctx;
  const ran = await oneRun({ ...spec.run, id, holdEnd: spec.kind === "end" }, { projectDir: ctx.dir, out, signal, env: io.env, machine: io.machine });
  live.last = ran;
  live.just = { kind: spec.kind, result: resultOf(ran.answer) };
  // A red end run is followed by a fix run at once: its `next:` lines would send the human to the wrong place (the story goes on alone).
  const fixFollows = spec.kind === "end" && live.just.result === "red" && live.fixesLeft > 0;
  if (spec.kind === "end") for (const l of ran.lines) if (!(fixFollows && l.startsWith("next:"))) out(l);
}

/** What the end run says when it stopped or is red: its id, the reason, and whether a review ended it. */
function endSaid(live: Live): Say["end"] {
  const answer = live.last?.answer;
  const run = live.st.runs.at(-1);
  if (answer?.kind !== "stop" || run === undefined) return undefined;
  return { id: run.id, reason: answer.reason, review: answer.steps.at(-1)?.call !== undefined, notRun: notRunOf(live.plan, answer.steps) };
}

/** A run of the end or the fix that differs from what the story gives is not counted: say it once. */
function sayDifferences(ctx: Ctx, live: Live, views: Record<string, RunView>): void {
  for (const r of live.st.runs) {
    const v = views[r.id];
    if (v?.kind !== "differs" || r.kind === "task" || live.told.has(r.id)) continue;
    live.told.add(r.id);
    ctx.out(`warning: ${r.kind === "end" ? "the end run" : "the fix run"} (run ${r.id}) is not counted: ${v.what}`);
  }
}

/**
 * limit1 AC-15: the run stopped with `cost-limit`, so the lines name `resume --more-usd`. For the last run of this
 * call the answer says it; an open run (stopped in an earlier call) says it in its own state, read into its view.
 */
function moneySaid(step: Extract<Next, { kind: "stop" }>, answer: Answer | undefined, views: Record<string, RunView>): Pick<Say, "moreMoney"> {
  if (step.why !== "open") return answer?.kind === "stop" && answer.name === "cost-limit" ? { moreMoney: true } : {};
  const view = step.run === undefined ? undefined : views[step.run.id];
  return view?.kind === "open" && view.money === true ? { moreMoney: true } : {};
}

/** What the lines of a stop name: the plan, the tasks, the end run that is red, the end run a human may answer, the commit of an unsaved run. */
function sayOf(ctx: Ctx, live: Live, step: Extract<Next, { kind: "stop" }>, views: Record<string, RunView>): Say {
  const end = endSaid(live);
  const answerEnd = step.run?.kind === "fix" ? answerableEnd(ctx.dir, live.st.runs) : undefined;
  const answer = live.last?.answer;
  const made = answer?.kind === "done" ? (answer.commit ?? undefined) : undefined;
  return { plan: ctx.planId, tasks: live.plan.tasks.map((t) => t.n), unsavedCommit: made, ...moneySaid(step, answer, views), ...(end === undefined ? {} : { end }), ...(answerEnd === undefined ? {} : { answerEnd }) };
}

/** The end of the story: the lines for a stop or for a done story, and the exit code. */
function finish(ctx: Ctx, live: Live, views: Record<string, RunView>, step: Extract<Next, { kind: "stop" | "done" }>): 0 | 1 | 3 {
  if (step.kind === "done") {
    const lines = doneLines(doneOf({ dir: ctx.dir, plan: live.plan, st: live.st }, views, step.again));
    ctx.out(reportLine({ dir: ctx.dir, plan: live.plan, st: live.st, views, result: "story done" }));
    for (const l of lines) ctx.out(l);
    return 0;
  }
  const lines = stopLines(step, sayOf(ctx, live, step, views));
  ctx.out(reportLine({ dir: ctx.dir, plan: live.plan, st: live.st, views, result: stoppedText(lines) }));
  for (const l of lines) ctx.out(l);
  return step.code;
}

/** The result of a stopped story: `stopped: ` and the first line of the stop, without `story stop: `. */
const stoppedText = (lines: string[]): string => `stopped: ${(lines[0] ?? "").replace(/^story stop: /, "")}`;

async function goOn(ctx: Ctx, live: Live): Promise<0 | 1 | 3> {
  const numbers = live.plan.tasks.map((t) => t.n);
  for (;;) {
    const views = viewsOf(ctx.dir, live.st.runs, givenOf(live.plan));
    sayDifferences(ctx, live, views);
    const step = next({ tasks: numbers, byHand: live.st.byHand, runs: live.st.runs, views, fixesLeft: live.fixesLeft, just: live.just });
    if (step.kind === "stop" || step.kind === "done") return finish(ctx, live, views, step);
    if (ctx.signal.aborted) {
      ctx.out("aborted: no later run was started");
      return 1;
    }
    const broke = storyMoneyStop(ctx.dir, live.plan, ctx.planId, live.st.runs);
    if (broke !== null) {
      ctx.out(reportLine({ dir: ctx.dir, plan: live.plan, st: live.st, views, result: stoppedText(broke) }));
      for (const l of broke) ctx.out(l);
      return 3;
    }
    await launch(ctx, live, step, views);
  }
}

/** The state of the story to go on with: the one on disk, or a new one for a first call. */
function stateFor(dir: string, plan: StoryPlan, planId: string, old: StoryState | null): StoryState {
  // A first call with `--from` on accepted files that differ was told so once; the story then counts from the last accepted commit,
  // else each later call would refuse the files "changed after the yes".
  const began = plan.warnings.length > 0 ? plan.last : headSha(dir);
  return old ?? { version: 1, plan: planId, branch: plan.branch, began, byHand: [], runs: [] };
}

/** The third way of a refusal: go on with the last run of the story, when it is open (stopped or killed). */
function resumeWay(st: StoryState, views: Record<string, RunView>): string {
  const last = st.runs.at(-1);
  return last !== undefined && views[last.id]?.kind === "open" ? `, or go on with the last run: agent-stack resume ${last.id}` : "";
}

/** `--from`: the tasks before it by hand, the runs that are not done forgotten (AC-21); written at once. Null when it is refused. */
function withFrom(ctx: Ctx, plan: StoryPlan, st: StoryState, from: string | undefined): StoryState | null {
  if (from === undefined) return st;
  const views = viewsOf(ctx.dir, st.runs, givenOf(plan));
  const moved = applyFrom({ tasks: plan.tasks.map((t) => t.n), byHand: st.byHand, runs: st.runs, views }, from);
  if (!moved.ok) {
    refuse(ctx.out, [moved.why]);
    return null;
  }
  const dirty = uncommittedFiles(ctx.dir);
  if (dirty.length > 0) {
    refuse(ctx.out, [`the work tree has uncommitted files: ${dirty.join(", ")}`, `they may be the work of a stopped run; commit them, put them aside with \`git stash\`${resumeWay(st, views)}, then call the command again`]);
    return null;
  }
  // The runs that `--from` takes out are kept for the story report; the key is left out when there is none.
  const forgotten = [...(st.forgotten ?? []), ...st.runs.filter((r) => !moved.runs.some((m) => m.id === r.id))];
  const changed = { ...st, byHand: moved.byHand, runs: moved.runs, ...(forgotten.length === 0 ? {} : { forgotten }) };
  writeStoryState(ctx.dir, changed);
  ctx.wrote = true;
  return changed;
}

async function locked(ctx: Ctx, options: StoryOptions): Promise<0 | 1 | 3> {
  const read = readStoryState(ctx.dir, ctx.planId);
  if ("why" in read) return refuse(ctx.out, [read.why, `move it away, then call the command with --from <n>: agent-stack story ${ctx.planId} --from <n>`]);
  const old = "state" in read ? read.state : null;
  const prepared = prepareStory(ctx.dir, ctx.planId, old, options.from);
  if (!prepared.ok) return refuse(ctx.out, prepared.reasons);
  const { plan } = prepared;
  const st = withFrom(ctx, plan, stateFor(ctx.dir, plan, ctx.planId, old), options.from);
  if (st === null) return 1;
  for (const w of plan.warnings) ctx.out(`warning: ${w}`);
  for (const n of st.byHand) ctx.out(`warning: task ${n} is done by hand`);
  return goOn(ctx, { plan, st, just: null, last: null, fixesLeft: plan.story.fixes, told: new Set() });
}

async function run(planId: string, options: StoryOptions, io: StoryIo, out: (line: string) => void): Promise<0 | 1 | 3> {
  if (!isRunId(planId)) return refuse(out, [`"${planId}" is not a run id of the form r-<yyyymmdd>-<hhmmss>`]);
  const dir = io.projectDir ?? process.cwd();
  const held = takeStoryLock(dir, planId);
  if (!held.ok) return refuse(out, held.reasons);
  const own = signalOf(io.signal);
  const ctx: Ctx = { dir, planId, out, io, signal: own.signal, wrote: false };
  try {
    return await locked(ctx, options);
  } finally {
    own.dispose();
    held.release(!ctx.wrote);
  }
}

export async function storyCommand(planId: string, options: StoryOptions, io: StoryIo = {}): Promise<0 | 1 | 3> {
  const out = outOf(io);
  try {
    return await run(planId, options, io, out);
  } catch (e) {
    out(`error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
