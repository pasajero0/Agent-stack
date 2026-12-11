import { execFileSync } from "../child-env.js";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { git } from "../../src/run/adapters/git/git.js";
import { withTempIndex } from "../../src/run/adapters/git/git-index.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-tmpidx-"));
  const run = (...a: string[]) => execFileSync("git", a, { cwd: dir });
  run("init", "-q");
  run("config", "user.email", "t@example.com");
  run("config", "user.name", "t");
  writeFileSync(join(dir, "a.txt"), "a\n");
  run("add", "a.txt");
  run("commit", "-q", "-m", "init");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const ours = (): string[] => readdirSync(tmpdir()).filter((n) => n.startsWith("agent-stack-index-"));

describe("withTempIndex", () => {
  it("S1 AC-1: the real index is untouched and the temp folder is gone after fn returns", () => {
    writeFileSync(join(dir, "b.txt"), "b\n");
    const before = readFileSync(join(dir, ".git", "index"));
    const folders = ours();
    const names = withTempIndex(dir, "index", (g) => {
      expect(g(["add", "-A", "--", "."]).ok).toBe(true);
      return g(["ls-files"]).stdout.trim().split("\n");
    });
    expect(names).toEqual(["a.txt", "b.txt"]);
    expect(readFileSync(join(dir, ".git", "index")).equals(before)).toBe(true);
    expect(git(dir, ["ls-files"]).stdout.trim()).toBe("a.txt");
    expect(ours()).toEqual(folders);
  });

  it("S1 AC-2: the temp folder is gone after fn throws", () => {
    const folders = ours();
    expect(() =>
      withTempIndex(dir, "HEAD", () => {
        throw new Error("boom");
      })
    ).toThrow("boom");
    expect(ours()).toEqual(folders);
  });

  it("S1 AC-3: seed HEAD starts from HEAD, not from the real index", () => {
    writeFileSync(join(dir, "b.txt"), "b\n");
    git(dir, ["add", "b.txt"]);
    const names = withTempIndex(dir, "HEAD", (g) => g(["ls-files"]).stdout.trim());
    expect(names).toBe("a.txt");
  });

  it("S1 AC-4: an index file path is removed after fn", () => {
    const file = join(dir, "x.index");
    withTempIndex(dir, "HEAD", (g) => g(["status", "--porcelain"]), file);
    expect(existsSync(file)).toBe(false);
  });
});
