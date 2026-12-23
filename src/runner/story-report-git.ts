/** What git says for "To undo" of the story report: the commits of `<began>..HEAD` with the run of each, and why the range may be unusable. Never throws. */
import { git } from "../adapters/git/git.js";
import { commitInHistory } from "../guards/acceptance-mark.js";
import type { UndoCommit } from "./story-report-types.js";

/** A commit that a run made, and the label of that run. */
export interface Made {
  sha: string;
  label: string;
}

const SHA = /^[0-9a-f]{7,64}$/i;

/** The lines of `git log --format=%H<TAB>%s`, as commits with the label of the run that made each (`by hand` when none did). */
function parsed(out: string, made: Made[]): UndoCommit[] {
  return out.split(/\r?\n/).filter((l) => l !== "").map((l) => {
    const [sha = "", ...rest] = l.split("\t");
    const run = made.find((m) => sha.startsWith(m.sha) || m.sha.startsWith(sha));
    return { sha, subject: rest.join("\t"), label: run?.label ?? "by hand" };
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

/** The commits of the story, newest first: the whole range, or only the commits of the runs that are in the history of HEAD. */
export function storyCommits(dir: string, began: string, made: Made[]): { noCommand: string | null; commits: UndoCommit[]; failed: string | null } {
  const noCommand = rangeProblem(dir, began);
  const format = "--format=%H%x09%s";
  const own = [...new Set(made.map((m) => m.sha))].filter((s) => SHA.test(s) && commitInHistory(dir, s) === "ok");
  if (noCommand !== null && own.length === 0) return { noCommand, commits: [], failed: null };
  const r = noCommand === null ? git(dir, ["log", format, `${began}..HEAD`]) : git(dir, ["log", "--no-walk=sorted", format, ...own, "--"]);
  if (!r.ok) return { noCommand, commits: [], failed: `git cannot list the commits of the story (${r.stderr.trim()})` };
  return { noCommand, commits: parsed(r.stdout, made), failed: null };
}
