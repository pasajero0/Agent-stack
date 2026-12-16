/** The files of a task: the one rule for every place of the line that lists them. */
import { taskDiffPaths } from "../../run/adapters/git/git.js";
import { isMarkPath } from "./acceptance-mark.js";

/** The paths changed since `base`, without the acceptance marks: a mark is a human's yes, never work of a run. */
export const taskPaths = (dir: string, base: string): string[] => taskDiffPaths(dir, base).filter((p) => !isMarkPath(p));
