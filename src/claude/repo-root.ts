/** Is the folder the root of its git repository? `generate` and `init` in a sub-folder make a harness that `start` refuses. */
import { realpathSync } from "node:fs";
import { log } from "../utils/logger.js";
import { run } from "../utils/shell.js";

/** Prints the warning of `notRootWarning`, when there is one. */
export async function warnNotRoot(dir: string): Promise<void> {
  const text = await notRootWarning(dir);
  if (text !== null) log.warn(text);
}

/** One warning line when `dir` is inside a git repository but is not its root; null at the root, outside any repository, or without git. */
async function notRootWarning(dir: string): Promise<string | null> {
  const r = await run("git", ["rev-parse", "--show-toplevel"], { cwd: dir }).catch(() => null);
  if (r === null || r.exitCode !== 0 || r.stdout.trim() === "") return null;
  const top = r.stdout.trim();
  try {
    if (realpathSync(top) === realpathSync(dir)) return null;
  } catch {
    return null;
  }
  return `${dir} is not the root of the repository (the root is ${top}). \`agent-stack start\` refuses a harness here: run generate or init in the root of the repository.`;
}
