/**
 * watch1, engine halves of AC-9 and AC-14: the mark check runs through `ctx.processes` at every start and resume;
 * a reason turns cleanup off (one line, `run.cleanupOff`), a pass removes `cleanupOff`.
 * Spec: docs/specs/watch1/SPEC.md, "Cleanup off" and "Engine options".
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import type { ProcessIo } from "../../src/run/leftovers.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const SANDBOX = "ps failed: sysmon request failed with error: sysmond service not found";
const INVISIBLE = "the driver's child is not visible in the process list";

interface FakeIo extends ProcessIo {
  read: ReturnType<typeof vi.fn<ProcessIo["read"]>>;
  readAsync: ReturnType<typeof vi.fn<ProcessIo["readAsync"]>>;
  markCheck: ReturnType<typeof vi.fn<ProcessIo["markCheck"]>>;
}

/** A process io whose mark check gives `reason`; a reading would give an empty list, and a test checks there is none. */
function fakeIo(reason: string | null): FakeIo {
  return {
    read: vi.fn<ProcessIo["read"]>(() => []),
    readAsync: vi.fn<ProcessIo["readAsync"]>(async () => []),
    kill: vi.fn<ProcessIo["kill"]>(),
    markCheck: vi.fn<ProcessIo["markCheck"]>(() => reason),
  };
}

const offLines = (r: Repo): string[] => r.out.filter((l) => l.startsWith("Cleanup is off: "));
const runFileOff = (r: Repo): unknown => JSON.parse(readFileSync(join(r.dir, ".claude/tmp/runs", r.run().id, "run.json"), "utf8")).cleanupOff;

/** A quick run whose base-check fails, so it stops at once; `.git/base-ok` lets a resume go on. */
const stopping = (): Repo => repo({ test: "test -f .git/base-ok" });

describe("watch1 AC-9: the mark check at start and resume", () => {
  it("watch1 AC-9: a run started with a failing mark check has cleanupOff; a resume with a passing one removes it", async () => {
    const r = stopping();
    const failing = fakeIo(SANDBOX);
    expect(await startRun({ ...r.opts(), processes: failing, mode: "quick", description: DESC })).toBe(1);
    expect(failing.markCheck).toHaveBeenCalledTimes(1);
    expect(r.run().cleanupOff).toBe(SANDBOX);
    expect(runFileOff(r)).toBe(SANDBOX);

    const passing = fakeIo(null);
    expect(await resumeRun({ ...r.opts(), processes: passing })).toBe(1);
    expect(passing.markCheck).toHaveBeenCalledTimes(1);
    expect(r.run().cleanupOff).toBeUndefined();
    expect(runFileOff(r)).toBeUndefined();
  });

  it("watch1 AC-9: a passing mark check at start prints no line and sets no cleanupOff", async () => {
    const r = stopping();
    const io = fakeIo(null);
    expect(await startRun({ ...r.opts(), processes: io, mode: "quick", description: DESC })).toBe(1);
    expect(io.markCheck).toHaveBeenCalledTimes(1);
    expect(offLines(r)).toEqual([]);
    expect(r.run().cleanupOff).toBeUndefined();
  });

  it("watch1 AC-9: the mark check runs before the first step", async () => {
    const r = stopping();
    const io = fakeIo(null);
    io.markCheck.mockImplementation(() => {
      expect(text(r)).not.toContain("->");
      return null;
    });
    await startRun({ ...r.opts(), processes: io, mode: "quick", description: DESC });
    expect(io.markCheck).toHaveBeenCalledTimes(1);
  });
});

describe("watch1 AC-14: a reason turns cleanup off for this io", () => {
  for (const reason of [SANDBOX, INVISIBLE]) {
    it(`watch1 AC-14: "${reason}" prints the line once, sets cleanupOff, reads nothing and the run goes on`, async () => {
      const r = repo();
      r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
      const io = fakeIo(reason);
      const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "quick", description: DESC });
      expect(code, text(r)).toBe(0);
      expect(offLines(r)).toEqual([
        `Cleanup is off: the driver cannot read the process list here (${reason}). It cannot find processes this run leaves behind. Run the driver from a terminal outside the sandbox.`,
      ]);
      expect(r.run().cleanupOff).toBe(reason);
      expect(r.run().status).toBe("finished");
      expect(io.read).not.toHaveBeenCalled();
      expect(io.readAsync).not.toHaveBeenCalled();
      expect(text(r)).not.toMatch(/Cleanup after/);
    });
  }

  it("watch1 AC-14: a second run in the same process with the same io prints the line and sets cleanupOff again", async () => {
    const io = fakeIo(SANDBOX);
    for (let i = 0; i < 2; i++) {
      const r = repo();
      r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
      expect(await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "quick", description: DESC }), text(r)).toBe(0);
      expect(offLines(r)).toHaveLength(1);
      expect(r.run().cleanupOff).toBe(SANDBOX);
    }
    expect(io.read).not.toHaveBeenCalled();
    expect(io.readAsync).not.toHaveBeenCalled();
  });

  it("watch1 AC-14: once an io is off, a later mark check on it never passes", async () => {
    const r = stopping();
    const io = fakeIo(SANDBOX);
    expect(await startRun({ ...r.opts(), processes: io, mode: "quick", description: DESC })).toBe(1);
    io.markCheck.mockImplementation(() => null);
    expect(await resumeRun({ ...r.opts(), processes: io })).toBe(1);
    expect(r.run().cleanupOff).toBe(SANDBOX);
  });

  it("watch1 AC-14: a fake that is off does not turn cleanup off for another io", async () => {
    const off = fakeIo(SANDBOX);
    const rOff = stopping();
    await startRun({ ...rOff.opts(), processes: off, mode: "quick", description: DESC });
    const r = stopping();
    await startRun({ ...r.opts(), processes: fakeIo(null), mode: "quick", description: DESC });
    expect(r.run().cleanupOff).toBeUndefined();
  });

  it("watch1 AC-14: groups are still killed and no cleanup line is printed while cleanup is off", async () => {
    // The check starts a background sleep in its group, then runs past the timeout; the group kill takes both.
    const cmd = "sleep 60 & echo $! > .git/bg.pid; sleep 60";
    const r = repo({ test: cmd, run: { checkTimeoutMin: 0.01 } });
    r.script([impl({ writes: { "notes.txt": "n\n" } })]);
    const io = fakeIo(SANDBOX);
    expect(await startRun({ ...r.opts(), processes: io, mode: "quick", description: DESC })).toBe(1);
    expect(text(r)).toMatch(/timed out after .*checkTimeoutMin/);
    const pid = Number(readFileSync(join(r.dir, ".git", "bg.pid"), "utf8").trim());
    await vi.waitFor(() => {
      expect(() => process.kill(pid, 0)).toThrow();
    }, { timeout: 3_000 });
    expect(text(r)).not.toMatch(/Cleanup after/);
    expect(io.read).not.toHaveBeenCalled();
    expect(io.readAsync).not.toHaveBeenCalled();
  });
});
