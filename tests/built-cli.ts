/**
 * A private build of the CLI for a test that must run the built command. A clean checkout has no `dist/`, and
 * `pnpm test:fast` runs before `pnpm build`, so such a test builds its own copy under node_modules/.cache.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "./child-env.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Builds with tsup into a new folder; returns the folder and the path of its `bin/cli.mjs`. */
export function buildCli(prefix: string): { dir: string; bin: string } {
  const cache = join(repoRoot, "node_modules", ".cache");
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, prefix));
  execFileSync("pnpm", ["exec", "tsup", "--out-dir", join(dir, "dist")], { cwd: repoRoot, stdio: "pipe" });
  mkdirSync(join(dir, "bin"));
  copyFileSync(join(repoRoot, "bin", "cli.mjs"), join(dir, "bin", "cli.mjs"));
  for (const d of ["mcp", "templates"]) symlinkSync(join(repoRoot, d), join(dir, d));
  return { dir, bin: join(dir, "bin", "cli.mjs") };
}

/** Removes the folder that `buildCli` made. */
export function removeBuild(dir: string): void {
  if (dir) rmSync(dir, { recursive: true, force: true });
}
