/** The work of the task as text for a reader: the changes against the start, then each new file in full. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git, untrackedPaths } from "../../run/adapters/git/git.js";

const MAX_FILE_CHARS = 20_000;

// A copy of taskDiffText in src/run/flows/task-cycle/review.ts (src/line may not import a flow); merge the two when the old driver goes.

export function taskDiff(dir: string, base: string): string {
  const tracked = git(dir, ["diff", "--no-renames", base, "--", ".", ":(exclude).claude/tmp"]).stdout.trimEnd();
  const fresh = untrackedPaths(dir).map((p) => {
    let body: string;
    try {
      body = readFileSync(join(dir, p), "utf8").slice(0, MAX_FILE_CHARS);
    } catch {
      body = "(unreadable)";
    }
    return `--- new file ${p}\n${body}`;
  });
  return [tracked, ...fresh].filter((s) => s !== "").join("\n\n") || "(empty diff)";
}
