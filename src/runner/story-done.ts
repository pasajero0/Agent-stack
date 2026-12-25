/** What a story that is done says of itself (story1 AC-28, AC-29): the counts, the commits, the minutes and the cost of its runs. */
import { costText } from "../journal/journal.js";
import { readRuns } from "../journal/stats-read.js";
import type { Done } from "./story-lines.js";
import { commitsOf } from "./story-views.js";
import type { StepRecord } from "./types.js";
import type { RunView } from "./story-next.js";
import type { StoryPlan } from "./story-plan.js";
import type { StoryState } from "./story-state.js";

/** The seconds and the cost of the steps in the journals of the runs of this story. */
function worked(dir: string, ids: string[]): { minutes: number; cost: string } {
  const steps = readRuns(dir, undefined).runs.filter((r) => ids.includes(r.id)).flatMap((r) => r.lines.flatMap((l) => (l.type === "step" ? [l] : [])));
  const seconds = steps.reduce((a, l) => a + l.seconds, 0);
  return { minutes: Math.round(seconds / 6) / 10, cost: costText(steps) };
}

/** The commands of `atEnd` that no step of the end workflow runs: CI decides them. */
export const notRun = (plan: StoryPlan): string[] => {
  const steps = plan.board.workflows.get(plan.story.end)?.steps ?? [];
  return plan.story.atEnd.filter((name) => !steps.some((s) => (s.run ?? []).includes(name)));
};

/** Where the story is: the repository, the plan, and the state. */
export interface Where {
  dir: string;
  plan: StoryPlan;
  st: StoryState;
}

/** The commands of the end workflow that no step of the end run ran (the run stopped before them), in the order of the workflow. */
export function notRunOf(plan: StoryPlan, steps: Pick<StepRecord, "commands">[]): string[] {
  const ran = new Set(steps.flatMap((s) => (s.commands ?? []).filter((c) => c.exit !== null).map((c) => c.name)));
  const names = (plan.board.workflows.get(plan.story.end)?.steps ?? []).flatMap((s) => s.run ?? []).filter((n) => plan.board.commands.has(n));
  return [...new Set(names)].filter((n) => !ran.has(n));
}

export function doneOf(where: Where, views: Record<string, RunView>, again: boolean): Done {
  const { dir, plan, st } = where;
  const started = st.runs.filter((r) => views[r.id]?.kind !== "none");
  const made = commitsOf(started, views);
  const commits = [...Object.values(made.byTask).flat(), ...made.fix];
  const unguarded = started.filter((r) => {
    const v = views[r.id];
    return v?.kind === "done" && v.unguarded === true;
  });
  return {
    again,
    tasks: plan.tasks.length,
    runs: started.length,
    fixRuns: started.filter((r) => r.kind === "fix").length,
    commits: [...new Set(commits)],
    unguarded: unguarded.map((r) => r.id),
    ...worked(dir, started.map((r) => r.id)),
    notRun: notRun(plan),
  };
}
