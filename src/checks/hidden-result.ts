/** Runs the stored hidden checks on the result: a copy at HEAD, the prepare command, the files placed, each mapped file run. The copy goes at the end of every path. */
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { makeCopy, removeCopy } from "../adapters/git/temp-copy.js";
import { ownerMark } from "../guards/machine.js";
import type { Run, StepResult } from "../runner/types.js";
import type { HiddenSettings } from "../switchboard/run-config.js";
import type { FileEnd } from "./hidden-map.js";
import { copyPrefix } from "./hidden-paths.js";
import { CHECKS_DIR, writeOutput, type Store } from "./hidden-store.js";
import { dashSafe, runCheck, shellQuote, type CheckRun } from "./run-check.js";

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

export const endOf = (r: CheckRun): FileEnd => (r.timedOut === true ? "time limit" : r.exit);

/** Places each stored file under `hidden.dir` of the copy. */
function place(input: ResultInput, repo: string): void {
  for (const rel of input.store.files) {
    const to = join(repo, input.settings.dir, rel);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(input.store.dir, CHECKS_DIR, rel), to);
  }
}

/** The check of the copy: the run of `cmd` there, with the limits and the owner mark of the run. */
export function runIn(run: Run, repo: string, cmd: string): Promise<CheckRun> {
  const { checkTimeoutMin, checkSilentMin } = run.config;
  return runCheck(cmd, repo, checkTimeoutMin * 60_000, run.job.signal, { AGENT_STACK_OWNER: ownerMark(run.job.task.id) }, undefined, checkSilentMin * 60_000);
}

/** The result copy at HEAD, the prepare command, and each file. A stop for an abort or a red prepare. The copy is removed on every path. */
export async function runOnResult(input: ResultInput): Promise<OnResult> {
  const { run, store, settings } = input;
  const copy = makeCopy(run.job.projectDir, copyPrefix(input.key, input.plan, process.pid));
  try {
    if (input.prepare.trim() !== "") {
      const p = await runIn(run, copy.repo, input.prepare);
      if (p.aborted === true) return { stop: { outcome: "aborted", reason: "`planted.prepare` was interrupted" } };
      if (p.exit !== 0 || p.timedOut === true) return { stop: { outcome: "blocked", reason: `hidden: the command planted.prepare failed in the result copy: ${p.timedOut === true ? "time limit" : `exit ${p.exit}`}` } };
    }
    place(input, copy.repo);
    const ends: Record<string, FileEnd> = {};
    for (const rel of input.files) {
      const r = await runIn(run, copy.repo, fillCommand(settings, rel));
      if (r.aborted === true) return { stop: { outcome: "aborted", reason: `the hidden check ${rel} was interrupted` } };
      ends[rel] = endOf(r);
      writeOutput(store.dir, run.job.task.id, rel, r.tail);
    }
    return { ends };
  } finally {
    removeCopy(copy);
  }
}
