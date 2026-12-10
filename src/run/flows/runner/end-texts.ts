/**
 * The texts the run prints at its end. Spec: AC-28. The gates are in gates/common.ts, gates/accept.ts and
 * gates/limit.ts.
 */
import { git } from "../../adapters/git/git.js";
import { hasTaskCommit } from "../../core/rules/task-ids.js";
import type { RunFile } from "../../core/types/types.js";
import { deferredIds } from "../task-cycle/accept-card.js";
import { short } from "../../blocks/gate/common.js";

/** The branches and commits a cancelled run keeps (AC-28). */
export function cancelledText(projectDir: string, run: RunFile): string {
  const commits = run.tasks.flatMap((t) => {
    if (!hasTaskCommit(t)) return [];
    const subject = git(projectDir, ["log", "-1", "--format=%s", t.commit]).stdout.trim();
    return [`  ${short(t.commit)} ${subject}`];
  });
  return [
    `Run ${run.id} cancelled. Branches and commits are kept.`,
    `Branches: ${run.createdBranches.length > 0 ? run.createdBranches.join(", ") : "(none created)"}`,
    ...(commits.length > 0 ? ["Commits:", ...commits] : ["Commits: none"]),
  ].join("\n");
}

export function finishedText(run: RunFile): string {
  // An epic ends a plan run before it has a stage, with nothing committed.
  if (run.mode === "plan" && run.stage !== null) {
    return `Run ${run.id} finished on ${run.branch}: the spec and the plan are committed ("docs(${run.stage.toLowerCase()}): spec and plan"). Nothing was pushed: push and merge are yours.`;
  }
  const n = run.tasks.filter(hasTaskCommit).length;
  const d = deferredIds(run);
  const left = d.length > 0 ? `; deferred: ${d.join(", ")}` : "";
  return `Run ${run.id} finished on ${run.branch} with ${n} commit(s)${left}. Nothing was pushed: push and merge are yours.`;
}
