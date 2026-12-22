/**
 * Bounds of the spec and plan roles: the branch, no commit, only allowed paths. Spec: docs/specs/v04/SPEC.md,
 * AC-12, AC-40, AC-49. Undoing means: back to the branch, reset to the commit before the role, and restore or
 * remove the out-of-bounds paths.
 */
import { RunError } from "../../../shared/errors.js";
import { currentBranch, dirtyPaths, git, headSha, restorePaths, softReset } from "../../../adapters/git/git.js";
import type { RoleResult } from "./call.js";
import { resumeHint, type Ctx } from "../../adapters/run/context.js";
import { toLimit } from "../../core/rules/to-limit.js";
import type { StepEvent } from "../../core/rules/transitions.js";

/** Where the role started: HEAD and the branch. */
export interface RoleMark {
  head: string;
  branch: string;
}

export const under = (path: string, dir: string): boolean => {
  const d = dir.replace(/\/+$/, "");
  return path === d || path.startsWith(`${d}/`);
};

/** AC-49: refuses with code 1 and lists the changes outside `.claude/tmp/` that `allowed` does not cover. */
export function requireClean(dir: string, when: string, allowed: (path: string) => boolean = () => false): void {
  const dirty = dirtyPaths(dir).filter((p) => !allowed(p));
  if (dirty.length === 0) return;
  throw new RunError(`The tree is not clean ${when}. Commit or stash these changes first:\n${dirty.map((p) => `  ${p}`).join("\n")}`, 1);
}

/**
 * Undoes a branch switch and a commit by the role (the edits stay): back to `mark.branch`, soft reset to
 * `mark.head`. Returns what it undid, as feedback for the role. Also used alone after a mid-call fuse.
 */
function undoGit(ctx: Ctx, mark: RoleMark): string[] {
  const dir = ctx.projectDir;
  const problems: string[] = [];
  const branch = currentBranch(dir);
  if (branch !== mark.branch) {
    problems.push(`you switched to ${branch ?? "a detached HEAD"}; stay on ${mark.branch} and do not branch`);
    const r = git(dir, ["checkout", "-q", mark.branch]);
    if (!r.ok) {
      throw new RunError(
        `The role left ${mark.branch} for ${branch ?? "a detached HEAD"}, and the program cannot return without losing edits: ${(r.stderr || r.stdout).trim()}. Return to ${mark.branch} by hand, then ${resumeHint(ctx.run.id)}.`,
        1
      );
    }
  }
  if (headSha(dir) !== mark.head) {
    problems.push("you made a commit; do not commit, the program commits");
    softReset(dir, mark.head);
    // A `git add -A` by the role may have staged the run folder; the driver never stages .claude/tmp/.
    git(dir, ["reset", "-q", "--", ".claude/tmp"]);
  }
  return problems;
}

/**
 * Checks what the role did against `mark`. A branch switch and a commit are undone at once (the edits stay),
 * so the out-of-bounds paths can be read on the run's branch. Returns the violations and those paths.
 */
function checkRole(ctx: Ctx, mark: RoleMark, inBounds: (path: string) => boolean): { problems: string[]; outside: string[] } {
  const problems = undoGit(ctx, mark);
  const outside = dirtyPaths(ctx.projectDir).filter((p) => !inBounds(p));
  if (outside.length > 0) problems.push(`you changed paths outside your bounds: ${outside.join(", ")}`);
  return { problems, outside };
}

/**
 * Runs a spec or plan role call. A call that ends without reaching `checkRole` (a throw: infra, schema or
 * early ending twice, SIGINT) still has its commit and branch switch undone, keeping the edits; an undo that
 * fails is printed and the call's own error is kept.
 */
async function guardRole<T>(ctx: Ctx, mark: RoleMark, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    try {
      undoGit(ctx, mark);
    } catch (u) {
      ctx.out(u instanceof Error ? u.message : String(u));
    }
    throw e;
  }
}

