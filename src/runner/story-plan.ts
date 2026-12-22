/**
 * The checks before the first run of a story (story1 AC-9 to AC-12, AC-22): the accepted plan run, the branch, the switchboard and
 * the tasks of the plan as it is in the last accepted commit. They only read: a refusal leaves the repository as it was.
 */
import { basename, dirname, join } from "node:path";
import { currentBranch, git } from "../adapters/git/git.js";
import { loadRunnerConfig } from "../switchboard/run-config.js";
import { sameNumber } from "../checks/plan-check.js";
import { numberOf, parseTasks, type Task } from "../checks/plan-parse.js";
import { changedAccepted, gateCheck, readMark, resolveCommit, type Mark } from "../guards/acceptance-mark.js";
import { loadBoard } from "../switchboard/load.js";
import { checkRules } from "../switchboard/rules.js";
import { onlyVerifySteps } from "../checks/step-commands.js";
import { TASK_VERIFY } from "../switchboard/words.js";
import { taskWorkflowFaults } from "../switchboard/story-rules.js";
import type { Board, Story } from "../switchboard/types.js";
import type { StoryState } from "./story-state.js";

/** One task of the plan, as a run needs it. */
export interface StoryTask {
  /** The number, with no leading zeros. */
  n: string;
  title: string;
  workflow: string;
  criteria: string;
  text: string;
  verify: string;
}

/** What the checks found, for the story that follows. */
export interface StoryPlan {
  board: Board;
  story: Story;
  /** The last accepted commit of the plan run, in full: the review base of the end run. */
  last: string;
  planPath: string;
  specPath: string;
  tasks: StoryTask[];
  branch: string;
  /** Lines for the human that do not stop the story. */
  warnings: string[];
}

export type Prepared = { ok: true; plan: StoryPlan } | { ok: false; reasons: string[] };

const no = (...reasons: string[]): Prepared => ({ ok: false, reasons });

/** Why the branch does not fit; none when it does. A story stays on the branch it began on (AC-22). */
function branchProblems(dir: string, state: StoryState | null): string[] {
  const branch = currentBranch(dir);
  const base = loadRunnerConfig(dir).baseBranch;
  if (branch === null) return ["HEAD is detached; check out the branch of the story"];
  if (branch === base) return [`the current branch is the base branch "${base}"; check out a branch for the story`];
  return state === null || state.branch === branch ? [] : [`the story began on the branch ${state.branch}, and the current branch is ${branch}; check out ${state.branch}`];
}

/** The accepted run, its files, and its place in the history. `until`: where the accepted files are compared (AC-11). */
function acceptedProblems(dir: string, id: string, loaded: { board: Board; story: Story }, until: string): string[] {
  const { board, story } = loaded;
  const gate = gateCheck(dir, "story", story.after, { run: id, until, subject: `the story (${board.files.story ?? "story.json"})` });
  return "problems" in gate ? gate.problems : [];
}

/** The one PLAN.md among the accepted files; or why there is not exactly one. */
function planPathOf(mark: Mark): { path: string } | { problem: string } {
  const plans = mark.files.filter((f) => basename(f) === "PLAN.md");
  return plans.length === 1 ? { path: plans[0] ?? "" } : { problem: `the accepted run ${mark.run} has ${plans.length} PLAN.md files (${mark.files.join(", ") || "no file"}); a story needs exactly one` };
}

/** The problems of one task: a field is missing, or the workflow cannot run it as a task of a story (the rules of the switchboard say that). */
function taskProblems(board: Board, t: Task): string[] {
  const at = `Task ${numberOf(t.n)}:`;
  const missing = (["Workflow", "Text", "Verify"] as const).filter((f) => (t.fields[f] ?? "") === "").map((f) => `${at} has no ${f}`);
  const name = t.fields.Workflow ?? "";
  if (missing.length > 0 || name === "") return missing;
  const flow = board.workflows.get(name);
  if (flow === undefined) return [...missing, `${at} the workflow "${name}" is not a workflow of the switchboard; it has: ${[...board.workflows.keys()].join(", ")}`];
  return [...missing, ...taskWorkflowFaults(board, name).map((f) => `${at} ${f}`)];
}

