/** What the story command gives each run it starts (a task, the end or a fix run): the entry of the state, and the job. */
import { fixVerify, type Just, type Next, type RunKind, type RunView } from "../runner/story-next.js";
import type { StoryPlan } from "../runner/story-plan.js";
import type { StoryState } from "../runner/story-state.js";
import { endText, fixText, permitsOf, taskText, type Paths } from "../runner/story-text.js";
import { commitsOf } from "../runner/story-views.js";
import type { OneRun, Ran } from "./one-run.js";

/** What the story knows while it goes: the plan, the state, the run that ended last, and the fix runs that are left. */
export interface Live {
  plan: StoryPlan;
  st: StoryState;
  just: Just | null;
  last: Ran | null;
  fixesLeft: number;
  /** The runs whose difference was said in this call. */
  told: Set<string>;
}

export type Step = Extract<Next, { kind: RunKind | "task" }>;

const pathsOf = (plan: StoryPlan): Paths => ({ plan: plan.planPath, spec: plan.specPath });

const left = (plan: StoryPlan): { leaveOut?: string[] } => (plan.story.atEnd.length === 0 ? {} : { leaveOut: plan.story.atEnd });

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
  return { kind: "end", run: { workflow: plan.story.end, text, verify: "", extra: { reviewBase: plan.last, story: { plan: st.plan, spec: plan.specPath } } } };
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
export function specOf(live: Live, views: Record<string, RunView>, step: Step, dir: string): Spec {
  if (step.kind === "task") return taskSpec(live.plan, step.n);
  return step.kind === "end" ? endSpec(live, views, dir) : fixSpec(live);
}
