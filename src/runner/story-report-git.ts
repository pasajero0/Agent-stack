/** What git says for "To undo" of the story report: the commits of `<began>..HEAD` with the run of each, and why the range may be unusable. Never throws. */
import { git, headSha } from "../adapters/git/git.js";
import { commitInHistory } from "../guards/acceptance-mark.js";
import { isRunId } from "../shared/run-id.js";
import type { UndoCommit } from "./story-report-types.js";

/** A commit that a run made, and the label of that run. */
export interface Made {
  sha: string;
  label: string;
}

const SHA = /^[0-9a-f]{7,64}$/i;

/** The sha, the subject and the values of the trailer `Run` of a commit; the last field is empty when there is none. With `-z` git ends each record with NUL. */
const FORMAT = "--format=%H%x09%s%x09%(trailers:key=Run,valueonly,unfold,separator=%x20)";

/** A record is a commit only when it starts with a full sha. */
const STARTS_WITH_SHA = /^(?:[0-9a-f]{64}|[0-9a-f]{40})(?![0-9a-f])/i;

/** The labels of the runs by id, and the ids of the plan run and the spec run: a trailer of these gives `by hand`. */
export interface Labels {
  byId: Record<string, string>;
  byHand: string[];
}

/** The label of a commit that no run of the story made: the run of the trailer `Run: <run-id>`, else `by hand`. */
function strangerLabel(trailer: string, labels: Labels): string {
  const id = trailer.trim().split(/\s+/).at(-1) ?? "";
  if (!isRunId(id) || labels.byHand.includes(id)) return "by hand";
  return Object.hasOwn(labels.byId, id) ? (labels.byId[id] ?? "by hand") : `run ${id}, not of this story`;
}

/** The records of `git log` with the format above, as commits with the label of the run that made each. */
function parsed(out: string, made: Made[], labels: Labels): UndoCommit[] {
  return out.split("\0").filter((r) => STARTS_WITH_SHA.test(r)).map((r) => {
    const [sha = "", ...rest] = r.replace(/\r?\n+$/, "").split("\t");
    const trailer = rest.length > 1 ? (rest.pop() ?? "") : "";
    const run = made.find((m) => sha.startsWith(m.sha) || m.sha.startsWith(sha));
    return { sha, subject: rest.join("\t"), label: run?.label ?? strangerLabel(trailer, labels) };
  });
}

/** Why there is no command for the whole story; null when `<began>..HEAD` is a plain range. */
function rangeProblem(dir: string, began: string, head: string): string | null {
  const where = SHA.test(began) ? commitInHistory(dir, began) : "unknown";
  const short = began.slice(0, 7);
  if (where === "unknown") return `the start commit ${short} is not a commit of this repository`;
  if (where === "outside") return `the start commit ${short} is not in the history of HEAD`;
  const merges = git(dir, ["rev-list", "--merges", `${began}..${head}`]);
  if (!merges.ok) return `git cannot list the range ${short}..HEAD (${merges.stderr.trim()})`;
  return merges.stdout.trim() === "" ? null : `the range ${short}..HEAD has a merge commit`;
}

/** The commits of the story, newest first: the whole range, or only the commits of the runs that are in the history of HEAD. `labels` holds the label of each run of the story. */
export function storyCommits(dir: string, began: string, made: Made[], labels: Labels): { noCommand: string | null; commits: UndoCommit[]; failed: string | null; head: string } {
  let head: string;
  try {
    head = headSha(dir);
  } catch (e) {
    return { noCommand: null, commits: [], failed: `git cannot read HEAD (${(e instanceof Error ? e.message : String(e)).trim()})`, head: "" };
  }
  const noCommand = rangeProblem(dir, began, head);
  const own = [...new Set(made.map((m) => m.sha))].filter((s) => SHA.test(s) && commitInHistory(dir, s) === "ok");
  if (noCommand !== null && own.length === 0) return { noCommand, commits: [], failed: null, head };
  const r = noCommand === null ? git(dir, ["log", "--no-show-signature", "-z", FORMAT, `${began}..${head}`]) : git(dir, ["log", "--no-show-signature", "-z", "--no-walk=sorted", FORMAT, ...own, "--"]);
  if (!r.ok) return { noCommand, commits: [], failed: `git cannot list the commits of the story (${r.stderr.trim()})`, head };
  return { noCommand, commits: parsed(r.stdout, made, labels), failed: null, head };
}
