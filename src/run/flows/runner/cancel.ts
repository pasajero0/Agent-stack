/**
 * `run --cancel`: mark a run cancelled and free the lock; branches and commits stay. Spec: docs/specs/v04/SPEC.md,
 * "CLI", AC-28, AC-55.
 */
import { RunError } from "../../core/rules/errors.js";
import { lockedRunState, pidAlive, readLock, readRunStrict, releaseLock, writeRun } from "../../core/run-file/store.js";
import type { ExitCode } from "./loop.js";
import { cancelledText } from "./end-texts.js";
import { commandName } from "../../core/config/command.js";
import { outOf } from "../../../utils/out-of.js";
import { guard, type EngineOptions } from "./drive.js";
import { sweepAwake } from "../../adapters/process/keep-awake.js";

export function cancelRun(o: EngineOptions & { id?: string }): Promise<ExitCode> {
  return guard(o, async () => {
    const dir = o.projectDir;
    const out = outOf(o);
    sweepAwake(dir, o.awakeIo?.kill);
    const lock = readLock(dir);
    const state = lockedRunState(dir);
    const id = o.id ?? lock?.id;
    // AC-55: a lock whose run folder is missing (or that cannot be read) is removable.
    if ((state === "orphan" && (o.id === undefined || o.id === lock?.id)) || (state === "stale" && o.id === undefined)) {
      releaseLock(dir);
      out(`Removed a stale lock${lock ? ` for run ${lock.id}` : ""}; no run was changed.`);
      return 0;
    }
    if (!id) throw new RunError("No run to cancel: no run holds the lock.", 1);
    const run = readRunStrict(dir, id);
    const ours = lock?.id === id;
    if (run.status === "finished" || run.status === "cancelled") {
      if (ours) releaseLock(dir);
      throw new RunError(`Run ${id} is already ${run.status}; there is nothing to cancel.`, 1);
    }
    if (ours && lock && run.status === "running" && pidAlive(lock.pid)) {
      throw new RunError(`Run ${id} is live (pid ${lock.pid}): stop it first (Ctrl-C), then ${commandName()} run --cancel ${id}.`, 1);
    }
    run.status = "cancelled";
    // allow1 AC-11: a cancel removes the refused command.
    delete run.refused;
    writeRun(dir, run);
    sweepAwake(dir, o.awakeIo?.kill);
    if (ours) releaseLock(dir);
    out(cancelledText(dir, run));
    return 0;
  });
}
