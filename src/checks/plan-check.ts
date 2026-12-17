/**
 * The built-in run name `plan-check`: the PLAN.md that a run wrote, judged by code before a model reads it. It parses the form
 * that the plan-writer prescribes (`## Task <n>: ...` with the fields Pipeline, Criteria, Text and Verify) and lists every problem.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { specAcIds } from "../run/adapters/run/plan-file.js";
import { allowedList } from "../run/core/config/allow-list.js";
import { parseTasks, type Task } from "./plan-parse.js";
import { verifyProblems } from "./plan-verify.js";
import type { WorkflowNames } from "../runner/types.js";
import { taskPaths } from "../guards/task-paths.js";

const PLAN_NAME = "PLAN.md";
const SPEC_NAME = "SPEC.md";

/** The fields of a task that are missing or empty. */
function missingFields(at: string, t: Task): string[] {
  return (["Pipeline", "Criteria", "Verify"] as const).flatMap((f) => {
    const v = t.fields[f];
    return v === undefined ? [`${at} ${f}: is missing`] : v === "" ? [`${at} ${f}: is empty`] : [];
  });
}

/** A pipeline must exist, and must run task-verify: else the Verify of the task would never run. */
function workflowProblems(at: string, pipeline: string, names: WorkflowNames): string[] {
  if (pipeline === "") return [];
  if (!names.all.includes(pipeline)) return [`${at} Pipeline "${pipeline}" is not a pipeline of the switchboard; it has: ${names.all.join(", ")}`];
  if (!names.verifying.includes(pipeline)) return [`${at} Pipeline "${pipeline}" does not run task-verify, so its Verify would never run; use one that does: ${names.verifying.join(", ") || "none"}`];
  return [];
}

/** The criterion ids a task names, and the problems with them. */
function criteriaProblems(at: string, text: string, ids: string[]): { named: string[]; problems: string[] } {
  const named = [...new Set(text.match(/\bAC-\d+\b/g) ?? [])];
  const unknown = named.filter((id) => !ids.includes(id));
  const problems: string[] = [];
  if (text !== "" && named.length === 0) problems.push(`${at} Criteria: names no criterion id; write ids such as ${ids[0] ?? "AC-1"}`);
  if (unknown.length > 0) problems.push(`${at} Criteria names ${unknown.join(", ")}, which the spec does not have; the spec has: ${ids.join(", ") || "none"}`);
  return { named, problems };
}

interface TaskResult {
  problems: string[];
  blocked: string[];
  covers: string[];
}

function taskProblems(dir: string, t: Task, ctx: { pipelines: WorkflowNames; ids: string[]; allowed: string[] }): TaskResult {
  const at = `Task ${t.n}:`;
  const pipeline = t.fields.Pipeline ?? "";
  const criteria = criteriaProblems(at, t.fields.Criteria ?? "", ctx.ids);
  const verify = t.fields.Verify ?? "";
  const judged = verify === "" ? { problems: [], blocked: [] } : verifyProblems(dir, verify, ctx.allowed);
  const problems = [
    ...missingFields(at, t),
    ...workflowProblems(at, pipeline, ctx.pipelines),
    ...criteria.problems,
    ...judged.problems.map((p) => `${at} ${p}`),
  ];
  return { problems, blocked: judged.blocked, covers: criteria.named.filter((id) => ctx.ids.includes(id)) };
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
 * Every problem of the plan that the run wrote, one line each; none means the plan is good. `pipelines` are the names of the
 * pipelines of the switchboard. The spec is `SPEC.md` in the folder of the plan. A fault that no plan can fix (the allow list
 * cannot be read, the spec has no criterion id) is `blocked`, not red.
 */
export function planCheck(dir: string, base: string, pipelines: WorkflowNames): PlanCheck {
  const plan = planOf(dir, base);
  if ("problem" in plan) return red(plan.problem);
  const ids = specAcIds(readFileSync(join(dir, dirname(plan.path), SPEC_NAME), "utf8"));
  if (ids.length === 0) return { blocked: [`${SPEC_NAME} beside ${plan.path} has no criterion id (a line "- **AC-1:** ..."); a human fixes the spec`], problems: [] };
  const list = allowedList(dir);
  if (list.kind === "failed") return { blocked: [`the allow list cannot be read: ${list.why}`], problems: [] };
  const tasks = parseTasks(readFileSync(join(dir, plan.path), "utf8"));
  if (tasks.length === 0) return red(`${plan.path} has no task; each task is a heading "## Task <n>: <what changes>" with the fields Pipeline:, Criteria:, Text: and Verify:`);
  const results = tasks.map((t) => taskProblems(dir, t, { pipelines, ids, allowed: list.entries }));
  const covered = new Set(results.flatMap((r) => r.covers));
  const lost = ids.filter((id) => !covered.has(id)).map((id) => `Criterion ${id} of the spec is in no task`);
  return { blocked: results.flatMap((r) => r.blocked), problems: [...results.flatMap((r) => r.problems), ...lost] };
}
