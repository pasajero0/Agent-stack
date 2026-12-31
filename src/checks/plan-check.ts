/**
 * The built-in run name `plan-check`: the PLAN.md that a run wrote, judged by code before a model reads it. It parses the form
 * that the plan-writer prescribes (`## Task <n>: ...` with the fields Workflow, Criteria, Text and Verify) and lists every problem.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { specAcIds } from "./spec-ids.js";
import { allowedList } from "../guards/allow-list.js";
import { FIELDS, numberOf, parseTasks, type Task } from "./plan-parse.js";
import { showProblems } from "./plan-show.js";
import { verifyProblems } from "./plan-verify.js";
import type { WorkflowNames } from "../runner/types.js";
import { isNoCriteria, TASK_VERIFY } from "../switchboard/words.js";
import { taskPaths } from "../guards/task-paths.js";

const PLAN_NAME = "PLAN.md";
const SPEC_NAME = "SPEC.md";

/** The fields of a task that are missing or empty. */
function missingFields(at: string, t: Task): string[] {
  return FIELDS.flatMap((f) => {
    const v = t.fields[f];
    return v === undefined ? [`${at} ${f}: is missing`] : v === "" ? [`${at} ${f}: is empty`] : [];
  });
}

/** Tasks that share one number (Task 02 and Task 2 are one): one line for each number, with the headings as written. */
export function sameNumber(tasks: Task[]): string[] {
  const seen = new Map<string, string[]>();
  for (const t of tasks) seen.set(numberOf(t.n), [...(seen.get(numberOf(t.n)) ?? []), `Task ${t.n}`]);
  return [...seen.entries()].filter(([, heads]) => heads.length > 1).map(([n, heads]) => `Task ${n}: the number ${n} is used by more than one task (${heads.join(", ")}); give each task its own number`);
}

/** A workflow must exist, and must be able to run a task of a story: the reasons come from the switchboard (`faults`), the one place for them. */
function workflowProblems(at: string, workflow: string, names: WorkflowNames): string[] {
  if (workflow === "") return [];
  if (!names.all.includes(workflow)) return [`${at} Workflow "${workflow}" is not a workflow of the switchboard; it has: ${names.all.join(", ")}`];
  const alternatives = names.verifying.length > 0 ? names.verifying.join(", ") : "none";
  return (names.faults[workflow] ?? []).map((f) => `${at} ${f}${f.includes(`does not run ${TASK_VERIFY}`) ? `; use one that does: ${alternatives}` : ""}`);
}

/** The criterion ids a task names, and the problems with them. */
function criteriaProblems(at: string, text: string, ids: string[], writes: boolean): { named: string[]; problems: string[] } {
  if (isNoCriteria(text)) {
    return { named: [], problems: writes ? [`${at} Criteria: none is for a task that writes no code or tests, and this workflow writes code or tests; name the criterion ids that it fulfils`] : [] };
  }
  const named = [...new Set(text.match(/\bAC-\d+\b/g) ?? [])];
  const unknown = named.filter((id) => !ids.includes(id));
  const problems: string[] = [];
  if (text !== "" && named.length === 0) problems.push(`${at} Criteria: names no criterion id; write ids such as ${ids[0] ?? "AC-1"}, or none for a docs task`);
  if (unknown.length > 0) problems.push(`${at} Criteria names ${unknown.join(", ")}, which the spec does not have; the spec has: ${ids.join(", ") || "none"}`);
  return { named, problems };
}

interface TaskResult {
  problems: string[];
  blocked: string[];
  covers: string[];
  /** A task of a workflow that writes no code or tests: it can have no test of a criterion. */
  docs: boolean;
}

function taskProblems(dir: string, t: Task, ctx: { workflows: WorkflowNames; ids: string[]; allowed: string[] }): TaskResult {
  const at = `Task ${t.n}:`;
  const workflow = t.fields.Workflow ?? "";
  const writes = ctx.workflows.writing.includes(workflow);
  const criteria = criteriaProblems(at, t.fields.Criteria ?? "", ctx.ids, writes);
  // A workflow that is missing or runs no task-verify has its own problem; it is no docs task, so it adds no second line.
  const docs = ctx.workflows.verifying.includes(workflow) && !writes;
  const verify = t.fields.Verify ?? "";
  const judged = verify === "" ? { problems: [], blocked: [] } : verifyProblems(dir, verify, ctx.allowed);
  const problems = [
    ...missingFields(at, t),
    ...workflowProblems(at, workflow, ctx.workflows),
    ...criteria.problems,
    ...judged.problems.map((p) => `${at} ${p}`),
  ];
  return { problems, blocked: judged.blocked, covers: criteria.named.filter((id) => ctx.ids.includes(id)), docs };
}

