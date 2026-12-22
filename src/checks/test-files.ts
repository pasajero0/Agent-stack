/** Q1: the changed files of a step, and a file command split to the length the allow list takes. */
import { statSync } from "node:fs";
import { join } from "node:path";
import { taskDiffPaths } from "../adapters/git/git.js";

/**
 * Defect 149: the commands `build(files)` split so that each is at most `limit` characters (the allow list refuses a
 * longer one), every file in exactly one command, in order. One file whose own command is over the limit stays one
 * command. "" from `build` for all files (no command) gives no command.
 */
export function splitFileCommand(build: (files: string[]) => string, files: string[], limit = 3500): string[] {
  const whole = build(files);
  if (whole === "") return [];
  if (whole.length <= limit) return [whole];
  const out: string[] = [];
  let current: string[] = [];
  for (const f of files) {
    if (current.length > 0 && build([...current, f]).length > limit) {
      out.push(build(current));
      current = [];
    }
    current.push(f);
  }
  if (current.length > 0) out.push(build(current));
  return out;
}

/** Q1: the files changed since `base` (tracked or untracked) that still exist as files. */
export function changedFiles(dir: string, base: string | null): string[] {
  if (base === null) return [];
  return taskDiffPaths(dir, base).filter((p) => {
    try {
      return statSync(join(dir, p)).isFile();
    } catch {
      return false;
    }
  });
}
