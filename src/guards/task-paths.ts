/** The files of a task: the one rule for every place of the runner that lists them. */
import { taskDiffPaths } from "../run/adapters/git/git.js";
import { isMarkPath } from "./acceptance-mark.js";

/** The paths without the acceptance marks: a mark is a human's yes, never work of a run. The one rule for every list of changed files. */
export const workPaths = (paths: string[]): string[] => paths.filter((p) => !isMarkPath(p));

/** The paths changed since `base`, without the acceptance marks. */
export const taskPaths = (dir: string, base: string): string[] => workPaths(taskDiffPaths(dir, base));
