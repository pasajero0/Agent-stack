/** Runs the stored hidden checks on the result: a copy at HEAD, the prepare command, the files placed, each mapped file run. The copy goes at the end of every path. */
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { makeCopy, removeCopy } from "../adapters/git/temp-copy.js";
import { ownerMark } from "../guards/machine.js";
import type { Run, StepResult } from "../runner/types.js";
import type { HiddenSettings } from "../switchboard/run-config.js";
import type { FileEnd } from "./hidden-map.js";
import { copyPrefix } from "./hidden-paths.js";
import { KEPT_DIR, writeOutput, type Store } from "./hidden-store.js";
import { checkWallOf, dashSafe, runCheck, shellQuote, type CheckRun } from "./run-check.js";

/** `hidden.command` with `{file}` filled by the quoted path of a kept file under `hidden.dir`. */
export const fillCommand = (settings: HiddenSettings, rel: string): string => settings.command.split("{file}").join(shellQuote(dashSafe(join(settings.dir, rel))));

export interface ResultInput {
  run: Run;
  store: Store;
  settings: HiddenSettings;
  /** `planted.prepare`: runs once in the copy before the checks; empty runs nothing. */
  prepare: string;
  key: string;
  plan: string;
  /** The files to run, relative to `hidden.dir`. */
  files: string[];
}

export type OnResult = { ends: Record<string, FileEnd> } | { stop: StepResult };

const endOf = (r: CheckRun): FileEnd => (r.timedOut === true ? "time limit" : r.exit);

/** Places each stored file under `hidden.dir` of the copy. */
function place(input: ResultInput, repo: string): void {
  for (const rel of input.store.files) {
    const to = join(repo, input.settings.dir, rel);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(input.store.dir, KEPT_DIR, rel), to);
  }
}

/** The variables that a real run adds to the environment of the process: the owner mark of the run. */
const ownerEnv = (run: Run): Record<string, string> => ({ AGENT_STACK_OWNER: ownerMark(run.job.task.id) });

/** The environment of a real run: the environment of the process and the owner mark of the run. */
export function realEnv(run: Run): Record<string, string | undefined> {
  return { ...process.env, ...ownerEnv(run) };
}

/** The "no wall file" line of each copy whose wall file could not be written: a check there is red with it. */
const noWallFile = new Map<string, string>();

/** Gives a temp copy its own wall files (its work folder is the copy, never the project). The "no wall file" line, or null. */
export function addCopyWall(run: Run, repo: string): string | null {
  const line = run.wall?.addFolder(repo) ?? null;
  if (line !== null) noWallFile.set(repo, line);
  return line;
}

/** Removes the wall files of a temp copy. */
export function dropCopyWall(run: Run, repo: string): void {
  noWallFile.delete(repo);
  run.wall?.dropFolder(repo);
}

/** The check of the copy: the run of `cmd` there, with the limits and the owner mark of the run. Inside the wall file of the copy when the wall is on; red with the "no wall file" line when that file is missing. */
export function runIn(run: Run, repo: string, cmd: string): Promise<CheckRun> {
  const line = noWallFile.get(repo);
  if (line !== undefined) return Promise.resolve({ cmd, exit: 1, skipped: false, tail: line });
  const { checkTimeoutMin, checkSilentMin } = run.config;
  return runCheck(cmd, repo, checkTimeoutMin * 60_000, run.job.signal, ownerEnv(run), undefined, checkSilentMin * 60_000, checkWallOf(run.wall, repo));
}

/** The red or interrupted `planted.prepare` of a copy (`where` names it in the reason, `step` is the first word of the reason) as a stop; null when it is empty or passed. */
export async function prepareStop(run: Run, repo: string, prepare: string, names: { where: string; step?: string }): Promise<StepResult | null> {
  const { where, step = "hidden" } = names;
  if (prepare.trim() === "") return null;
  const p = await runIn(run, repo, prepare);
  if (p.aborted === true) return { outcome: "aborted", reason: "`planted.prepare` was interrupted" };
  if (p.exit === 0 && p.timedOut !== true) return null;
  return { outcome: "blocked", reason: `${step}: the command planted.prepare failed in the ${where}: ${p.timedOut === true ? "time limit" : `exit ${p.exit}`}` };
}

/** Runs each file in the copy, its output in `output/<name>/` of the store. A stop for an abort. */
export async function runFiles(run: Run, settings: HiddenSettings, files: string[], out: { repo: string; dir: string; name: string }): Promise<OnResult> {
  const ends: Record<string, FileEnd> = {};
  for (const rel of files) {
    const r = await runIn(run, out.repo, fillCommand(settings, rel));
    if (r.aborted === true) return { stop: { outcome: "aborted", reason: `the hidden check ${rel} was interrupted` } };
    ends[rel] = endOf(r);
    writeOutput(out.dir, out.name, rel, r.tail);
  }
  return { ends };
}

/** The result copy at HEAD, the prepare command, and each file. A stop for an abort or a red prepare. The copy is removed on every path. */
export async function runOnResult(input: ResultInput): Promise<OnResult> {
  const { run, store, settings } = input;
  const copy = makeCopy(run.job.projectDir, copyPrefix(input.key, input.plan, process.pid));
  try {
    addCopyWall(run, copy.repo);
    const prepared = await prepareStop(run, copy.repo, input.prepare, { where: "result copy" });
    if (prepared !== null) return { stop: prepared };
    place(input, copy.repo);
    return await runFiles(run, settings, input.files, { repo: copy.repo, dir: store.dir, name: run.job.task.id });
  } finally {
    dropCopyWall(run, copy.repo);
    removeCopy(copy);
  }
}
