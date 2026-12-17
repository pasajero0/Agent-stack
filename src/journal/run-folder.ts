/** The folder of the runs of the line, and the folder of one run. */
import { join } from "node:path";

/** The one place the folder of the runs of the line is named; the hooks read the same path. */
export const LINE_RUNS_DIR = join(".claude", "tmp", "line-runs");

/** The folder of the run `id`, in the project `dir`. */
export const runFolder = (dir: string, id: string): string => join(dir, LINE_RUNS_DIR, id);