/** The tasks of the plan as it is in the last accepted commit (AC-12), or the lines that refuse (AC-10). */
function tasksOf(dir: string, board: Board, plan: { last: string; path: string }): { tasks: StoryTask[] } | { problems: string[] } {
  const shown = git(dir, ["show", `${plan.last}:${plan.path}`]);
  if (!shown.ok) return { problems: [`git cannot read ${plan.path} in the last accepted commit ${plan.last.slice(0, 7)} (${shown.stderr.trim()})`] };
  const found = parseTasks(shown.stdout);
  if (found.length === 0) return { problems: [`${plan.path} has no task; each task is a heading "## Task <n>: <what changes>"`] };
  const problems = [...sameNumber(found), ...found.flatMap((t) => taskProblems(board, t))];
  const tasks = found.map((t) => ({ n: numberOf(t.n), title: t.title, workflow: t.fields.Workflow ?? "", criteria: t.fields.Criteria ?? "", text: t.fields.Text ?? "", verify: t.fields.Verify ?? "" }));
  return problems.length > 0 ? { problems } : { tasks };
}

/** The switchboard with its story file, or the lines that refuse. */
function boardOf(dir: string): { board: Board; story: Story } | { problems: string[] } {
  const { board, mistakes } = loadBoard(dir);
  if (board === null) return { problems: mistakes };
  const all = [...mistakes, ...checkRules(board).mistakes];
  if (all.length > 0) return { problems: all };
  return board.story === null ? { problems: ["the switchboard has no story file: add the key \"story\" to switchboard.json and write story.json (agent-stack update names what is missing)"] } : { board, story: board.story };
}

/** AC-11: the accepted files are compared at HEAD on the first call, and at the commit where the first call began on a later one. A first call with `--from` only warns. */
function untilOf(state: StoryState | null, from: string | undefined, last: string): { until: string; warnOnly: boolean } {
  if (state !== null) return { until: state.began, warnOnly: false };
  return from === undefined ? { until: "HEAD", warnOnly: false } : { until: last, warnOnly: true };
}

/** AC-10: a fix run after a red review has no verify, so a step of the workflow `fix` that runs only `task-verify` could never start. */
function fixProblems(board: Board, story: Story): string[] {
  const flow = story.fixes > 0 ? board.workflows.get(story.fix) : undefined;
  if (flow === undefined) return [];
  return onlyVerifySteps(flow, { leaveOut: story.atEnd, task: { verify: "" } }).map(
    (s) => `${board.files.story ?? "story.json"}: the workflow "${story.fix}" (key fix): step "${s.step}" runs only ${TASK_VERIFY}, and a fix run after a red review has no verify, so it could never start; add a command to the step, or set \`fixes\` to 0`,
  );
}

/** The accepted run: its mark, the last accepted commit in full, and the one plan file; or the lines that refuse. */
function acceptedOf(dir: string, id: string): { mark: Mark; last: string; path: string } | { problems: string[] } {
  const read = readMark(dir, id);
  if ("why" in read) return { problems: [read.why] };
  const last = resolveCommit(dir, read.mark.commits.at(-1) ?? "");
  if (last === null) return { problems: [`the last accepted commit of run ${id} is not a commit of this repository; the mark is not usable`] };
  const found = planPathOf(read.mark);
  return "problem" in found ? { problems: [found.problem] } : { mark: read.mark, last, path: found.path };
}

/** On a first call with `--from` the accepted files may differ: one warning names them (AC-11). */
function differWarnings(dir: string, mark: Mark, warnOnly: boolean): string[] {
  const differ = warnOnly ? changedAccepted(dir, mark, "HEAD") : { files: [] };
  return "files" in differ && differ.files.length > 0 ? [`the accepted files differ between the last accepted commit and HEAD: ${differ.files.join(", ")}`] : [];
}

/** All the checks before a run. `state` is the story state when this is not the first call; `from` is the option `--from`. */
export function prepareStory(dir: string, id: string, state: StoryState | null, from: string | undefined): Prepared {
  const loaded = boardOf(dir);
  if ("problems" in loaded) return no(...loaded.problems);
  const accepted = acceptedOf(dir, id);
  if ("problems" in accepted) return no(...accepted.problems);
  const { board, story } = loaded;
  const { mark, last, path } = accepted;
  const at = untilOf(state, from, last);
  const early = [...fixProblems(board, story), ...acceptedProblems(dir, id, loaded, at.until), ...branchProblems(dir, state)];
  if (early.length > 0) return no(...early);
  const got = tasksOf(dir, board, { last, path });
  if ("problems" in got) return no(...got.problems);
  const warnings = differWarnings(dir, mark, at.warnOnly);
  return { ok: true, plan: { board, story, last, planPath: path, specPath: join(dirname(path), "SPEC.md"), tasks: got.tasks, branch: currentBranch(dir) ?? "", warnings } };
}
