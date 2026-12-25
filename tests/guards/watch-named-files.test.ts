import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { watch, watchedChange } from "../../src/guards/watch.js";

const dirs: string[] = [];

function repo(watched?: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "watch-nf-"));
  dirs.push(dir);
  const git = (...args: string[]): void => void execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "chore: start");
  if (watched !== undefined) {
    mkdirSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ run: { watchedFiles: watched } }));
  }
  return dir;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("watch: files named in gates.json run.watchedFiles", () => {
  it("a change of a named file gives a reason that names it", () => {
    const dir = repo(["scripts/arch-baseline.json"]);
    mkdirSync(join(dir, "scripts"));
    writeFileSync(join(dir, "scripts", "arch-baseline.json"), "{}");
    const was = watch(dir);
    writeFileSync(join(dir, "scripts", "arch-baseline.json"), '{"a":1}');
    expect(watchedChange(dir, was)).toContain("scripts/arch-baseline.json");
  });

  it("no key gives the same watch as before", () => {
    const dir = repo();
    const was = watch(dir);
    writeFileSync(join(dir, "baseline.json"), "{}");
    expect(watchedChange(dir, was)).toBeNull();
    expect([...was.files.keys()].some((k) => k.includes("baseline"))).toBe(false);
  });

  it("an absolute entry and an entry with '..' are ignored", () => {
    const outside = mkdtempSync(join(tmpdir(), "watch-nf-out-"));
    dirs.push(outside);
    const abs = join(outside, "abs.json");
    const up = join(outside, "up.json");
    const mid = join(outside, "mid.json");
    for (const f of [abs, up, mid]) writeFileSync(f, "{}");
    const dir = repo([]);
    mkdirSync(join(dir, "a")); // so the path 'a/../…' also exists on the disk
    // Real relative paths from the project to the outside files: each starts with '../', so each resolves to a file that exists.
    const upRel = relative(dir, up);
    const midRel = `a/../${relative(dir, mid)}`;
    expect(upRel.startsWith("..")).toBe(true);
    expect(existsSync(resolve(dir, midRel))).toBe(true);
    writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ run: { watchedFiles: [abs, upRel, midRel] } }));
    const was = watch(dir);
    for (const f of [abs, up, mid]) writeFileSync(f, '{"a":1}');
    expect(watchedChange(dir, was)).toBeNull();
    expect([...was.files.keys()].some((k) => /abs\.json|up\.json|mid\.json/.test(k))).toBe(false);
  });

  it("a named file that appears gives a reason", () => {
    const dir = repo(["eslint-suppressions.json"]);
    const was = watch(dir);
    writeFileSync(join(dir, "eslint-suppressions.json"), "{}");
    expect(watchedChange(dir, was)).toContain("eslint-suppressions.json");
  });
});
