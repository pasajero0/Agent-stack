/**
 * Task mode: `task/<slug>` from HEAD, base-check, plan (the task brief), task-1, and fix tasks fix-<k> from gate:accept.
 * Spec: docs/specs/v04/SPEC.md, AC-24, AC-25, AC-54; docs/specs/taskplan1/SPEC.md, AC-5, AC-9, AC-14.
 */
import { RunError } from "../../../shared/errors.js";
import { branchExists, slugify } from "../../../adapters/git/git.js";
import { parseCell } from "../../core/config/routing.js";
import { isFixId, TASK_ID } from "../../core/rules/task-ids.js";
import { newTask, type ModeSteps } from "../../adapters/run/context.js";
import { fixComment } from "../../blocks/gate/common.js";
import { briefHandlers, committedBrief } from "../planner/steps-brief.js";

export const taskMode: ModeSteps = {
  // taskplan1 AC-5: the plan step writes the task brief between base-check and task-1.
  handlers: { ...briefHandlers },

  start(input) {
    // AC-90: in spec flow branch a task run stays on the current branch.
    if (input.cfg.specFlow === "branch") return { next: "base-check", tasks: [newTask(TASK_ID)], newBranch: null, stagePrefill: null };
    const name = `task/${slugify(input.description)}`;
    if (branchExists(input.projectDir, name)) {
      throw new RunError(
        `Branch ${name} already exists and this run did not create it. Delete it (git branch -D ${name}) or word the description differently.`,
        1
      );
    }
    return { next: "base-check", tasks: [newTask(TASK_ID)], newBranch: name, stagePrefill: null };
  },

  taskInfo(ctx, id) {
    const fix = isFixId(id);
    const desc = fix
      ? `Fix what the human asked for after rejecting "${ctx.run.description}": ${fixComment(ctx.run, id)}`
      : ctx.run.description;
    // taskplan1 AC-9, AC-14: task-1 and fix tasks read the brief from its commit; a run without briefCommit has none.
    const brief = committedBrief(ctx);
    // effort1 AC-28: the run file's cell, else the brief's size, else (an old run) M·medium (AC-5). Q1: a fix task's
    // first attempt uses this cell too.
    const cell = parseCell(ctx.run.cell) ?? (brief ? { tier: brief.value.tier, complexity: brief.value.complexity } : { tier: "M", complexity: "medium" });
    // task-1 and task-mode fix tasks: the `test` command is the check (AC-25); the brief's verify is the task verify.
    const verify = brief?.value.verify ?? "";
    return { id, desc, criteria: [], ...cell, risky: false, fix, verify, checkCmd: ctx.cfg.commands.test, ...(brief ? { brief } : {}) };
  },

  // The run's own record: an old run file calls its task Q1.
  firstTask: (ctx) => ctx.run.tasks[0]?.id ?? TASK_ID,
  nextTaskAfter: () => null,
};
