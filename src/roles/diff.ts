/** The work of the task as text for a reader: the changes against the start, then each new file in full. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git, untrackedPaths } from "../run/adapters/git/git.js";
import { ACCEPTED_DIR, isMarkPath } from "../guards/acceptance-mark.js";

const MAX_FILE_CHARS = 20_000;

// A copy of taskDiffText in src/run/flows/task-cycle/review.ts (the runner and its blocks may not import a flow); merge the two when the old driver goes.

export function taskDiff(dir: string, base: string): string {
  // An acceptance mark is a human's yes, not work: it is left out of both parts.
  const tracked = git(dir, ["diff", "--no-renames", base, "--", ".", ":(exclude).claude/tmp", `:(exclude)${ACCEPTED_DIR}`]).stdout.trimEnd();
  const fresh = untrackedPaths(dir).filter((p) => !isMarkPath(p)).map((p) => {
    let body: string;
    try {
      const text = readFileSync(join(dir, p), "utf8");
      body = text.length > MAX_FILE_CHARS ? `${text.slice(0, MAX_FILE_CHARS)}\n(cut at ${MAX_FILE_CHARS} characters; read ${p} for the rest)` : text;
    } catch {
      body = "(unreadable)";
    }
    return `--- new file ${p}\n${body}`;
  });
  return [tracked, ...fresh].filter((s) => s !== "").join("\n\n") || "(empty diff)";
}
