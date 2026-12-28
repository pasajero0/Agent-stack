import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { watch, watchedChange } from "../../src/guards/watch.js";
import { execFileSync } from "../child-env.js";

const dirs: string[] = [];

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "watch-cw-"));
  dirs.push(dir);
  const git = (...args: string[]): void => void execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("config", "commit.gpgsign", "false");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "chore: start");
  return dir;
}

const worktreeConfig = (dir: string): string => join(dir, ".git", "config.worktree");

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("watch: config.worktree is read by its keys", () => {
  it("a missing file and an empty file give the same watch", () => {
    const dir = repo();
    const was = watch(dir);
    writeFileSync(worktreeConfig(dir), "");
    expect(watchedChange(dir, was)).toBeNull();
  });

  it("a key added to the file gives a reason that names the file and the key", () => {
    const dir = repo();
    const was = watch(dir);
    writeFileSync(worktreeConfig(dir), "[core]\n\thooksPath = /evil\n");
    const reason = watchedChange(dir, was);
    expect(reason).toContain("config.worktree (core.hookspath)");
  });

  it("a changed value of a key gives a reason", () => {
    const dir = repo();
    writeFileSync(worktreeConfig(dir), "[alias]\n\tzz = status\n");
    const was = watch(dir);
    writeFileSync(worktreeConfig(dir), "[alias]\n\tzz = log\n");
    const reason = watchedChange(dir, was);
    expect(reason).toContain("config.worktree (alias.zz)");
  });
});
