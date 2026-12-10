/** `run --status`: prints a run and changes nothing. Spec: docs/specs/v04/SPEC.md, AC-23, AC-53, AC-69, AC-76. */
import { outOf } from "../../../utils/out-of.js";
import { readLanguage } from "../../core/config/config.js";
import { listRuns, pidAlive, readLock, readRunStrict } from "../../core/run-file/store.js";
import type { RunFile } from "../../core/types/types.js";
import { costText } from "../../blocks/gate/common.js";
import type { EngineOptions } from "./drive.js";
import type { ExitCode } from "./loop.js";
import { times } from "../../core/rules/time.js";
import { leftoverAwake, sweepAwake } from "../../adapters/process/keep-awake.js";

/** The run for a program: AC-23's fields, the kept card while the run waits, the language (AC-69, AC-76). */
function statusJson(dir: string, id: string | undefined, leftovers: string[]): string {
  const read = readLanguage(dir);
  const language = read.language;
  const warnings = [...read.warnings, ...leftovers];
  if (!id) return JSON.stringify({ run: null, card: null, language, warnings: [...warnings, "no run in this repo"] });
  let run: RunFile;
  try {
    run = readRunStrict(dir, id);
  } catch (e) {
    return JSON.stringify({ run: null, card: null, language, warnings: [...warnings, e instanceof Error ? e.message : String(e)] });
  }
  const attempts = Object.fromEntries(run.tasks.map((t) => [t.id, t.attempts]));
  const out = {
    run: { id: run.id, mode: run.mode, specFlow: run.specFlow, status: run.status, next: run.next, branch: run.branch, attempts, calls: run.calls, costUsd: run.costUsd, costUnknownCalls: run.costUnknownCalls, fuse: run.fuse, ...times(run), estimateSec: run.estimateSec },
    // A live or interrupted run waits at no gate, even while a terminal prompt is open.
    card: run.status === "waiting" ? run.card : null,
    language,
    warnings,
  };
  return JSON.stringify(out);
}

/** Prints the run and changes nothing; always exit 0 (AC-23, AC-53, AC-69). */
export async function statusRun(o: EngineOptions & { id?: string; json?: boolean }): Promise<ExitCode> {
  const dir = o.projectDir;
  const out = outOf(o);
  sweepAwake(dir, o.awakeIo?.kill);
  // Defect 131: what the sweep could not stop, of any run.
  const leftovers = leftoverAwake(dir, o.awakeIo?.commandOf);
  const lock = readLock(dir);
  const id = o.id ?? lock?.id ?? listRuns(dir).at(-1);
  if (o.json) {
    out(statusJson(dir, id, leftovers));
    return 0;
  }
  for (const line of leftovers) out(line);
  if (!id) {
    out("No run in this repo.");
    return 0;
  }
  let run: RunFile;
  try {
    run = readRunStrict(dir, id);
  } catch (e) {
    out(e instanceof Error ? e.message : String(e));
    return 0;
  }
  const live = lock?.id === id && run.status === "running" ? (pidAlive(lock.pid) ? " (live)" : " (interrupted)") : "";
  // F1: gate:cleanup-off is not a step, so `next` does not name it; the card does.
  const atCleanupOff = run.status === "waiting" && run.card?.gate === "cleanup-off";
  out(`Run ${run.id} — ${run.mode} mode, ${run.status}${atCleanupOff ? " at gate:cleanup-off" : ""}${live}, next ${run.next}`);
  if (atCleanupOff) out(`Cleanup is off: ${run.cleanupOff ?? "the process list cannot be read"}. Answer g (go on without cleanup) or c (cancel).`);
  out(`Description: ${run.description}`);
  out(`Branch: ${run.branch}${run.baseCommit ? ` (base ${run.baseCommit.slice(0, 7)})` : ""}`);
  if (run.limitReason) out(`Limit: ${run.limitReason}, returns to ${run.returnTo ?? "-"}`);
  for (const t of run.tasks) out(`  ${t.id}: attempts ${t.attempts}, commit ${t.commit ?? "none"}`);
  out(`Usage: ${costText(run)}`);
  return 0;
}
