/** Where a story's plan file is. In the driver core: the step machine writes it, the reports read it (ADR 0011). */
import { existsSync } from "node:fs";
import { join } from "node:path";

export const stageTmp = (stage: string): string => `.claude/tmp/${stage}`;
/** The name of a story's plan file in the stage's tmp folder. */
export const PLAN_FILE = "subtasks.json";
/** The name until 0.6.9 (ADR 0015): read when the stage has no PLAN_FILE, and never renamed. */
export const OLD_PLAN_FILE = "tasks.json";
/** Where a new plan is written. */
export const newPlanPath = (dir: string, stage: string): string => join(dir, stageTmp(stage), PLAN_FILE);
/** The stage's plan on disk: PLAN_FILE, else the old file; with neither, the path of PLAN_FILE. */
export function planPath(dir: string, stage: string): string {
  const file = newPlanPath(dir, stage);
  const old = join(dir, stageTmp(stage), OLD_PLAN_FILE);
  return !existsSync(file) && existsSync(old) ? old : file;
}
