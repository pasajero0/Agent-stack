/**
 * The texts that a run of a story gives its roles (story1 AC-14, AC-23, AC-24): the text of a task run, of the end run and of a fix
 * run. The first line of a task text is `Task <n>: <title>`; the commit step uses it as the subject when no role gave one.
 */
import { readAllowed } from "../guards/allowed-tests.js";
import type { StoryTask } from "./story-plan.js";

/** The paths of the plan and of the spec, in the repository. */
export interface Paths {
  plan: string;
  spec: string;
}

const pathLines = (p: Paths): string[] => [`Plan: ${p.plan}`, `Spec: ${p.spec}`];

const heading = (t: Pick<StoryTask, "n" | "title">): string => `Task ${t.n}${t.title === "" ? "" : `: ${t.title}`}`;

/** The text of the run of one task: the title, the paths, the one task to do, its criteria and its text. */
export function taskText(t: StoryTask, p: Paths): string {
  return [heading(t), "", ...pathLines(p), "Do exactly this one task, and no other task of the plan.", "", `Criteria: ${t.criteria}`, "", "Text:", t.text].join("\n");
}

/** What the end run is told about the story: each task with its commits, and what a human did by hand. */
export interface EndFacts {
  paths: Paths;
  tasks: StoryTask[];
  /** The commits of each task, by number; a task with no entry made none. */
  commits: Record<string, string[]>;
  byHand: string[];
  /** The commits of the fix runs, in order. */
  fixCommits: string[];
  /** The permissions of the runs of the story, in the order of the runs; a run with none has no entry. */
  allowed?: Permit[];
}

/** The permission of a human in one run: the old test files it may change, or `null` when the permission file cannot be read. */
export interface Permit {
  run: string;
  paths: string[] | null;
  /** The operator, not a human, allowed them. */
  operator?: true;
}

/** The permission of each run of the story that has one, in the order of the runs. */
export function permitsOf(dir: string, runs: { id: string }[]): Permit[] {
  return runs.flatMap((r): Permit[] => {
    const read = readAllowed(dir, r.id);
    if ("why" in read) return [{ run: r.id, paths: null }];
    return read.paths.length === 0 ? [] : [{ run: r.id, paths: read.paths, ...(read.operator === true ? { operator: true as const } : {}) }];
  });
}

/** The lines of the end text about the permissions of humans; none when there are none. */
function permitLines(allowed: Permit[]): string[] {
  if (allowed.length === 0) return [];
  const lines = allowed.map((a) => (a.paths === null ? `- the permission file of run ${a.run} cannot be read` : `- ${a.operator === true ? "the operator, not a human, allowed" : "a human allowed"} run ${a.run} to change old tests: ${a.paths.join(", ")}`));
  const named = allowed.some((a) => a.paths !== null);
  return ["", ...lines, ...(named ? ["Do not report that these files changed. Report a check that is gone or weaker and that the spec does not explain."] : [])];
}

const short = (commits: string[]): string => commits.map((c) => c.slice(0, 7)).join(", ");

function taskLine(t: StoryTask, f: EndFacts): string {
  if (f.byHand.includes(t.n)) return `- ${heading(t)}: done by a human, by hand`;
  const made = f.commits[t.n] ?? [];
  return `- ${heading(t)}: ${made.length === 0 ? "no commit" : `commits ${short(made)}`}`;
}

/** The text of the end run: the whole story is judged, not one task. */
export function endText(f: EndFacts): string {
  return [
    "Judge the whole story: all the tasks of the plan together, as they are now. Read; change no file.",
    "",
    ...pathLines(f.paths),
    "",
    "The tasks of the plan, and the commits of each:",
    ...f.tasks.map((t) => taskLine(t, f)),
    ...(f.fixCommits.length === 0 ? [] : [`- fix runs: commits ${short(f.fixCommits)}`]),
    ...permitLines(f.allowed ?? []),
    "",
    "Look for:",
    "- a criterion of the spec that is not met",
    "- a rule or a text that two tasks copied",
    "- an edge path that ends in a crash or in lost data",
    "- a test that another task made weak",
  ].join("\n");
}

/** The text of a fix run: what the end run found, and only that is mended. */
export function fixText(p: Paths, endRun: string, found: string): string {
  return ["Fix what the review of the whole story found.", "", ...pathLines(p), "", `The end run ${endRun} found this:`, found, "", "Mend exactly this. Do not change what it did not name."].join("\n");
}
