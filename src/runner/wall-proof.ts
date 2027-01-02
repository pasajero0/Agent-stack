/** The wall of one run: opened right after the start checks; a line that says why it cannot open refuses the run. */
import { join } from "node:path";
import { openWall } from "../adapters/process/wall.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import type { Deps, Run } from "./types.js";

/** Opens the wall when `run.wall` is set; gives the line as a refusal reason, or sets `run.wall`. Off: nothing happens. */
export function wallUp(run: Run, deps: Deps): string | null {
  const setting = run.config.wall;
  if (setting === undefined) return null;
  const { projectDir, task } = run.job;
  const opened = openWall({ projectDir, runId: task.id, runsDir: join(projectDir, WORKFLOW_RUNS_DIR), setting, io: deps.wall ?? { secretFolders: [] } });
  if (!opened.ok) return opened.line;
  run.wall = opened.wall;
  return null;
}