/** AC-52: the role starts only on the run's branch, so the undo after it cannot move another branch. */
export function requireBranch(ctx: Ctx, branch: string): void {
  const cur = currentBranch(ctx.projectDir);
  if (cur === branch) return;
  throw new RunError(`Run ${ctx.run.id} works on branch ${branch}, but ${cur ?? "a detached HEAD"} is checked out. Run git switch ${branch}, then ${resumeHint(ctx.run.id)}.`, 1);
}

/** Restores or removes the out-of-bounds paths of a role (AC-40). */
export function undoOutside(ctx: Ctx, mark: RoleMark, outside: string[]): void {
  restorePaths(ctx.projectDir, mark.head, outside);
}

/** The prompt with the program's feedback appended. */
export function withFeedback(prompt: string, parts: (string | null)[]): string {
  const extra = parts.filter((p): p is string => p !== null && p !== "");
  return extra.length > 0 ? `${prompt}\n\n${extra.join("\n\n")}` : prompt;
}

/** What differs between the spec and the plan role in `boundedRole`. */
interface RoleDef<T> {
  /** The role name in feedback, output lines and the limit. */
  role: "spec" | "plan";
  mark: RoleMark;
  /** The paths the role may change. */
  inBounds: (path: string) => boolean;
  /** Runs before each call (inside the round, before `kept` is used). */
  before?: () => void;
  /** The call; `feedback` is the program's feedback of the last failed round, or null. */
  call: (feedback: string | null) => Promise<Exclude<RoleResult<T>, { kind: "failed" }>>;
  /** Adds the problems of the role's output to `found.problems`; `asks` is true when the role asks instead of delivering. */
  check: (value: T, found: { problems: string[]; outside: string[] }) => Promise<{ asks: boolean }>;
  /** The needsHumanDecision items of an output, kept or dropped with the round. */
  decisions: (value: T) => string[];
  /** The output passed the checks: what to do, and the event to return. `kept` is the count of decisions before the call. */
  accept: (value: T, kept: number) => StepEvent;
  /** After a failed round, before the retry: undoes what the role left, beyond the out-of-bounds paths. */
  afterFail?: () => void;
  /** The error text when both rounds failed. */
  finalText: (last: string[]) => string;
}

/**
 * One bounded role: two rounds. A fuse undoes git and goes to the limit; a violation is undone and the role runs
 * once more with feedback; a role that asks instead goes to the limit; two failed rounds throw (AC-32, AC-40, AC-57).
 */
export async function boundedRole<T>(ctx: Ctx, def: RoleDef<T>): Promise<StepEvent> {
  const { run } = ctx;
  let feedback: string | null = null;
  let last: string[] = [];
  for (let round = 0; round < 2; round++) {
    // AC-32: the denials of a call that is undone are dropped.
    const kept = run.humanDecisions.length;
    def.before?.();
    const r = await guardRole(ctx, def.mark, () => def.call(feedback));
    if (r.kind === "fuse") {
      undoGit(ctx, def.mark);
      return toLimit(ctx.run, "fuse", def.role);
    }
    const found = checkRole(ctx, def.mark, def.inBounds);
    const { asks } = await def.check(r.value, found);
    if (found.problems.length === 0) return def.accept(r.value, kept);
    undoOutside(ctx, def.mark, found.outside);
    def.afterFail?.();
    if (asks && def.decisions(r.value).length > 0) {
      // AC-57: the role asks instead of delivering; a blind re-run would ask again.
      run.humanDecisions.push(...def.decisions(r.value));
      return toLimit(ctx.run, "decision", def.role);
    }
    run.humanDecisions.length = kept;
    last = found.problems;
    feedback = boundsFeedback(def.role, found.problems);
    ctx.out(`${def.role}: ${found.problems.join("; ")}.${round === 0 ? ` Undone; running ${def.role} once more.` : ""}`);
  }
  throw new RunError(def.finalText(last), 1);
}

function boundsFeedback(role: string, problems: string[]): string {
  return `FROM THE PROGRAM: the previous ${role} call broke its bounds, and the program undid it:\n${problems.map((p) => `- ${p}`).join("\n")}`;
}
