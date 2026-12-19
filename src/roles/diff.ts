/** The work of the task as text for a reader: the changes against the start, then each new file in full. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git, untrackedPaths } from "../run/adapters/git/git.js";
import { ACCEPTED_DIR, isMarkPath } from "../guards/acceptance-mark.js";

const MAX_FILE_CHARS = 20_000;
/** The most characters of a diff from a review base; a longer one is cut at a file border. */
const REVIEW_DIFF_LIMIT = 400_000;
/** The most file names in the note of the left-out files. */
const NAMED_FILES = 100;

/** One file: its text, and its name (a tracked file is named only when the diff is cut). */
interface Part {
  text: string;
  name: string | null;
}

// Started as a copy of taskDiffText in src/run/flows/task-cycle/review.ts (the runner and its blocks may not import a flow). It is no copy now: it keeps a whole new file up to MAX_FILE_CHARS with a note when cut, leaves out acceptance marks, and cuts a diff from a review base at a file border (AC-8). Do not merge the two without those.

function newFile(dir: string, p: string): Part {
  let body: string;
  try {
    const text = readFileSync(join(dir, p), "utf8");
    body = text.length > MAX_FILE_CHARS ? `${text.slice(0, MAX_FILE_CHARS)}\n(cut at ${MAX_FILE_CHARS} characters; read ${p} for the rest)` : text;
  } catch {
    body = "(unreadable)";
  }
  return { text: `--- new file ${p}\n${body}`, name: p };
}

/** What git was asked for, the same for the diff and for the names of its files. */
const spec = (base: string): string[] => [base, "--", ".", ":(exclude).claude/tmp", `:(exclude)${ACCEPTED_DIR}`];

/** The tracked parts as git wrote them (each ends with its own line end), then each new file after an empty line. */
const joined = (tracked: Part[], fresh: Part[]): string =>
  [tracked.map((p) => p.text).join("").trimEnd(), ...fresh.map((p) => p.text)].filter((s) => s !== "").join("\n\n");

/** The names of the tracked files in the order of the diff, as they are on the disk (`-z` never quotes a name). */
function trackedNames(dir: string, base: string, tracked: Part[]): string[] {
  const names = git(dir, ["diff", "--no-renames", "--name-only", "-z", ...spec(base)]).stdout.split("\0").filter((n) => n !== "");
  return names.length === tracked.length ? names : tracked.map((p) => p.text.split("\n")[0] ?? "");
}

/** The files that fit, in order; one that does not fit is left out and a later, smaller one may still fit. The note names the others. */
function cut(dir: string, base: string, tracked: Part[], fresh: Part[]): string {
  trackedNames(dir, base, tracked).forEach((name, i) => (tracked[i]!.name = name));
  const named = [...tracked, ...fresh];
  let used = 0;
  const kept = named.filter((p) => (used + p.text.length + 2 <= REVIEW_DIFF_LIMIT ? ((used += p.text.length + 2), true) : false));
  const left = named.filter((p) => !kept.includes(p)).map((p) => p.name);
  const shown = left.slice(0, NAMED_FILES).join(", ") + (left.length > NAMED_FILES ? ` and ${left.length - NAMED_FILES} more` : "");
  const note = `(the diff is over ${REVIEW_DIFF_LIMIT} characters, so these files are left out; open and read each one yourself: ${shown})`;
  return [joined(kept.filter((p) => !fresh.includes(p)), kept.filter((p) => fresh.includes(p))), note].filter((s) => s !== "").join("\n\n");
}

/** `fromReviewBase`: the base is a review base, and the diff is cut at a file border when it is over the limit. */
export function taskDiff(dir: string, base: string, fromReviewBase = false): string {
  // An acceptance mark is a human's yes, not work: it is left out of both parts.
  const text = git(dir, ["diff", "--no-renames", ...spec(base)]).stdout.trimEnd();
  const tracked = text.split(/^(?=diff --git )/m).filter((t) => t !== "").map((t): Part => ({ text: t, name: null }));
  const fresh = untrackedPaths(dir).filter((p) => !isMarkPath(p)).map((p) => newFile(dir, p));
  const whole = joined(tracked, fresh);
  return fromReviewBase && whole.length > REVIEW_DIFF_LIMIT ? cut(dir, base, tracked, fresh) : whole || "(empty diff)";
}
