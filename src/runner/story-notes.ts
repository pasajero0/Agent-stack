/**
 * The two facts that a story gives a run and that change what the run proves: the commands it leaves to the end of the story, and
 * the review base from which the reader sees the work. One warning each, with one text: `start` puts them into a new run, and
 * `resume` into a resumed run, so `accept` and the journal show them and a resume does not say them twice.
 */
import { leftToEnd } from "../checks/step-commands.js";
import type { Run } from "./types.js";

/** The warnings of the run for the facts of a story; none for a usual run. */
export function storyNotes(run: Run): string[] {
  const left = leftToEnd(run) ?? [];
  const base = run.job.reviewBase;
  return [
    ...(left.length === 0 ? [] : [`this run does not run these commands, because they wait for the end of the story: ${left.join(", ")}`]),
    ...(base === undefined ? [] : [`the reviewer sees the work from the review base ${base.slice(0, 7)}, not from the start of the run`]),
  ];
}
