/**
 * Engine entry points: start here; resume in resume.ts, cancel in cancel.ts, status in status.ts, the shared
 * helpers in drive.ts. Spec: docs/specs/v04/SPEC.md, "CLI", AC-1, AC-23, AC-28..30, AC-49..55. Modes plug in
 * through `MODES` (drive.ts).
 */
import { rmSync } from "node:fs";
import { DEFAULT_STAGE_PATTERN } from "../../claude/gates.js";
import { loadRunConfig } from "../config.js";
import { requireAllowedAtStart } from "../allow-list.js";
import { runEnv } from "../env.js";
import { loadPortability } from "./prompt-load.js";
import { RunError } from "../errors.js";
import { plansStory } from "../modes.js";
import { createBranch, currentBranch, headSha } from "../git.js";
import { acquireLock, createRunDir, newRunId, releaseLock, runDir, writeRun } from "../store.js";
import type { Mode, RunFile } from "../types.js";
import type { ExitCode } from "./loop.js";
import { estimate } from "./timing.js";
import { commandName, requireHarness } from "./command.js";
import { drive, guard, lockRefusal, modeSteps, refuseDirty, type EngineOptions } from "./drive.js";

export type { ExitCode } from "./loop.js";
export type { EngineOptions } from "./drive.js";
export { watchRun } from "./watch.js";
export { statusRun } from "./status.js";
export { resumeRun } from "./resume.js";
export { cancelRun } from "./cancel.js";

export function startRun(o: EngineOptions & { mode: Mode; description: string; stage?: string; cell?: string }): Promise<ExitCode> {
  return guard(o, async () => {
    const dir = o.projectDir;
    const description = o.description.trim();
    if (description === "") throw new RunError(`The description is empty: say what to do, e.g. ${commandName()} run task "fix the README typo".`, 1);
    const cfg = loadRunConfig(dir);
    // allow1 AC-7: before the run folder and the lock exist.
    requireAllowedAtStart(dir, cfg, o.mode);
    // AC-72: an old harness stops the run here, before any call, not halfway at a missing agent section.
    requireHarness(dir);
    // checks1 AC-7: a missing or old portability skill stops here, before the run folder, the lock and any call.
    loadPortability(dir);
    if (plansStory(o.mode) && cfg.stagePattern !== DEFAULT_STAGE_PATTERN) {
      throw new RunError(`gates.json sets a custom stagePattern (${cfg.stagePattern}); ${o.mode} mode needs the default ${DEFAULT_STAGE_PATTERN}. Remove the key, or use run task.`, 1);
    }
    const mode = modeSteps(o.mode);
    const branch = currentBranch(dir);
    if (branch === null) throw new RunError("HEAD is detached: check out a branch first (git switch <branch>).", 1);
    // AC-86: spec flow branch keeps the run on a work branch, never on the base branch.
    if (cfg.specFlow === "branch" && branch === cfg.baseBranch) {
      throw new RunError(`gates.json specFlow is "branch": the run works on your own branch, not on ${cfg.baseBranch}. Switch to a work branch first: git switch -c <name>`, 1);
    }
    refuseDirty(dir, "to start a run");
    const head = headSha(dir);
    const plan = mode.start({ projectDir: dir, cfg, description, stage: o.stage ?? null, branch, head });
    const id = newRunId(o.now ?? new Date());
    const run: RunFile = {
      id,
      description,
      mode: o.mode,
      specFlow: cfg.specFlow,
      specApproved: null,
      status: "running",
      next: plan.next,
      returnTo: null,
      limitReason: null,
      proposal: null,
      stage: null,
      stagePrefill: plan.stagePrefill,
      size: null,
      branch: plan.newBranch ?? branch,
      // AC-90: a task run in spec flow branch makes no branch; its diff still starts at HEAD.
      baseCommit: plan.newBranch || o.mode === "task" ? head : null,
      tasks: plan.tasks,
      // Filled once the branch exists, so a kill in between leaves no false entry (AC-55).
      createdBranches: [],
      gates: [],
      answers: [],
      humanDecisions: [],
      costUsd: 0,
      costUnknownCalls: 0,
      card: null,
      steps: [],
      estimateSec: null,
      calls: 0,
      fuse: cfg.fuse,
      // effort1 AC-28: run task --cell; every other run writes null. src/commands/run.ts checked the value.
      cell: o.mode === "task" ? (o.cell ?? null) : null,
    };
    // AC-81: a task run is one task; a story run is estimated at gate:plan-approve, when its tasks are known.
    if (o.mode === "task") run.estimateSec = estimate(dir, run, 1)?.sec ?? null;
    // checks1 AC-3: after the start checks, so a refused start makes no `claude --version` call.
    run.env = runEnv(o.env);
    // AC-1: folder and run file first, then the lock; a lost lock removes the folder again (AC-50).
    createRunDir(dir, id);
    writeRun(dir, run);
    if (!acquireLock(dir, id, o.pid ?? process.pid)) {
      rmSync(runDir(dir, id), { recursive: true, force: true });
      throw lockRefusal(dir);
    }
    if (plan.newBranch) {
      try {
        refuseDirty(dir, `before creating ${plan.newBranch}`);
        createBranch(dir, plan.newBranch, head);
        run.createdBranches.push(plan.newBranch);
        writeRun(dir, run);
      } catch (e) {
        releaseLock(dir);
        rmSync(runDir(dir, id), { recursive: true, force: true });
        throw e;
      }
    }
    return drive(o, cfg, run, mode);
  });
}

/** SIGINT/SIGTERM/SIGHUP handling of the driver (AC-51, defect 49); in signals.ts so a test can load it alone. */
export { abortOnSignals } from "./signals.js";
