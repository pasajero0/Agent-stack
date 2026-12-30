import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLock, releaseLock, takeOverLock } from "../../src/runner/lock-file.js";
import { acquireLock } from "../../src/shared/run-mark.js";
import { RunError } from "../../src/shared/errors.js";

/** When set, the next hard link fails with this code; else linkSync is the real one. */
const link = vi.hoisted(() => ({ failWith: null as string | null }));
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  const linkSync: typeof real.linkSync = (from, to) => {
    const code = link.failWith;
    link.failWith = null;
    if (code !== null) throw Object.assign(new Error(`link failed: ${code}`), { code });
    real.linkSync(from, to);
  };
  return { ...real, linkSync };
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-lockfile-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const lockFile = () => join(dir, ".claude", "tmp", "runs", "lock");
const DEAD_PID = 2 ** 22 + 12345;

describe("lock", () => {
  it("v04 AC-50: acquireLock is exclusive and stores id and pid", () => {
    expect(acquireLock(dir, "r-20261118-000011", 111)).toBe(true);
    expect(acquireLock(dir, "r-20261118-000012", 222)).toBe(false);
    expect(readLock(dir)).toEqual({ id: "r-20261118-000011", pid: 111 });
    releaseLock(dir);
    expect(readLock(dir)).toBeNull();
    expect(acquireLock(dir, "r-20261118-000012", 222)).toBe(true);
  });

  it("v04 AC-50: acquireLock leaves only a complete lock and no temp files", () => {
    expect(acquireLock(dir, "r-20261118-000011", 111)).toBe(true);
    expect(acquireLock(dir, "r-20261118-000012", 222)).toBe(false);
    expect(readdirSync(join(dir, ".claude", "tmp", "runs"))).toEqual(["lock"]);
    expect(JSON.parse(readFileSync(lockFile(), "utf8"))).toEqual({ id: "r-20261118-000011", pid: 111 });
  });

  it("driverout1 AC-5: a malformed run id is refused and makes no lock", () => {
    expect(() => acquireLock(dir, "../r-1", 111)).toThrow(RunError);
    expect(readLock(dir)).toBeNull();
    expect(existsSync(lockFile())).toBe(false);
  });

  it("driverout1 AC-5: a link error other than EEXIST is thrown, it is not read as a taken lock", () => {
    link.failWith = "EPERM";
    expect(() => acquireLock(dir, "r-20261118-000011", 111)).toThrow("link failed: EPERM");
    expect(readdirSync(join(dir, ".claude", "tmp", "runs"))).toEqual([]);
  });

  it("v04 AC-30: takeOverLock replaces the lock's pid and leaves no temp or stale file", () => {
    acquireLock(dir, "r-20261118-000011", DEAD_PID);
    takeOverLock(dir, "r-20261118-000011", process.pid, { id: "r-20261118-000011", pid: DEAD_PID });
    expect(readLock(dir)).toEqual({ id: "r-20261118-000011", pid: process.pid });
    expect(readdirSync(join(dir, ".claude", "tmp", "runs"))).toEqual(["lock"]);
  });

  it("v04 AC-30: two takeovers of the same stale lock: only the first wins, the second is a RunError(1)", () => {
    acquireLock(dir, "r-20261118-000011", DEAD_PID);
    const stale = readLock(dir);
    if (!stale) throw new Error("no lock");
    // Both resumers saw the same stale lock; the first takes it over.
    takeOverLock(dir, "r-20261118-000011", 111, stale);
    let err: unknown;
    try {
      takeOverLock(dir, "r-20261118-000011", 222, stale);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RunError);
    expect(err instanceof RunError && err.exitCode).toBe(1);
    expect(readLock(dir)).toEqual({ id: "r-20261118-000011", pid: 111 });
    expect(readdirSync(join(dir, ".claude", "tmp", "runs"))).toEqual(["lock"]);
  });

  it("v04 AC-30: takeOverLock with no lock left to take over is a RunError(1)", () => {
    expect(() => takeOverLock(dir, "r-20261118-000011", 111, { id: "r-20261118-000011", pid: DEAD_PID })).toThrow(RunError);
    expect(readLock(dir)).toBeNull();
  });

  it("readLock is null for a malformed lock or a pid that is not a positive integer", () => {
    for (const body of ["{nope", "", JSON.stringify({ id: "r-20261118-000011" }), JSON.stringify({ id: 1, pid: 5 })]) {
      mkdirSync(join(dir, ".claude", "tmp", "runs"), { recursive: true });
      writeFileSync(lockFile(), body);
      expect(readLock(dir), body).toBeNull();
    }
    for (const pid of [0, -1, 1.5, "123", null]) {
      writeFileSync(lockFile(), JSON.stringify({ id: "r-20261118-000011", pid }));
      expect(readLock(dir), String(pid)).toBeNull();
    }
  });
});
