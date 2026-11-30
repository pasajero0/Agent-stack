/**
 * watch1, engine halves of AC-9 and AC-14: the mark check runs through `ctx.processes` at every start and resume;
 * a reason turns cleanup off (one line, `run.cleanupOff`), a pass removes `cleanupOff`. AC-5, AC-16 (call half) and
 * AC-22: the watch and cleanup around a claude call.
 * Spec: docs/specs/watch1/SPEC.md, "Cleanup off", "Engine options" and "Where cleanup runs".
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import { cleanupLine, type ProcEntry, type ProcessIo } from "../../src/run/leftovers.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

/** watch1 AC-16: `sandbox.on` makes `callClaude` see an outer sandbox (the refusal case); off for every other test. */
const sandbox = vi.hoisted(() => ({ on: false }));
vi.mock("../../src/run/outer-sandbox.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/run/outer-sandbox.js")>();
  return {
    ...real,
    insideOuterSandbox: (env: Readonly<Record<string, string | undefined>>): boolean => sandbox.on || real.insideOuterSandbox(env),
  };
});

beforeAll(makeFakeExecutable);
afterEach(() => {
  sandbox.on = false;
  vi.unstubAllEnvs();
  cleanupProjects();
});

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

/** The leftover a marked fake shows: not a child of the driver, out of the call's group, with the own token. */
const LEFT = 4_000_001;
const LEFT_NAME = "node (vitest 9)";

/**
 * A process io whose readings show one entry with this run's own token while the run is at `implement:Q1`, until the
 * fake `kill` gets its pid. The mark check passes.
 */
function markedIo(r: Repo): FakeIo {
  let killed = false;
  const listing = (): ProcEntry[] => {
    if (killed) return [];
    let run;
    try {
      run = r.run();
    } catch {
      return [];
    }
    if (run.next !== "implement:Q1") return [];
    return [
      {
        pid: LEFT,
        ppid: 1,
        pgid: LEFT,
        zombie: false,
        ageSec: 12,
        name: LEFT_NAME,
        owner: `${run.id}:${process.pid}`,
        start: "Tue Nov 3 04:05:06 2026",
      },
    ];
  };
  return {
    read: vi.fn<ProcessIo["read"]>(() => listing()),
    readAsync: vi.fn<ProcessIo["readAsync"]>(async () => listing()),
    kill: vi.fn<ProcessIo["kill"]>((pid) => {
      if (pid === LEFT) killed = true;
    }),
    markCheck: vi.fn<ProcessIo["markCheck"]>(() => null),
  };
}

const cleanupLines = (r: Repo): string[] => r.out.filter((l) => l.startsWith("Cleanup after "));
const progressLog = (r: Repo): string => readFileSync(join(r.dir, ".claude/tmp/runs", r.run().id, "progress.log"), "utf8");
const readings = (io: FakeIo): number => io.read.mock.calls.length + io.readAsync.mock.calls.length;

/** Checks the one call record of the marked fake: in the run file, in the output once, in progress.log. */
function expectCallRecord(r: Repo, io: FakeIo): void {
  const cleanups = r.run().cleanups ?? [];
  expect(cleanups).toHaveLength(1);
  const rec = cleanups[0];
  if (!rec) throw new Error("no cleanup record");
  expect(rec).toMatchObject({ when: "call", step: "implement:Q1", count: 1, failed: 0, killed: [{ name: LEFT_NAME, ageSec: 12 }] });
  expect(io.kill).toHaveBeenCalledWith(LEFT);
  expect(cleanupLines(r)).toEqual([cleanupLine(rec)]);
  expect(progressLog(r)).toContain(cleanupLine(rec));
}

/** A result the fake claude prints for an `error_during_execution` ending (exec-error). */
const execError = {
  expectRole: "implement",
  stdout: { type: "result", subtype: "error_during_execution", is_error: true, num_turns: 3, total_cost_usd: 0.01 },
};

describe("watch1 AC-5: cleanup after a claude call", () => {
  it("watch1 AC-5: an ok call adds one record when call at implement:Q1 with count 1, and kill got the pid", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = markedIo(r);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "quick", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(io.readAsync).toHaveBeenCalled();
    expectCallRecord(r, io);
  });

  it("watch1 AC-5: an exec-error call adds one record when call at implement:Q1 with count 1, and kill got the pid", async () => {
    const r = repo();
    // The second attempt goes to opus (the routing escalates after a failed attempt).
    r.script([execError, impl({ model: "opus", writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = markedIo(r);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "quick", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(r.run().tasks[0]?.lastFeedback ?? "").toContain("error during execution");
    expectCallRecord(r, io);
  });

  it("watch1 AC-5: an abort while the call runs adds one record when call, and the run is written interrupted", async () => {
    const r = repo();
    r.script([{ ...impl({ writes: { "late.txt": "x\n" } }), sleepMs: 5000 }]);
    const io = markedIo(r);
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 800);
    expect(await startRun({ ...r.opts({ signal: ac.signal }), processes: io, mode: "quick", description: DESC })).toBe(1);
    expect(text(r)).toContain("Interrupted at implement:Q1");
    const run = r.run();
    expect(run.status).toBe("running");
    expect(run.next).toBe("implement:Q1");
    expectCallRecord(r, io);
  });
});

describe("watch1 AC-22: a throw from callClaude after the spawn", () => {
  it(
    "watch1 AC-22: the call folder cannot be written: the watch stops, kill got the marked entry, no reading after the error",
    async () => {
      const r = repo();
      // The fake puts a file where the call folder goes, so callClaude throws when it writes the call record.
      const blockCalls = 'd=".claude/tmp/runs/$AGENT_STACK_RUN"; rm -rf "$d/calls"; : > "$d/calls"';
      r.script([impl({ exec: blockCalls })]);
      const io = markedIo(r);
      await expect(startRun({ ...r.opts(), processes: io, mode: "quick", description: DESC })).rejects.toThrow();
      expect(io.kill).toHaveBeenCalledWith(LEFT);
      expect(r.run().cleanups).toMatchObject([{ when: "call", step: "implement:Q1", count: 1 }]);
      const after = readings(io);
      // Longer than the 2 s gap of the watch: a watch still running would start a reading.
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      expect(readings(io)).toBe(after);
    },
    60_000
  );
});

describe("watch1 AC-16: no spawn, no watch (call half)", () => {
  it("watch1 AC-16: the no-token refusal with the outer sandbox on starts no watch and makes no reading", async () => {
    sandbox.on = true;
    vi.stubEnv("HOME", mkdtempSync(join(tmpdir(), "watch1-home-")));
    for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) vi.stubEnv(k, "");
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = markedIo(r);
    expect(await startRun({ ...r.opts(), processes: io, mode: "quick", description: DESC })).toBe(1);
    expect(text(r)).toContain("claude setup-token");
    expect(r.logged()).toEqual([]);
    expect(io.read).not.toHaveBeenCalled();
    expect(io.readAsync).not.toHaveBeenCalled();
    expect(io.kill).not.toHaveBeenCalled();
    expect(r.run().cleanups).toBeUndefined();
  });
});
