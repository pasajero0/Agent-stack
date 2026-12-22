/** Temp git repos for the tests of the check config and manifest rules of the guards. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, write } from "../hooks/fixture.js";

const temps: string[] = [];

export function cleanRepos(): void {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}

export const sh = (dir: string, ...args: string[]): string => git(dir, ...args).trim();

/** A repo whose base commit holds `files`; returns the dir and the base sha. */
export function based(files: Record<string, string>): { dir: string; base: string } {
  const dir = mkdtempSync(join(tmpdir(), "agent-stack-guards-"));
  temps.push(dir);
  git(dir, "init", "-q", "-b", "main");
  for (const [p, c] of Object.entries(files)) write(dir, p, c);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "test: base");
  return { dir, base: sh(dir, "rev-parse", "HEAD") };
}

/** The paths that differ from `base`, new files too, sorted. */
export function changedPaths(dir: string, base: string): string[] {
  const lines = `${git(dir, "diff", "--name-only", base)}${git(dir, "ls-files", "--others", "--exclude-standard")}`;
  return [...new Set(lines.split("\n").filter((l) => l !== ""))].sort();
}
