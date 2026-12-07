/**
 * The review rule: skip the review or not, and its depth, from the task diff only (never the task text or isRisky).
 * Spec: docs/specs/cycle1/SPEC.md, AC-4, AC-5, AC-7, AC-8, Contract (the never-skip list); ADR-0014.
 */
import { closeSync, lstatSync, openSync, readSync } from "node:fs";
import { basename, join } from "node:path";
import { globMatch } from "../../checks.js";
import { diffLines, git, reusingReads, taskDiffPaths } from "../../git.js";
import type { RunConfig } from "../../types-modules.js";
import { isCheckConfig } from "../frozen-config.js";

/**
 * The never-skip list of CI files and dependency manifests (Contract); check configs come from isCheckConfig.
 * A pattern with `/` matches the whole path, any other the file name in any folder.
 */
export const NEVER_SKIP: readonly string[] = [
  // CI files
  ".github/*",
  ".gitlab-ci.yml",
  ".circleci/*",
  "Jenkinsfile",
  "azure-pipelines.yml",
  // Dependency manifests
  "package.json",
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "requirements*.txt",
  "pyproject.toml",
  "poetry.lock",
  "uv.lock",
  "Pipfile",
  "Pipfile.lock",
  "go.mod",
  "go.sum",
  "Cargo.toml",
  "Cargo.lock",
  "Gemfile",
  "Gemfile.lock",
  "composer.json",
  "composer.lock",
  "pom.xml",
  "build.gradle*",
  "settings.gradle*",
  // Harness config
  "tsconfig*.json",
  ".claude/gates.json",
  ".claude/settings*.json",
  ".claude/agents/*",
];

const EXEC_MODE = "100755";

export type ReviewRuleConfig = Pick<RunConfig, "reviewSkip" | "smallReviewLines">;

export interface ReviewPlan {
  review: boolean;
  depth: "small" | "full";
}

/** Paths with mode 100755 in NUL-separated `<mode> …\t<path>` lines (ls-tree -z, ls-files -s -z). */
function execPaths(out: string): string[] {
  return out
    .split("\0")
    .filter((l) => l.startsWith(`${EXEC_MODE} `))
    .map((l) => l.slice(l.indexOf("\t") + 1));
}

/**
 * The paths with git mode 100755 at `base` or in the index: two git calls, whatever the number of files.
 * A failed call gives no paths.
 */
export function gitExecutables(dir: string, base: string): Set<string> {
  const atBase = git(dir, ["ls-tree", "-r", "-z", base]);
  const now = git(dir, ["ls-files", "-s", "-z"]);
  return new Set([...(atBase.ok ? execPaths(atBase.stdout) : []), ...(now.ok ? execPaths(now.stdout) : [])]);
}

/** Whether the regular file at `full` has an execute bit or starts with `#!` (read with fs, not git). */
function executableOnDisk(full: string): boolean {
  let fd: number | undefined;
  try {
    const st = lstatSync(full);
    if (!st.isFile()) return false;
    if ((st.mode & 0o111) !== 0) return true;
    fd = openSync(full, "r");
    const head = Buffer.alloc(2);
    return readSync(fd, head, 0, 2, 0) === 2 && head.toString("latin1") === "#!";
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * A never-skip file (Contract): a CI file, a check config, a dependency manifest, or an executable file (a git mode
 * 100755 in `gitExec`, a name ending `.sh`, an execute bit in the work tree, or a first line starting `#!`).
 */
export function isNeverSkip(dir: string, path: string, gitExec: ReadonlySet<string>): boolean {
  if (NEVER_SKIP.some((g) => globMatch(g, g.includes("/") ? path : basename(path)))) return true;
  if (isCheckConfig(path)) return true;
  if (gitExec.has(path) || path.endsWith(".sh")) return true;
  return executableOnDisk(join(dir, path));
}

/**
 * Whether the task diff since `base` needs a review, and its depth (AC-4, AC-5, AC-7, AC-8). The stage's `spec`
 * file is not a changed file. Skip only when `reviewSkip` is set, every changed file matches one of its globs, no
 * file is never-skip, there is no listed change, and the diff lines are at most its `maxLines`. At most 6 git calls.
 */
export function reviewPlan(dir: string, base: string, cfg: ReviewRuleConfig, listedCount: number, spec: string | null): ReviewPlan {
  // The paths and the line count both list the untracked files: one git call answers both.
  return reusingReads(() => decide(dir, base, cfg, listedCount, spec));
}

function decide(dir: string, base: string, cfg: ReviewRuleConfig, listedCount: number, spec: string | null): ReviewPlan {
  const files = taskDiffPaths(dir, base).filter((p) => p !== spec);
  const lines = diffLines(dir, base);
  const gitExec = files.length === 0 ? new Set<string>() : gitExecutables(dir, base);
  const neverSkip = files.some((p) => isNeverSkip(dir, p, gitExec));
  const rule = cfg.reviewSkip;
  const skip =
    rule !== null &&
    files.length > 0 &&
    !neverSkip &&
    listedCount === 0 &&
    lines <= rule.maxLines &&
    files.every((p) => rule.paths.some((g) => globMatch(g, p)));
  return { review: !skip, depth: !neverSkip && lines <= cfg.smallReviewLines ? "small" : "full" };
}
