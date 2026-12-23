/** The money of a story (limit1 AC-14): the spend of the runs that its story state lists, and the stop lines when too little is left. */
import { join, posix } from "node:path";
import { runFolder } from "../journal/run-folder.js";
import { readSpend, type Spend } from "../journal/spend.js";
import { BOARD_DIR } from "../switchboard/index-file.js";
import { dollarsText, LEAST_LEFT_UNITS, unitsOf } from "../shared/money.js";
import { unknownCost } from "./money.js";
import type { StoryPlan } from "./story-plan.js";
import type { StoryRun } from "./story-next.js";

/** The workflow a run of the story used: the one of its task, the end workflow, or the fix workflow. */
function workflowOf(plan: StoryPlan, run: StoryRun): string | undefined {
  if (run.kind === "end") return plan.story.end;
  if (run.kind === "fix") return plan.story.fix;
  return plan.tasks.find((t) => t.n === run.task)?.workflow;
}

/** The spend of the story in units, and how many steps had an unknown cost. */
function storySpend(dir: string, plan: StoryPlan, runs: StoryRun[], base: number): { units: number; unknown: number } {
  const spends: { spend: Spend; own: number | undefined }[] = runs.map((r) => {
    const limit = plan.board.workflows.get(workflowOf(plan, r) ?? "")?.limitUsd;
    return { spend: readSpend(join(runFolder(dir, r.id), "journal.jsonl")), own: limit === undefined ? undefined : unitsOf(limit) };
  });
  // A8: a run whose workflow has no limit counts an unknown cost as the highest known cost of the story, else as the limit of the story.
  const highest = Math.max(0, ...spends.flatMap((s) => s.spend.costs));
  const storyUnknown = highest > 0 ? highest : base;
  let units = 0;
  let unknown = 0;
  for (const { spend, own } of spends) {
    units += spend.costs.reduce((a, b) => a + b, 0) + spend.unknown * (own === undefined ? storyUnknown : unknownCost(spend, own));
    unknown += spend.unknown;
  }
  return { units, unknown };
}

/** The two lines of the stop when the story has a limit and less than 100 units are left; null otherwise. */
export function storyMoneyStop(dir: string, plan: StoryPlan, planId: string, runs: StoryRun[]): string[] | null {
  const { limitUsd } = plan.story;
  if (limitUsd === undefined) return null;
  const limit = unitsOf(limitUsd);
  const { units, unknown } = storySpend(dir, plan, runs, limit);
  if (limit - units >= LEAST_LEFT_UNITS) return null;
  const file = posix.join(BOARD_DIR, plan.board.files.story ?? "story.json");
  return [
    `story stop: the story spent ${unknown > 0 ? "at least " : ""}${dollarsText(units)} of its limit ${dollarsText(limit)} (computed price, not a bill); no run was started`,
    `next: raise "limitUsd" in ${file}, then: agent-stack story ${planId}`,
  ];
}
