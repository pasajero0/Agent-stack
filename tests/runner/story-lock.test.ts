/** story1 AC-33: two calls never take over one dead lock: the lock that was moved must be the one that was judged dead. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const hook = vi.hoisted(() => ({ before: undefined as (() => void) | undefined }));

vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>();
  return {
    ...real,
    renameSync: (from: string, to: string): void => {
      hook.before?.();
      real.renameSync(from, to);
    },
  };
});

const { takeStoryLock } = await import("../../src/runner/story-lock.js");

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("story1 AC-33: a lock that another call took after it was judged dead", () => {
  it("story1 AC-33: this call is refused, and the lock of the other call stays with its text", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-lock-"));
    made.push(dir);
    const folder = join(dir, ".claude/tmp/workflow-runs");
    mkdirSync(folder, { recursive: true });
    const file = join(folder, "story.lock");
    writeFileSync(file, "not json");
    const other = JSON.stringify({ pid: process.pid, plan: "r-20261217-090001" });
    hook.before = () => {
      hook.before = undefined;
      writeFileSync(file, other);
    };
    const r = takeStoryLock(dir, "r-20261217-090000");
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain("another story command took the lock first");
    expect(readFileSync(file, "utf8")).toBe(other);
  });
});
