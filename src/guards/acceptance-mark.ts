/** The acceptance mark of a run (`.agents/accepted/<run-id>.json`, written only by `agent-stack accept`) and the checks of a gated start against it. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dirtyPaths, git } from "../adapters/git/git.js";
import { isRunId } from "../shared/run-id.js";
import { isTexts } from "../shared/is-texts.js";
import type { YesBy } from "../shared/yes-by.js";
import { isRecord } from "../utils/is-record.js";
import { shown } from "../utils/shown.js";

export const ACCEPTED_DIR = ".agents/accepted";

/** What a human accepted: the run, its workflow, the commits it made and the files they changed. */
export interface Mark {
  run: string;
  workflow: string;
  commits: string[];
  files: string[];
  time: string;
  /** How the yes came: in the popup of Claude Code, or at a terminal. A mark from before 0.7.4 has none. */
  by?: YesBy;
}

/** A path of git (from the root) inside the folder of the marks: a mark is never a change of the work tree. */
export const isMarkPath = (path: string): boolean => path.startsWith(`${ACCEPTED_DIR}/`);

/** The files of the work tree that are not committed, without the marks of `.agents/accepted/`: the one filter of start, the end of a run and a story. */
export const uncommittedFiles = (dir: string): string[] => dirtyPaths(dir).filter((p) => !isMarkPath(p));

export const markPath = (dir: string, id: string): string => join(dir, ACCEPTED_DIR, `${id}.json`);

/** A path as a literal git pathspec (`[` and `*` are not globs). */
const literal = (path: string): string => `:(literal)${path}`;

/** A commit is hex only, so that a mark cannot put an option into a git command. */
const isSha = (v: string): boolean => /^[0-9a-f]{7,64}$/.test(v);

/** The full sha of a commit that exists, or null: a word that is not hex, or no commit, is never given to another git command. */
export function resolveCommit(dir: string, c: string): string | null {
  if (!isSha(c)) return null;
  const r = git(dir, ["rev-parse", "--verify", "--end-of-options", `${c}^{commit}`]);
  return r.ok ? r.stdout.trim() : null;
}

/** The shape of a mark of the run `id`; each commit is hex, so a forged mark cannot put an option into a git command. */
function isMark(data: unknown, id: string): data is Mark {
  if (!isRecord(data) || data.run !== id) return false;
  const { commits, files } = data;
  return typeof data.workflow === "string" && typeof data.time === "string" && isTexts(files) && isTexts(commits) && commits.length > 0 && commits.every(isSha);
}

/** The mark of the run `id`, or why it cannot be used. */
export function readMark(dir: string, id: string): { mark: Mark } | { why: string } {
  const path = markPath(dir, id);
  if (!existsSync(path)) return { why: `run ${id} is not accepted: ${ACCEPTED_DIR}/${id}.json is missing; the human runs: agent-stack accept ${id} or, in the operator chat, agent-stack accept ${id} --popup` };
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    return { why: `the mark ${ACCEPTED_DIR}/${id}.json cannot be read (${e instanceof Error ? e.message : String(e)}); the human accepts the run again` };
  }
  if (!isMark(data, id)) return { why: `the mark ${ACCEPTED_DIR}/${id}.json is not a mark of run ${id}; it is written only by agent-stack accept` };
  return { mark: data };
}

/** `until` comes from a state file that a role can write: only HEAD or a real commit reaches git; else null. */
const commitOf = (dir: string, until: string): string | null => (until === "HEAD" ? "HEAD" : resolveCommit(dir, until));

/** Where a commit stands: `ok` when it is a commit of this repository in the history of HEAD, `unknown` when it is no commit here, `outside` when HEAD has not got it. */
export function commitInHistory(dir: string, c: string): "ok" | "unknown" | "outside" {
  const full = resolveCommit(dir, c);
  if (full === null) return "unknown";
  return git(dir, ["merge-base", "--is-ancestor", full, "HEAD"]).ok ? "ok" : "outside";
}