/** The PLAN.md that the run wrote or changed, with a SPEC.md beside it: one path, or the reason there is not exactly one. A stray PLAN.md is no plan. */
function planOf(dir: string, base: string): { path: string } | { problem: string } {
  const found = taskPaths(dir, base).filter((p) => basename(p) === PLAN_NAME && existsSync(join(dir, p)));
  if (found.length === 0) return { problem: `no ${PLAN_NAME} was written or changed by this run; write ${PLAN_NAME} beside the spec` };
  const beside = found.filter((p) => existsSync(join(dir, dirname(p), SPEC_NAME)));
  if (beside.length === 0) return { problem: `${PLAN_NAME} must be beside the ${SPEC_NAME}: ${found.join(", ")} has none` };
  if (beside.length > 1) return { problem: `${beside.length} ${PLAN_NAME} files with a ${SPEC_NAME} were changed by this run (${beside.join(", ")}); a run writes one` };
  return { path: beside[0]! };
}

/** What the check found: `blocked` is a fault of the environment that the writer cannot fix; `problems` are lines for the writer. */
export interface PlanCheck {
  blocked: string[];
  problems: string[];
}

const red = (...problems: string[]): PlanCheck => ({ blocked: [], problems });

/**
 * Every problem of the plan that the run wrote, one line each; none means the plan is good. `workflows` are the names of the
 * workflows of the switchboard. The spec is `SPEC.md` in the folder of the plan. A fault that no plan can fix (the allow list
 * cannot be read, the spec has no criterion id) is `blocked`, not red.
 */
export function planCheck(dir: string, base: string, workflows: WorkflowNames): PlanCheck {
  const plan = planOf(dir, base);
  if ("problem" in plan) return red(plan.problem);
  const ids = specAcIds(readFileSync(join(dir, dirname(plan.path), SPEC_NAME), "utf8"));
  if (ids.length === 0) return { blocked: [`${SPEC_NAME} beside ${plan.path} has no criterion id (a line "- **AC-1:** ..."); a human fixes the spec`], problems: [] };
  const list = allowedList(dir);
  if (list.kind === "failed") return { blocked: [`the allow list cannot be read: ${list.why}`], problems: [] };
  const text = readFileSync(join(dir, plan.path), "utf8");
  const tasks = parseTasks(text);
  if (tasks.length === 0) return red(`${plan.path} has no task; each task is a heading "## Task <n>: <what changes>" with the fields Workflow:, Criteria:, Text: and Verify:`);
  const results = tasks.map((t) => taskProblems(dir, t, { workflows, ids, allowed: list.entries }));
  const covered = new Set(results.flatMap((r) => r.covers));
  const tested = new Set(results.filter((r) => !r.docs).flatMap((r) => r.covers));
  const lost = ids.filter((id) => !covered.has(id)).map((id) => `Criterion ${id} of the spec is in no task`);
  const untestable = ids.filter((id) => covered.has(id) && !tested.has(id)).map((id) => {
    const by = tasks.filter((_, i) => results[i]!.covers.includes(id)).map((t) => `Task ${t.n}`).join(", ");
    return `Criterion ${id} is named only by ${by}, which writes no code or tests, so no test of it can exist; name it in a task that writes code and tests, and put what a document must say in a docs task with Criteria: none; if it is about the text of a document, answer BLOCKED: a human moves it to ## Documents of the spec`;
  });
  const show = workflows.showing === true ? showProblems(dir, text, list.entries) : { problems: [], blocked: [] };
  return { blocked: [...results.flatMap((r) => r.blocked), ...show.blocked], problems: [...sameNumber(tasks), ...results.flatMap((r) => r.problems), ...lost, ...untestable, ...show.problems] };
}
