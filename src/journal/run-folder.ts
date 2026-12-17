/** The folder of the runs of the runner, and the folder of one run. */
import { join } from "node:path";

/** The one place the folder of the runs of the runner is named; the hooks read the same path. */
export const WORKFLOW_RUNS_DIR = join(".claude", "tmp", "workflow-runs");

/** The folder of the run `id`, in the project `dir`. */
export const runFolder = (dir: string, id: string): string => join(dir, WORKFLOW_RUNS_DIR, id);
