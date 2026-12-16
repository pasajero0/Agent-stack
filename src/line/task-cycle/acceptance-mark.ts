/** The acceptance mark of a run (`.agents/accepted/<run-id>.json`, written only by `agent-stack accept`) and the checks of a gated start against it. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../../run/adapters/git/git.js";
import { isRunId } from "../../run/core/run-file/store.js";
import { isRecord } from "../../utils/is-record.js";

export const ACCEPTED_DIR = ".agents/accepted";

/** What a human accepted: the run, its pipeline, the commits it made and the files they changed. */
export interface Mark {
  run: string;
  pipeline: string;
  commits: string[];
  files: string[];
  time: string;
}

/** A path of git (from the root) inside the folder of the marks: a mark is never a change of the work tree. */
export const isMarkPath = (path: string): boolean => path.startsWith(`${ACCEPTED_DIR}/`);

export const markPath = (dir: string, id: string): string => join(dir, ACCEPTED_DIR, `${id}.json`);

/** A path as a literal git pathspec (`[` and `*` are not globs). The same rule as `lit` in src/run/adapters/git/git.ts; the two merge when the old driver goes. */
const literal = (path: string): string => `:(literal)${path}`;

const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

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
  return typeof data.pipeline === "string" && typeof data.time === "string" && isTexts(files) && isTexts(commits) && commits.length > 0 && commits.every(isSha);
}

/** The mark of the run `id`, or why it cannot be used. */
export function readMark(dir: string, id: string): { mark: Mark } | { why: string } {
  const path = markPath(dir, id);
  if (!existsSync(path)) return { why: `run ${id} is not accepted: ${ACCEPTED_DIR}/${id}.json is missing; the human runs: agent-stack accept ${id}` };
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    return { why: `the mark ${ACCEPTED_DIR}/${id}.json cannot be read (${e instanceof Error ? e.message : String(e)}); the human accepts the run again` };
  }
  if (!isMark(data, id)) return { why: `the mark ${ACCEPTED_DIR}/${id}.json is not a mark of run ${id}; it is written only by agent-stack accept` };
  return { mark: data };
}

/** Why the accepted result is no longer what the human saw; null when HEAD has every commit and the files are the same. */
function changedAfter(dir: string, mark: Mark): string | null {
  for (const c of mark.commits) {
    const full = resolveCommit(dir, c);
    if (full === null) return `the accepted commit ${c.slice(0, 7)} of run ${mark.run} is not a commit of this repository; the mark is not usable`;
    if (!git(dir, ["merge-base", "--is-ancestor", full, "HEAD"]).ok) {
      return `the accepted commit ${c.slice(0, 7)} of run ${mark.run} is not in the history of HEAD; check out the branch it was made on`;
    }
  }
  const last = mark.commits.at(-1) ?? "";
  if (mark.files.length === 0) return null;
  // `-z`: a name with a non-ASCII byte or a quote is not C-quoted; `lit`: a name with `[` or `*` is a path, not a glob.
  const diff = git(dir, ["diff", "--name-only", "--no-renames", "-z", last, "HEAD", "--", ...mark.files.map(literal)]);
  if (!diff.ok) return `git could not compare the accepted files of run ${mark.run} with HEAD (${diff.stderr.trim()})`;
  const changed = diff.stdout.split("\0").filter((l) => l !== "");
  return changed.length === 0 ? null : `the accepted result of run ${mark.run} changed after the yes: ${changed.join(", ")} differ between ${last.slice(0, 7)} and HEAD; accept a new run, or restore the files`;
}

/** The line that tells the task what it builds on. */
export const acceptedLine = (mark: Mark): string => `Accepted input (run ${mark.run}, pipeline ${mark.pipeline}, accepted by a human): ${mark.files.join(", ")}.`;

export type GateCheck = { problems: string[] } | { mark: Mark | null };

/**
 * The gate of a start. `after` is the list of the gate of the pipeline (undefined: no gate); `given` is the run id of `--after`.
 * Nothing is written. `mark` is the accepted run when the start may go on, and null when the pipeline has no gate.
 */
export function gateCheck(dir: string, pipeline: string, after: string[] | undefined, given: string | undefined): GateCheck {
  if (after === undefined) {
    return given === undefined ? { mark: null } : { problems: [`--after is given, but the pipeline "${pipeline}" has no gate; leave out --after`] };
  }
  if (given === undefined) {
    return { problems: [`the pipeline "${pipeline}" starts only after a human accepted a run of: ${after.join(", ")}; the human runs agent-stack accept <run-id> in their own terminal, then start with --after <run-id>`] };
  }
  if (!isRunId(given)) return { problems: [`--after "${given}" is not a run id of the form r-<yyyymmdd>-<hhmmss>`] };
  const read = readMark(dir, given);
  if ("why" in read) return { problems: [read.why] };
  if (!after.includes(read.mark.pipeline)) {
    return { problems: [`run ${given} is a run of "${read.mark.pipeline}"; the pipeline "${pipeline}" waits for a run of: ${after.join(", ")}`] };
  }
  const changed = changedAfter(dir, read.mark);
  return changed === null ? { mark: read.mark } : { problems: [changed] };
}
