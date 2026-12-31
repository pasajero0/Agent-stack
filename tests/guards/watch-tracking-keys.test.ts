/** Defect 287: the keys that a push with upstream tracking writes are no change; every unusual value still is. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { watch, watchedChange } from "../../src/guards/watch.js";
import { execFileSync } from "../child-env.js";

const dirs: string[] = [];
const BRANCH = "release/0.7.7";

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "watch-track-"));
  dirs.push(dir);
  const git = (...args: string[]): void => void execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("config", "commit.gpgsign", "false");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "chore: start");
  git("config", "remote.origin.url", "https://example.com/a.git");
  return dir;
}

const config = (dir: string, ...args: string[]): void => void execFileSync("git", ["config", ...args], { cwd: dir, stdio: "ignore" });

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("watch: the usual keys of upstream tracking", () => {
  it("the remote and the merge key of a branch with dots and slashes give no change", () => {
    const dir = repo();
    const was = watch(dir);
    config(dir, `branch.${BRANCH}.remote`, "origin");
    config(dir, `branch.${BRANCH}.merge`, `refs/heads/${BRANCH}`);
    expect(watchedChange(dir, was)).toBeNull();
  });

  it.each([
    ["merge: another branch", `branch.${BRANCH}.merge`, "refs/heads/other"],
    ["merge: the name in another case", `branch.${BRANCH}.merge`, "refs/heads/Release/0.7.7"],
    ["merge: a prefix of the name", `branch.${BRANCH}.merge`, "refs/heads/release/0.7"],
    ["remote: a remote with no url", `branch.${BRANCH}.remote`, "nourl"],
    ["remote: a url", `branch.${BRANCH}.remote`, "https://evil.example/x.git"],
    ["remote: a path", `branch.${BRANCH}.remote`, "/tmp/evil"],
  ])("an unusual value (%s) gives a change that names the key", (_n, key, value) => {
    const dir = repo();
    const was = watch(dir);
    config(dir, key, value);
    expect(watchedChange(dir, was)).toContain(`(${key})`);
  });

  it.each([
    ["merge", `branch.${BRANCH}.merge`, `refs/heads/${BRANCH}`],
    ["remote", `branch.${BRANCH}.remote`, "origin"],
  ])("two values of the %s key give a change that names the key", (_n, key, value) => {
    const dir = repo();
    const was = watch(dir);
    config(dir, key, value);
    config(dir, "--add", key, value);
    expect(watchedChange(dir, was)).toContain(`(${key})`);
  });

  it("a change from a usual value to an unusual one, and back, gives a change", () => {
    const dir = repo();
    const key = `branch.${BRANCH}.merge`;
    config(dir, key, `refs/heads/${BRANCH}`);
    const usual = watch(dir);
    config(dir, key, "refs/heads/other");
    expect(watchedChange(dir, usual)).toContain(`(${key})`);
    const unusual = watch(dir);
    config(dir, key, `refs/heads/${BRANCH}`);
    expect(watchedChange(dir, unusual)).toContain(`(${key})`);
  });

  it("a role that adds a new remote url and points a branch to it gives a change for the url key", () => {
    const dir = repo();
    const was = watch(dir);
    config(dir, "remote.evil.url", "https://evil.example/x.git");
    config(dir, `branch.${BRANCH}.remote`, "evil");
    expect(watchedChange(dir, was)).toContain("(remote.evil.url)");
  });

  it("the other keys of a branch stay watched", () => {
    const dir = repo();
    const was = watch(dir);
    config(dir, `branch.${BRANCH}.pushRemote`, "origin");
    expect(watchedChange(dir, was)).toContain(`(branch.${BRANCH}.pushremote)`);
  });
});
