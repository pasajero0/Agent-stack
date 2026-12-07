/** Defects 133 and 134: inside a read-only block the driver asks git the same question once. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  return { ...real, spawnSync: vi.fn(real.spawnSync) };
});

import { git as fixtureGit, write } from "../hooks/fixture.js";
import { git, reusingReads } from "../../src/run/git.js";

const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fresh(): string {
  const dir = mkdtempSync(join(tmpdir(), "agent-stack-git-reuse-"));
  dirs.push(dir);
  fixtureGit(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  fixtureGit(dir, "add", "-A");
  fixtureGit(dir, "commit", "-q", "-m", "chore: base");
  vi.mocked(spawnSync).mockClear();
  return dir;
}

const calls = (): number => vi.mocked(spawnSync).mock.calls.filter((c) => c[0] === "git").length;
const STATUS = ["status", "--porcelain"];

describe("reusingReads", () => {
  it("asks git once for the same read inside the block, and gives the same answer", () => {
    const dir = fresh();
    const [a, b] = reusingReads(() => [git(dir, STATUS), git(dir, STATUS)]);
    expect(b).toEqual(a);
    expect(calls()).toBe(1);
  });

  it("asks again for other arguments and for another folder", () => {
    const one = fresh();
    const two = fresh();
    reusingReads(() => {
      git(one, STATUS);
      git(two, STATUS);
      git(one, ["rev-parse", "HEAD"]);
    });
    expect(calls()).toBe(3);
  });

  it("asks again outside a block and after the block ends", () => {
    const dir = fresh();
    git(dir, STATUS);
    git(dir, STATUS);
    reusingReads(() => git(dir, STATUS));
    write(dir, "new.txt", "new\n");
    expect(reusingReads(() => git(dir, STATUS)).stdout).toContain("new.txt");
    expect(git(dir, STATUS).stdout).toContain("new.txt");
    expect(calls()).toBe(5);
  });

  it("asks again after a git command that can change the tree, the index or a ref", () => {
    const dir = fresh();
    write(dir, "new.txt", "new\n");
    reusingReads(() => {
      expect(git(dir, STATUS).stdout).toContain("?? new.txt");
      git(dir, ["add", "new.txt"]);
      expect(git(dir, STATUS).stdout).toContain("A  new.txt");
      const branch = ["symbolic-ref", "--quiet", "--short", "HEAD"];
      expect(git(dir, branch).stdout.trim()).toBe("main");
      git(dir, ["symbolic-ref", "HEAD", "refs/heads/other"]);
      expect(git(dir, branch).stdout.trim()).toBe("other");
    });
  });

  it("never reuses a call with input or its own environment", () => {
    const dir = fresh();
    reusingReads(() => {
      git(dir, STATUS, undefined, { LC_ALL: "C" });
      git(dir, STATUS, undefined, { LC_ALL: "C" });
      git(dir, ["cat-file", "--batch-check"], "HEAD\n");
      git(dir, ["cat-file", "--batch-check"], "HEAD\n");
    });
    expect(calls()).toBe(4);
  });

  it("keeps the answers for the outer block after a nested one, and drops them when the block throws", () => {
    const dir = fresh();
    reusingReads(() => {
      reusingReads(() => git(dir, STATUS));
      git(dir, STATUS);
    });
    expect(calls()).toBe(1);
    expect(() =>
      reusingReads(() => {
        git(dir, STATUS);
        throw new Error("stop");
      }),
    ).toThrow("stop");
    git(dir, STATUS);
    expect(calls()).toBe(3);
  });
});
