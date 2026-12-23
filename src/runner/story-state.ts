/**
 * The story state (`.claude/tmp/workflow-runs/story-<plan-run-id>.json`, written only by the program) and the story lock
 * (`story-lock.ts`). The state holds only what git and the state of a run cannot say.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRunId } from "../shared/run-id.js";
import { isTexts } from "../shared/is-texts.js";
import { isRecord } from "../utils/is-record.js";
import { writeAtomic } from "../utils/write-atomic.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import type { StoryRun } from "./story-next.js";

export interface StoryState {
  version: 1;
  /** The id of the plan run: it names the story. */
  plan: string;
  /** The branch the story began on. */
  branch: string;
  /** The commit where the first call began. */
  began: string;
  /** The numbers of the tasks that a human did by hand. */
  byHand: string[];
  /** The runs of the story, in the order they were started. */
  runs: StoryRun[];
  /** The runs that `--from` took out of `runs`; left out when there is none. Only the story report reads it. */
  forgotten?: StoryRun[];
}

const storyStatePath = (dir: string, plan: string): string => join(dir, WORKFLOW_RUNS_DIR, `story-${plan}.json`);

const isText = (v: unknown): v is string => typeof v === "string";

/** A run entry of the state: an id of the form of a run, a known kind, and a task number for a task. */
function isRun(v: unknown): v is StoryRun {
  if (!isRecord(v) || !isText(v.id) || !isRunId(v.id)) return false;
  if (v.kind === "task") return isText(v.task);
  return (v.kind === "end" || v.kind === "fix") && v.task === undefined;
}

/** The optional key `forgotten`: absent, or a list of run entries, checked like `runs`. */
const isForgotten = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.every(isRun));

/** Does the value have the shape of the state of the story of `plan`? Each key is checked, so a hand-made file is refused. */
function isState(v: unknown, plan: string): v is StoryState {
  return isRecord(v) && v.version === 1 && v.plan === plan && isText(v.branch) && isText(v.began) && isTexts(v.byHand) && Array.isArray(v.runs) && v.runs.every(isRun) && isForgotten(v.forgotten);
}

/** The state of the story, `missing` for a first call, or why the file cannot be used (it is never overwritten then). */
export function readStoryState(dir: string, plan: string): { state: StoryState } | { missing: true } | { why: string } {
  const file = storyStatePath(dir, plan);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? { missing: true } : { why: `${file} cannot be read (${e instanceof Error ? e.message : String(e)})` };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { why: `${file} cannot be read (${e instanceof Error ? e.message : String(e)})` };
  }
  return isState(data, plan) ? { state: data } : { why: `${file} is not the state of the story of run ${plan}` };
}

/** A temp file, then a rename: a kill never leaves half a state. */
export function writeStoryState(dir: string, state: StoryState): void {
  writeAtomic(storyStatePath(dir, state.plan), JSON.stringify(state, null, 2) + "\n");
}

/** The plan run id of the story that has the run `id` among its runs; none for a usual run. Reads the story states only. */
export function storyOfRun(dir: string, id: string): string | undefined {
  let names: string[];
  try {
    names = readdirSync(join(dir, WORKFLOW_RUNS_DIR));
  } catch {
    return undefined;
  }
  const plans = names.flatMap((n) => /^story-(r-\d{8}-\d{6})\.json$/.exec(n)?.[1] ?? []);
  return plans.find((plan) => {
    const read = readStoryState(dir, plan);
    return "state" in read && read.state.runs.some((r) => r.id === id);
  });
}
