/**
 * The texts the run prints at its end. Spec: AC-28. The gates are in gates/common.ts, gates/accept.ts and
 * gates/limit.ts.
 */
import { git } from "../git.js";
import type { RunFile } from "../types.js";
import { deferredIds } from "./accept-card.js";
import { short } from "./gates/common.js";

/** The branches and commits a cancelled run keeps (AC-28). */
export function cancelledText(projectDir: string, run: RunFile): string {
  const commits = run.tasks.flatMap((t) => {
    if (t.commit === null || t.commit === "empty") return [];
    const subject = git(projectDir, ["log", "-1", "--format=%s", t.commit]).stdout.trim();
    return [`  ${short(t.commit)} ${subject}`];
  });
  return [
    `Run ${run.id} cancelled. Branches and commits are kept.`,
    `Branches: ${run.createdBranches.length > 0 ? run.createdBranches.join(", ") : "(none created)"}`,
    ...(commits.length > 0 ? ["Commits:", ...commits] : ["Commits: none"]),
  ].join("\n");
}

/** A task commit is a sha: not null, not "empty". The spec commit is not a task's, so it never counts (metrics2 D3). */
export function hasTaskCommit(t: RunFile["tasks"][number]): boolean {
  return t.commit !== null && t.commit !== "empty";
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
