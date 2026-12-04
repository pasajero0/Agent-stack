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
 * One warning line when `projectDir` is this package's own repository and `dist/index.js` is older than the newest
 * file under `src/`; null otherwise (another repository, no build yet, no source, or anything unreadable).
 */
export function staleBuildWarning(projectDir: string): string | null {
  try {
    const pkg: unknown = JSON.parse(readFileSync(join(projectDir, "package.json"), "utf8"));
    if (typeof pkg !== "object" || pkg === null || (pkg as { name?: unknown }).name !== PACKAGE_NAME) return null;
    const built = join(projectDir, "dist", "index.js");
    const src = join(projectDir, "src");
    if (!existsSync(built) || !existsSync(src)) return null;
    if (newestUnder(src) <= statSync(built).mtimeMs) return null;
    return "Warning: the driver runs an old build: dist/index.js is older than src/. Rebuild with `pnpm build`, then start again.";
  } catch {
    return null;
  }
}