/** The accepted files that differ between the last accepted commit and `until` (HEAD, or a commit); or why git cannot say. */
export function changedAccepted(dir: string, mark: Mark, until: string): { files: string[] } | { why: string } {
  const last = mark.commits.at(-1) ?? "";
  if (mark.files.length === 0) return { files: [] };
  const full = commitOf(dir, until);
  if (full === null) return { why: `the base ${until.slice(0, 40)} of the run is not a commit of this repository; the accepted result of run ${mark.run} cannot be compared` };
  // `-z`: a name with a non-ASCII byte or a quote is not C-quoted; `lit`: a name with `[` or `*` is a path, not a glob.
  const diff = git(dir, ["diff", "--name-only", "--no-renames", "-z", last, full, "--", ...mark.files.map(literal)]);
  if (!diff.ok) return { why: `git could not compare the accepted files of run ${mark.run} with HEAD (${diff.stderr.trim()})` };
  return { files: diff.stdout.split("\0").filter((l) => l !== "") };
}

/** Why the accepted result is no longer what the human saw; null when HEAD has every commit and the files are the same at `until`. */
function changedAfter(dir: string, mark: Mark, until: string): string | null {
  for (const c of mark.commits) {
    const where = commitInHistory(dir, c);
    if (where === "unknown") return `the accepted commit ${c.slice(0, 7)} of run ${mark.run} is not a commit of this repository; the mark is not usable`;
    if (where === "outside") return `the accepted commit ${c.slice(0, 7)} of run ${mark.run} is not in the history of HEAD; check out the branch it was made on`;
  }
  const last = mark.commits.at(-1) ?? "";
  const changed = changedAccepted(dir, mark, until);
  if ("why" in changed) return changed.why;
  return changed.files.length === 0 ? null : `the accepted result of run ${mark.run} changed after the yes: ${changed.files.join(", ")} differ between ${last.slice(0, 7)} and ${until === "HEAD" ? "HEAD" : until.slice(0, 7)}; accept a new run, or restore the files`;
}

/** The line that tells the task what it builds on. */
export const acceptedLine = (mark: Mark): string => `Accepted input (run ${mark.run}, workflow ${mark.workflow}, accepted by ${mark.by === "operator" ? "the operator" : "a human"}): ${mark.files.map(shown).join(", ")}.`;

/** What the start was given for the gate: `run` is `--after`; `until` is the commit the accepted files are compared at (HEAD when absent). */
export interface Given {
  run: string | undefined;
  until?: string;
  /** Who waits for the run, in the words of the refusal; the workflow of the gate when absent. A story says `the story (story.json)`. */
  subject?: string;
}

export type GateCheck = { problems: string[] } | { mark: Mark | null };

/**
 * The gate of a start. `after` is the list of the gate of the workflow (undefined: no gate); `given` is the run id of `--after`.
 * Nothing is written. `mark` is the accepted run when the start may go on, and null when the workflow has no gate.
 * `until`: the commit the accepted files are compared at; a resume gives the base of the run, because the commits of the run itself
 * may touch an accepted file. A first start compares at HEAD, which is its base.
 */
export function gateCheck(dir: string, workflow: string, after: string[] | undefined, asked: Given): GateCheck {
  const { run: given, until = "HEAD", subject = `the workflow "${workflow}"` } = asked;
  if (after === undefined) {
    return given === undefined ? { mark: null } : { problems: [`--after is given, but the workflow "${workflow}" has no gate; leave out --after`] };
  }
  if (given === undefined) {
    return { problems: [`the workflow "${workflow}" starts only after a human accepted a run of: ${after.join(", ")}; the human runs agent-stack accept <run-id> in their own terminal or, in the operator chat, agent-stack accept <run-id> --popup, then start with --after <run-id>`] };
  }
  if (!isRunId(given)) return { problems: [`--after "${given}" is not a run id of the form r-<yyyymmdd>-<hhmmss>`] };
  const read = readMark(dir, given);
  if ("why" in read) return { problems: [read.why] };
  if (!after.includes(read.mark.workflow)) {
    return { problems: [`run ${given} is a run of "${read.mark.workflow}"; ${subject} waits for a run of: ${after.join(", ")}`] };
  }
  const changed = changedAfter(dir, read.mark, until);
  return changed === null ? { mark: read.mark } : { problems: [changed] };
}
