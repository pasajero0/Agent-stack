/** More test data for the fix round of brief 20: a forged state, a refused resume, a run that stopped on an old test. */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { git, put, repo, writes, type Play } from "./cycle-fixtures.js";
import type { Json } from "./fixtures.js";
import { folderBytes, launch, resume, RID, stateFileOf } from "./resume-fixtures.js";

/** The state file with some keys replaced: what a role (or anyone) could write there. */
export function forge(dir: string, patch: Json, id = RID): void {
  const file = stateFileOf(dir, id);
  writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as Json), ...patch }, null, 2) + "\n");
}

export const lockOf = (dir: string): string => join(dir, ".claude/tmp/runs/lock");

/** A refused resume: exit 1, no role call, no lock left, and the run folder is byte for byte as it was. Gives the text. */
export async function refusedResume(dir: string, options: Parameters<typeof resume>[2] = {}, more: Parameters<typeof resume>[3] = {}): Promise<string> {
  const folder = join(".claude/tmp/workflow-runs", more.id ?? RID);
  const before = existsSync(join(dir, folder)) ? folderBytes(dir, folder) : null;
  const r = await resume(dir, { implementer: [writes(dir)] }, options, more);
  expect(r.code).toBe(1);
  expect(r.text).toContain("refused");
  expect(r.calls).toHaveLength(0);
  expect(existsSync(join(dir, folder)) ? folderBytes(dir, folder) : null).toEqual(before);
  expect(existsSync(lockOf(dir))).toBe(false);
  return r.text;
}

/** Old test files, committed on the base branch (git ignores `.agents/` and `.claude/` in a temp repo, not these). */
export function commitFiles(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) put(dir, name, text);
  git(dir, "add", "-A", "-f");
  git(dir, "commit", "-q", "-m", "test: old files");
}

/** A fake `.claude/bin/health` that prints `lines` and ends with exit `exit`; a file named in an `over limit:` line is made and committed. */
export function fakeHealth(dir: string, lines: string[], exit = 1, make = true): void {
  const files = (make ? lines : []).flatMap((l) => /over limit: (\S+) base .* broken$/.exec(l)?.[1] ?? []).filter((f) => !existsSync(join(dir, f)));
  for (const f of files) put(dir, f, "x\n");
  if (files.length > 0) {
    git(dir, "add", "-f", "--", ...files);
    git(dir, "commit", "-q", "-m", "chore: files of the norms");
  }
  const body = ["mkdir -p .claude/tmp", ...lines.map((l) => `echo "${l}"`), `exit ${exit}`].join("\n");
  put(dir, ".claude/bin/health", `#!/usr/bin/env bash\ncd "$(dirname "$0")/../.." || exit 2\n${body}\n`);
  chmodSync(join(dir, ".claude/bin/health"), 0o755);
}

export const BROKEN_LINES = [
  "health vs main — 1 changed code file(s)",
  "  maxFileLines       450    limit 300    BROKEN  src/big.ts",
  "  over limit: src/big.ts base 280 now 450 limit 300 broken",
  "SLO broken: maxFileLines — fix the code",
];

/** Waits until `check` is true; a test of a killed run uses it to see the point the cycle has reached. */
export async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !check(); i++) await new Promise((done) => setTimeout(done, 25));
  expect(check()).toBe(true);
}

/** A run whose writer changed the old test a.test.js: it stopped with `old-test`. */
export async function oldTestStop(extra: Record<string, string> = {}, play?: Play): Promise<string> {
  const dir = repo();
  commitFiles(dir, { "a.test.js": "t\n", ...extra });
  const change: Play = play ?? (() => (put(dir, "a.test.js", "changed\n"), { kind: "ok" }));
  const { answer } = await launch(dir, { implementer: [change] });
  expect(answer.kind === "stop" && answer.name).toBe("old-test");
  return dir;
}
