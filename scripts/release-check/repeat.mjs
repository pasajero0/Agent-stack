// The second call of the release check (which parts run, AC-7 to AC-9) and the estimate line (AC-10). Built-ins only.
import { DEFAULT_K, estimateOf, plural, round2 } from "../eval/common.mjs";

/** The estimate of part story: the last live run, $1.64 (spec $0.56, plan $0.44, story $0.64). */
const STORY_USD = 1.64;
const usd = (n) => `$${n.toFixed(2)}`;
const pass = (part) => part?.end === "pass";

/** AC-7: the call on the commit of the result file, with no `--again`, when both parts passed: nothing runs. */
export function bothPassed(read, head, again) {
  return !again && read.result?.commit === head && pass(read.result.story) && pass(read.result.evals);
}

/**
 * Which parts this call runs. A new start (`--again`, no result file, a file that cannot be read, another commit) has
 * its line in `start` and runs both; a repeat runs each part that is not `pass`, and part evals again after part story.
 */
export function partsToRun(read, head, again) {
  const fresh = (why) => ({ start: `${why}: starting from the beginning`, old: null, story: true, evals: true });
  if (again) return fresh("--again");
  if (read.missing) return fresh("no result file");
  if (read.why !== undefined) return fresh(`result file cannot be read (${read.why})`);
  if (read.result.commit !== head) return fresh(`commit changed (${read.result.commit.slice(0, 7)} → ${head.slice(0, 7)})`);
  const story = !pass(read.result.story);
  return { start: null, old: read.result, story, evals: story || !pass(read.result.evals) };
}

/** AC-10: the estimate line and the numbers of the parts that will run; the warning when the limit is below the estimate. */
export function estimate(parts, limitUsd, taskCount) {
  const words = [];
  const estimateUsd = { story: null, evals: null };
  if (parts.story) {
    words.push(`story about ${usd(STORY_USD)} (limit ${usd(limitUsd)})`);
    estimateUsd.story = STORY_USD;
  }
  if (parts.evals) {
    const e = estimateOf(taskCount, DEFAULT_K, true);
    words.push(`evals about ${usd(e.usd)} (${plural(taskCount, "task", "tasks")} × ${plural(DEFAULT_K, "try", "tries")})`);
    estimateUsd.evals = round2(e.usd);
  }
  const sum = (estimateUsd.story ?? 0) + (estimateUsd.evals ?? 0);
  const lines = [`estimate: ${words.join(" · ")} · in all about ${usd(sum)}`];
  if (parts.story && limitUsd < STORY_USD) lines.push(`warning: the limit ${usd(limitUsd)} is below the estimate ${usd(STORY_USD)} of part story`);
  return { lines, estimateUsd };
}
