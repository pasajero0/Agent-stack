/** Q1: `agent-stack run` from this package's own repository, with a build older than the source. */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const PACKAGE_NAME = "@pasajero_0/agent-stack";

/** The newest modification time (ms) of a file under `dir`, or 0 when there is none. */
function newestUnder(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestUnder(p) : statSync(p).mtimeMs);
  }
  return newest;
}

/**
 * The build of this package's own repository against its source: `old` when `dist/index.js` is older than the newest
 * file under `src/`, `none` when it is not there. null for a current build, another repository, no source, or anything
 * unreadable.
 */
function buildState(projectDir: string): "old" | "none" | null {
  try {
    const pkg: unknown = JSON.parse(readFileSync(join(projectDir, "package.json"), "utf8"));
    if (typeof pkg !== "object" || pkg === null || (pkg as { name?: unknown }).name !== PACKAGE_NAME) return null;
    const built = join(projectDir, "dist", "index.js");
    const src = join(projectDir, "src");
    if (!existsSync(src)) return null;
    if (!existsSync(built)) return "none";
    return newestUnder(src) > statSync(built).mtimeMs ? "old" : null;
  } catch {
    return null;
  }
}

/** One warning line when the build is old; null otherwise, also when there is no build yet. */
export function staleBuildWarning(projectDir: string): string | null {
  if (buildState(projectDir) !== "old") return null;
  return "Warning: the driver runs an old build: dist/index.js is older than src/. Rebuild with `pnpm build`, then start again.";
}

/**
 * Defect 122: true when the task checks must build first. A missing build counts too: a red build leaves no
 * `dist/index.js` (tsup `clean`), and the next attempt must build again.
 */
export function needsBuild(projectDir: string): boolean {
  return buildState(projectDir) !== null;
}
