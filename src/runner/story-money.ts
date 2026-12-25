/** The money of a story (limit1 AC-14): the spend of the runs that its story state lists, and the stop lines when too little is left. */
import { join, posix } from "node:path";
import { runFolder, WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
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

/** The journal of a run, from the root of the repository. */
const journalOf = (id: string): string => posix.join(WORKFLOW_RUNS_DIR, id, "journal.jsonl");

type Spends = { ok: true; spends: { spend: Spend; own: number | undefined }[] } | { ok: false; file: string; why: string };

/** The spend of each run with the limit of its workflow in units; or the journal that cannot be read (answer A3). */
function spendsOf(dir: string, plan: StoryPlan, runs: StoryRun[]): Spends {
  const spends: { spend: Spend; own: number | undefined }[] = [];
  for (const r of runs) {
    const limit = plan.board.workflows.get(workflowOf(plan, r) ?? "")?.limitUsd;
    try {
      spends.push({ spend: readSpend(join(runFolder(dir, r.id), "journal.jsonl")), own: limit === undefined ? undefined : unitsOf(limit) });
    } catch (e) {
      return { ok: false, file: journalOf(r.id), why: e instanceof Error ? e.message : String(e) };
    }
  }
  return { ok: true, spends };
}

/** The spend of the story in units, and how many steps had an unknown cost. */
function storySpend(spends: { spend: Spend; own: number | undefined }[], base: number): { units: number; unknown: number } {
  // A8: a run whose workflow has no limit counts an unknown cost by the rule of money.ts over all known costs of the story, with the limit of the story.
  const story: Spend = { costs: spends.flatMap((s) => s.spend.costs), unknown: 0 };
  let units = 0;
  let unknown = 0;
  for (const { spend, own } of spends) {
    units += spend.costs.reduce((a, b) => a + b, 0) + spend.unknown * (own === undefined ? unknownCost(story, base) : unknownCost(spend, own));
    unknown += spend.unknown;
  }
  return { units, unknown };
}

/** The two lines of the stop when the story has a limit and less than 100 units are left, or a journal cannot be read; null otherwise. */
export function storyMoneyStop(dir: string, plan: StoryPlan, planId: string, runs: StoryRun[]): string[] | null {
  const { limitUsd } = plan.story;
  if (limitUsd === undefined) return null;
  const limit = unitsOf(limitUsd);
  const read = spendsOf(dir, plan, runs);
  if (!read.ok) {
    return [`story stop: the journal ${read.file} cannot be read (${read.why}); no run was started`, `next: repair the file ${read.file}, then: agent-stack story ${planId}`];
  }
  const { units, unknown } = storySpend(read.spends, limit);
  if (limit - units >= LEAST_LEFT_UNITS) return null;
  const file = posix.join(BOARD_DIR, plan.board.files.story ?? "story.json");
  return [
    `story stop: the story spent ${unknown > 0 ? "at least " : ""}${dollarsText(units)} of its limit ${dollarsText(limit)} (computed price, not a bill); no run was started`,
    `next: raise "limitUsd" in ${file}, then: agent-stack story ${planId}`,
  ];
}
