/**
 * `run --resume`: continue a stopped or interrupted run at its next step. Spec: docs/specs/v04/SPEC.md, "CLI",
 * AC-29, AC-30, AC-49, AC-50, AC-55, AC-70.
 */
import { loadRunConfig } from "../../core/config/config.js";
import { requireAllowedAtStart } from "../../core/config/allow-list.js";
import { requireSameFlow } from "../../core/config/spec-flow.js";
import { RunError } from "../../core/rules/errors.js";
import { branchExists, createBranch, currentBranch } from "../../adapters/git/git.js";
import { acquireLock, pidAlive, readLock, readRunStrict, takeOverLock, writeRun } from "../../core/run-file/store.js";
import type { RunFile } from "../../core/types/types.js";
import { findTask } from "../../adapters/run/context.js";
import type { ExitCode } from "./loop.js";
import { parseNext } from "../../core/rules/transitions.js";
import { requirePlanOnResume, specPath } from "../../adapters/run/plan-file.js";
import { commandName, requireHarness } from "../../core/config/command.js";
import { sweepAwake } from "../../adapters/process/keep-awake.js";
import { cleanUpDeadDriver } from "../../adapters/process/child-watch.js";
import { drive, guard, lockRefusal, modeSteps, refuseDirty, type EngineOptions } from "./drive.js";

/**
 * AC-55: a work branch the driver creates (`baseCommit` is set for it) that is missing — a kill between the
 * run file and the branch — is created from `baseCommit` on a clean tree and recorded in `createdBranches`.
 * An existing one is left to the branch check: it is checked out by the human, never created again.
 */
function restoreRunBranch(dir: string, run: RunFile): void {
  // AC-85: in spec flow branch the branch is the human's own; the driver never creates it.
  if (run.specFlow === "branch" || run.baseCommit === null || branchExists(dir, run.branch)) return;
  refuseDirty(dir, `to create the run's branch ${run.branch} again`);
  createBranch(dir, run.branch, run.baseCommit);
  if (!run.createdBranches.includes(run.branch)) run.createdBranches.push(run.branch);
}

/** Steps whose resume needs a clean tree (AC-49); spec and plan check their bounds when they start. */
const CLEAN_ON_RESUME = new Set(["gate:spec-merge", "gate:spec-approve", "gate:plan-approve", "base-check"]);

const INTERRUPTED_FEEDBACK = "The previous session was interrupted; continue from `git status`.";

export function resumeRun(o: EngineOptions & { id?: string }): Promise<ExitCode> {
  return guard(o, async () => {
    const dir = o.projectDir;
    sweepAwake(dir, o.awakeIo?.kill);
    const lock = readLock(dir);
    const id = o.id ?? lock?.id;
    if (!id) throw new RunError(`No run to resume: no run holds the lock. Start one with ${commandName()} run task "<description>".`, 1);
    const run = readRunStrict(dir, id);
    if (run.status === "finished" || run.status === "cancelled") throw new RunError(`Run ${id} is ${run.status}; there is nothing to resume.`, 1);
    if (lock && lock.id !== id) throw lockRefusal(dir);
    if (lock && run.status === "running" && pidAlive(lock.pid)) {
      throw new RunError(`Run ${id} is live (pid ${lock.pid}); it is already running and cannot be resumed twice.`, 1);
    }
    // AC-70: answers reach only the gate the run waits at, and only one that reads input.
    const atCleanupOff = run.status === "waiting" && run.card?.gate === "cleanup-off";
    if (o.answers !== undefined && o.answers.length > 0 && !atCleanupOff && (run.status !== "waiting" || !run.next.startsWith("gate:") || run.next === "gate:spec-merge")) {
      throw new RunError(`--answer needs a run waiting at a gate that takes an answer; run ${id} is ${run.status} at ${run.next}. Nothing was applied.`, 1);
    }
    requireHarness(dir);
    const cfg = loadRunConfig(dir);
    // allow1 AC-7: the run file and the lock stay as they are when this stops the resume.
    requireAllowedAtStart(dir, cfg, run.mode);
    requireSameFlow(run, cfg.specFlow);
    const mode = modeSteps(run.mode);
    const { kind, task } = parseNext(run.next);
    if (kind !== "gate:spec-merge") {
      restoreRunBranch(dir, run);
      const cur = currentBranch(dir);
      if (cur !== run.branch) {
        throw new RunError(`Run ${id} works on branch ${run.branch}, but ${cur ?? "a detached HEAD"} is checked out. Run git switch ${run.branch}, then resume.`, 1);
      }
    }
    requirePlanOnResume(dir, cfg, run);
    // defer1 AC-4: after an approval in spec flow branch the spec may change uncommitted, and gate:spec-approve
    // then resumes as the step it returns to (implement and gate:accept may have task work in the tree).
    const changedSpec = run.specFlow === "branch" && run.specApproved !== null && run.stage !== null ? specPath(cfg, run.stage) : null;
    // replan1 AC-13: after a death in p, the marker's from is the step the run came from (returnTo may be another).
    const back = run.replan?.finished === false ? run.replan.from : run.returnTo;
    const cleanAt = kind === "gate:spec-approve" && changedSpec !== null && back !== null ? parseNext(back).kind : kind;
    if (CLEAN_ON_RESUME.has(cleanAt)) refuseDirty(dir, `to resume at ${run.next}`, changedSpec);
    const interrupted = run.status === "running";
    return drive(o, cfg, run, mode, (ctx) => {
      const pid = o.pid ?? process.pid;
      if (lock) takeOverLock(dir, id, pid, lock);
      else if (!acquireLock(dir, id, pid)) throw lockRefusal(dir);
      // AC-30: the interrupted step re-runs without a new attempt; implement continues from git status.
      if (interrupted && kind === "implement" && task !== null) {
        const t = findTask(ctx, task);
        if (!t.lastFeedback?.startsWith(INTERRUPTED_FEEDBACK)) {
          t.lastFeedback = t.lastFeedback ? `${INTERRUPTED_FEEDBACK}\n\n${t.lastFeedback}` : INTERRUPTED_FEEDBACK;
        }
      }
      run.status = "running";
      writeRun(dir, run);
    }, cleanUpDeadDriver);
  });
}
