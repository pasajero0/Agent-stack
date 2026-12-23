/** What git says for "To undo" of the story report: the commits of `<began>..HEAD` with the run of each, and why the range may be unusable. Never throws. */
import { git } from "../adapters/git/git.js";
import { commitInHistory } from "../guards/acceptance-mark.js";
import { isRunId } from "../shared/run-id.js";
import type { UndoCommit } from "./story-report-types.js";

/** A commit that a run made, and the label of that run. */
export interface Made {
  sha: string;
  label: string;
}

const SHA = /^[0-9a-f]{7,64}$/i;

/** Starts each record, so a subject or a trailer with a line break never splits one. */
const RECORD = "\x1e";

/** The sha, the subject and the values of the trailer `Run` of a commit; the last field is empty when there is none. */
const FORMAT = `--format=${RECORD}%H%x09%s%x09%(trailers:key=Run,valueonly,unfold,separator=%x20)`;

/** The label of a commit that no run of the story made: a run outside the story that the trailer `Run: <run-id>` names, else `by hand`. */
function strangerLabel(trailer: string, story: string[]): string {
  const id = trailer.trim().split(/\s+/).at(-1) ?? "";
  return isRunId(id) && !story.includes(id) ? `run ${id}, not of this story` : "by hand";
}

/** The records of `git log` with the format above, as commits with the label of the run that made each. */
function parsed(out: string, made: Made[], story: string[]): UndoCommit[] {
  return out.split(RECORD).filter((r) => r.trim() !== "").map((r) => {
    const [sha = "", ...rest] = r.replace(/\r?\n+$/, "").split("\t");
    const trailer = rest.length > 1 ? (rest.pop() ?? "") : "";
    const run = made.find((m) => sha.startsWith(m.sha) || m.sha.startsWith(sha));
    return { sha, subject: rest.join("\t"), label: run?.label ?? strangerLabel(trailer, story) };
  });
}

/** Why there is no command for the whole story; null when `<began>..HEAD` is a plain range. */
function rangeProblem(dir: string, began: string): string | null {
  const where = SHA.test(began) ? commitInHistory(dir, began) : "unknown";
  const short = began.slice(0, 7);
  if (where === "unknown") return `the start commit ${short} is not a commit of this repository`;
  if (where === "outside") return `the start commit ${short} is not in the history of HEAD`;
  const merges = git(dir, ["rev-list", "--merges", `${began}..HEAD`]);
  if (!merges.ok) return `git cannot list the range ${short}..HEAD (${merges.stderr.trim()})`;
  return merges.stdout.trim() === "" ? null : `the range ${short}..HEAD has a merge commit`;
}

/** The commits of the story, newest first: the whole range, or only the commits of the runs that are in the history of HEAD. `story` holds the ids of all runs of the story. */
export function storyCommits(dir: string, began: string, made: Made[], story: string[]): { noCommand: string | null; commits: UndoCommit[]; failed: string | null } {
  const noCommand = rangeProblem(dir, began);
  const own = [...new Set(made.map((m) => m.sha))].filter((s) => SHA.test(s) && commitInHistory(dir, s) === "ok");
  if (noCommand !== null && own.length === 0) return { noCommand, commits: [], failed: null };
  const r = noCommand === null ? git(dir, ["log", FORMAT, `${began}..HEAD`]) : git(dir, ["log", "--no-walk=sorted", FORMAT, ...own, "--"]);
  if (!r.ok) return { noCommand, commits: [], failed: `git cannot list the commits of the story (${r.stderr.trim()})` };
  return { noCommand, commits: parsed(r.stdout, made, story), failed: null };
}
