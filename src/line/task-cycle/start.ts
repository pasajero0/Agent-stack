/** The checks before the first step. They only read: a refusal leaves the folder as it was. */
import { dirtyPaths } from "../../run/adapters/git/git.js";
import { loadRunConfig } from "../../run/core/config/config.js";
import { loadBoard } from "../switchboard/load.js";
import { checkRules } from "../switchboard/rules.js";
import { hint } from "../switchboard/suggest.js";
import { watch } from "./guards.js";
import type { Job, Run } from "./types.js";

type Started = { ok: true; run: Run } | { ok: false; reasons: string[] };

const no = (...reasons: string[]): Started => ({ ok: false, reasons });

/** Why the state of git does not let a task start; null when it does. */
function gitProblem(dir: string, branch: string | null, baseBranch: string): string | null {
  if (branch === null) return "HEAD is detached; check out the branch of the task";
  if (branch === baseBranch) return `the current branch is the base branch "${baseBranch}"; check out a branch for the task`;
  const dirty = dirtyPaths(dir);
  return dirty.length > 0 ? `the working tree is not clean; commit or stash: ${dirty.join(", ")}` : null;
}

function check(job: Job): Started {
  const dir = job.projectDir;
  // Before the files are read: a change between the two then shows after the first step.
  const watched = watch(dir);
  const { board, mistakes } = loadBoard(dir);
  const found = checkRules(board);
  const all = [...mistakes, ...found.mistakes];
  if (all.length > 0) return no(...all);
  const pipeline = board.pipelines.get(job.pipeline);
  if (pipeline === undefined) return no(`pipelines.json has no pipeline "${job.pipeline}"; ${hint(job.pipeline, [...board.pipelines.keys()])}`);
  const config = loadRunConfig(dir);
  const problem = gitProblem(dir, watched.branch, config.baseBranch);
  if (problem !== null) return no(problem);
  const warnings = found.warnings.filter((w) => w.pipeline === job.pipeline).map((w) => w.text);
  const files = { pipeline, roles: board.roles ?? new Map(), commands: board.commands, config };
  return { ok: true, run: { job, ...files, base: watched.lastCommit, watched, attempt: 1, feedback: null, commitText: null, records: [], warnings } };
}

export function start(job: Job): Started {
  try {
    return check(job);
  } catch (e) {
    return no(e instanceof Error ? e.message : String(e));
  }
}
