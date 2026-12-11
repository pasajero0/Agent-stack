/**
 * watch1, engine halves of AC-9 and AC-14: the mark check runs through `ctx.processes` at every start and resume;
 * a reason turns cleanup off (one line, `run.cleanupOff`), a pass removes `cleanupOff`. AC-5, AC-16 (call half) and
 * AC-22: the watch and cleanup around a claude call. AC-6, AC-15 and AC-16 (check half): the same around a check.
 * AC-7, AC-8 and AC-19: the first signal, and the driver's end while a watch runs (the live watch registry).
 * Spec: docs/specs/watch1/SPEC.md, "Cleanup off", "Engine options" and "Where cleanup runs".
 */
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { abortOnSignals, registerWatch } from "../../src/run/adapters/process/signals.js";
import { cleanupLine, cleanupOffLine, turnCleanupOff, type CleanupWhen, type ProcEntry, type ProcessIo } from "../../src/run/adapters/process/leftovers.js";
import { ownSet, startWatch, type ProcessWatch } from "../../src/run/adapters/process/process-watch.js";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, quietProcesses, repo, text, type Json, type Repo } from "./engine-fixture.js";

/**
 * allow1: a test command with a $, brackets or a redirect into .git/ runs from a script file in .git/; its command
 * `bash .git/check.sh` is in the default allow list.
 */
function scripted(body: string, gates: { lint?: string; run?: Json } = {}): Repo {
  const r = repo({ ...gates, test: "bash .git/check.sh" });
  write(r.dir, ".git/check.sh", `${body}\n`);
  return r;
}

/** watch1 AC-16: `sandbox.on` makes `callClaude` see an outer sandbox (the refusal case); off for every other test. */
const sandbox = vi.hoisted(() => ({ on: false }));
vi.mock("../../src/run/adapters/process/outer-sandbox.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/run/adapters/process/outer-sandbox.js")>();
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

/** A task run whose base-check fails, so it stops at once; `.git/base-ok` lets a resume go on. */
const stopping = (): Repo => repo({ test: "test -f .git/base-ok" });

describe("watch1 AC-9: the mark check at start and resume", () => {
  it("watch1 AC-9: a run started with a failing mark check has cleanupOff; a resume with a passing one removes it", async () => {
    const r = stopping();
    const failing = fakeIo(SANDBOX);
    expect(await startRun({ ...r.opts({ gate: ["g"] }), processes: failing, mode: "task", description: DESC })).toBe(1);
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
    expect(await startRun({ ...r.opts(), processes: io, mode: "task", description: DESC })).toBe(1);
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
    await startRun({ ...r.opts(), processes: io, mode: "task", description: DESC });
    expect(io.markCheck).toHaveBeenCalledTimes(1);
  });
});

describe("watch1 AC-14: a reason turns cleanup off for this io", () => {
  for (const reason of [SANDBOX, INVISIBLE]) {
    it(`watch1 AC-14: "${reason}" prints the line once, sets cleanupOff, reads nothing and the run goes on`, async () => {
      const r = repo();
      r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
      const io = fakeIo(reason);
      const code = await startRun({ ...r.opts({ gate: ["g", "a"] }), processes: io, mode: "task", description: DESC });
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
      expect(await startRun({ ...r.opts({ gate: ["g", "a"] }), processes: io, mode: "task", description: DESC }), text(r)).toBe(0);
      expect(offLines(r)).toHaveLength(1);
      expect(r.run().cleanupOff).toBe(SANDBOX);
    }
    expect(io.read).not.toHaveBeenCalled();
    expect(io.readAsync).not.toHaveBeenCalled();
  });

  it("watch1 AC-14: once an io is off, a later mark check on it never passes", async () => {
    const r = stopping();
    const io = fakeIo(SANDBOX);
    expect(await startRun({ ...r.opts({ gate: ["g"] }), processes: io, mode: "task", description: DESC })).toBe(1);
    io.markCheck.mockImplementation(() => null);
    expect(await resumeRun({ ...r.opts({ gate: ["g"] }), processes: io })).toBe(1);
    expect(r.run().cleanupOff).toBe(SANDBOX);
  });

  it("watch1 AC-14: a fake that is off does not turn cleanup off for another io", async () => {
    const off = fakeIo(SANDBOX);
    const rOff = stopping();
    await startRun({ ...rOff.opts(), processes: off, mode: "task", description: DESC });
    const r = stopping();
    await startRun({ ...r.opts(), processes: fakeIo(null), mode: "task", description: DESC });
    expect(r.run().cleanupOff).toBeUndefined();
  });

  it("watch1 AC-14: groups are still killed and no cleanup line is printed while cleanup is off", async () => {
    // The check starts a background sleep in its group, then runs past the timeout; the group kill takes both.
    const r = scripted("sleep 60 & echo $! > .git/bg.pid; sleep 60", { run: { checkTimeoutMin: 0.01 } });
    r.script([impl({ writes: { "notes.txt": "n\n" } })]);
    const io = fakeIo(SANDBOX);
    // The check hangs at base-check, which still ends the run with exit 1 (v04 AC-60).
    expect(await startRun({ ...r.opts({ gate: ["g"] }), processes: io, mode: "task", description: DESC })).toBe(1);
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
 * A process io whose readings show one entry with this run's own token while the run is at `step` (`implement:task-1`
 * unless given), until the fake `kill` gets its pid. The mark check passes.
 */
function markedIo(r: Repo, step = "implement:task-1"): FakeIo {
  let killed = false;
  const listing = (): ProcEntry[] => {
    if (killed) return [];
    let run;
    try {
      run = r.run();
    } catch {
      return [];
    }
    if (run.next !== step) return [];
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
  expect(rec).toMatchObject({ when: "call", step: "implement:task-1", count: 1, failed: 0, killed: [{ name: LEFT_NAME, ageSec: 12 }] });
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
  it("watch1 AC-5: an ok call adds one record when call at implement:task-1 with count 1, and kill got the pid", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = markedIo(r);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(io.readAsync).toHaveBeenCalled();
    expectCallRecord(r, io);
  });

  it("watch1 AC-5: an exec-error call adds one record when call at implement:task-1 with count 1, and kill got the pid", async () => {
    const r = repo();
    // Q1: an exec-error is not the model's weakness, so the second attempt keeps sonnet (not the retry route).
    r.script([execError, impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = markedIo(r);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC });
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
    expect(await startRun({ ...r.opts({ signal: ac.signal }), processes: io, mode: "task", description: DESC })).toBe(1);
    expect(text(r)).toContain("Interrupted at implement:task-1");
    const run = r.run();
    expect(run.status).toBe("running");
    expect(run.next).toBe("implement:task-1");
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
      await expect(startRun({ ...r.opts(), processes: io, mode: "task", description: DESC })).rejects.toThrow();
      expect(io.kill).toHaveBeenCalledWith(LEFT);
      expect(r.run().cleanups).toMatchObject([{ when: "call", step: "implement:task-1", count: 1 }]);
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
    // An empty test command: base-check spawns nothing (AC-16), so the only possible reading is the refusal's.
    const r = repo({ test: "" });
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = markedIo(r);
    expect(await startRun({ ...r.opts(), processes: io, mode: "task", description: DESC })).toBe(1);
    expect(text(r)).toContain("claude setup-token");
    expect(r.logged()).toEqual([]);
    expect(io.read).not.toHaveBeenCalled();
    expect(io.readAsync).not.toHaveBeenCalled();
    expect(io.kill).not.toHaveBeenCalled();
    expect(r.run().cleanups).toBeUndefined();
  });
});

/** The step the run file shows, or "" before it exists. */
function stepOf(r: Repo): string {
  try {
    return r.run().next;
  } catch {
    return "";
  }
}

/** Checks the one record of the marked fake at `step`: in the run file, in the output once, in progress.log. */
function expectRecord(r: Repo, io: FakeIo, when: CleanupWhen, step: string): void {
  const cleanups = r.run().cleanups ?? [];
  expect(cleanups).toHaveLength(1);
  const rec = cleanups[0];
  if (!rec) throw new Error("no cleanup record");
  expect(rec).toMatchObject({ when, step, count: 1, failed: 0, killed: [{ name: LEFT_NAME, ageSec: 12 }] });
  expect(io.kill).toHaveBeenCalledWith(LEFT);
  expect(cleanupLines(r)).toEqual([cleanupLine(rec)]);
  expect(cleanupLine(rec).startsWith(`Cleanup after ${step} (${when}): killed 1 leftover process of this run: ${LEFT_NAME} (`)).toBe(true);
  expect(progressLog(r)).toContain(cleanupLine(rec));
}

const FIXED = { "README.md": "# demo\nfixed\n" };
const NOTES = { "notes.txt": "n\n" };

describe("watch1 AC-6: cleanup after a check", () => {
  it("watch1 AC-6: a green check adds one record when check at checks:task-1 with count 1, and kill got the pid", async () => {
    const r = repo();
    r.script([impl({ writes: FIXED })]);
    const io = markedIo(r, "checks:task-1");
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(io.readAsync).toHaveBeenCalled();
    expectRecord(r, io, "check", "checks:task-1");
  });

  it("watch1 AC-6: a red check (green on its rerun) adds one record when check, and kill got the pid", async () => {
    const r = scripted("if [ -f notes.txt ] && [ ! -f .git/red-once ]; then touch .git/red-once; exit 1; fi");
    r.script([impl({ writes: NOTES })]);
    const io = markedIo(r, "checks:task-1");
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(r.run().tasks[0]?.checks[0]).toMatchObject({ exit: 0, firstExit: 1 });
    expectRecord(r, io, "check", "checks:task-1");
  });

  it("watch1 AC-6: a check that times out adds one record when check, and kill got the pid", async () => {
    // The check hangs once: the first attempt fails on the timeout (Q1), the second one is green.
    const r = scripted("if [ -f notes.txt ] && [ ! -f .git/hung-once ]; then touch .git/hung-once; sleep 60; fi", {
      run: { checkTimeoutMin: 0.01 },
    });
    r.script([impl({ writes: NOTES }), impl({ model: "opus", writes: { "more.txt": "x\n" } })]);
    const io = markedIo(r, "checks:task-1");
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    // The third call (after the plan call and the first attempt) is the second attempt's implementer; it hears of the timeout.
    expect(r.logged()[2]?.prompt).toContain("You implement one task.");
    expect(r.logged()[2]?.prompt).toMatch(/timed out after .*checkTimeoutMin/);
    expectRecord(r, io, "check", "checks:task-1");
  });

  it("watch1 AC-6: an abort while the check runs adds one record when check, and the run is written interrupted", async () => {
    const r = scripted("if [ -f notes.txt ]; then : > .git/in-check; sleep 60; fi");
    r.script([impl({ writes: NOTES })]);
    const io = markedIo(r, "checks:task-1");
    const ac = new AbortController();
    const poll = setInterval(() => {
      if (existsSync(join(r.dir, ".git", "in-check"))) ac.abort();
    }, 50);
    try {
      expect(await startRun({ ...r.opts({ signal: ac.signal }), processes: io, mode: "task", description: DESC })).toBe(1);
    } finally {
      clearInterval(poll);
    }
    expect(text(r)).toContain("Interrupted at checks:task-1");
    expect(r.run().next).toBe("checks:task-1");
    expectRecord(r, io, "check", "checks:task-1");
  });
});

const PS_TIMEOUT = "ps timed out after 10 s";
/** The test check sleeps past the 2 s gap of the watch at checks:task-1 only, so its watch makes a second reading. */
const SLOW_TEST = "if [ -f notes.txt ]; then sleep 3; fi; echo test-ok";
const LINT = "echo lint-ok";

describe("watch1 AC-15: a reading error around a check turns cleanup off", () => {
  it(
    "watch1 AC-15: the second watch reading of a check gives an error: one line, cleanupOff, the same check result, no later reading",
    async () => {
      const on = scripted(SLOW_TEST, { lint: LINT });
      on.script([impl({ writes: NOTES })]);
      expect(await startRun({ ...on.opts({ gate: ["a"] }), processes: quietProcesses(), mode: "task", description: DESC }), text(on)).toBe(0);

      const r = scripted(SLOW_TEST, { lint: LINT });
      r.script([impl({ writes: NOTES })]);
      const io = fakeIo(null);
      let atCheck = 0;
      let failed = false;
      let afterError = 0;
      io.read.mockImplementation(() => {
        if (failed) afterError++;
        return [];
      });
      io.readAsync.mockImplementation(async () => {
        if (failed) afterError++;
        if (stepOf(r) === "checks:task-1" && ++atCheck === 2) {
          failed = true;
          return { error: PS_TIMEOUT };
        }
        return [];
      });
      const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC });
      expect(code, text(r)).toBe(0);
      expect(atCheck).toBe(2);
      expect(offLines(r)).toEqual([cleanupOffLine(PS_TIMEOUT)]);
      expect(r.run().cleanupOff).toBe(PS_TIMEOUT);
      expect(runFileOff(r)).toBe(PS_TIMEOUT);
      const checks = r.run().tasks[0]?.checks ?? [];
      expect(checks).toEqual(on.run().tasks[0]?.checks);
      // The lint check runs after the test check: it makes no reading, nor does cleanup after the error.
      expect(checks.map((c) => c.cmd)).toContain(LINT);
      expect(afterError).toBe(0);
      expect(cleanupLines(r)).toEqual([]);
    },
    60_000
  );

  it("watch1 AC-15: the second cleanup reading after a check gives an error: one record count 1, cleanupOff, no later reading", async () => {
    const r = repo({ test: "true", lint: LINT });
    r.script([impl({ writes: FIXED })]);
    const io = markedIo(r, "checks:task-1");
    const shown = io.read.getMockImplementation();
    const shownAsync = io.readAsync.getMockImplementation();
    let atCheck = 0;
    let failed = false;
    let afterError = 0;
    io.read.mockImplementation(() => {
      if (failed) afterError++;
      if (stepOf(r) === "checks:task-1" && ++atCheck === 2) {
        failed = true;
        return { error: PS_TIMEOUT };
      }
      return shown ? shown() : [];
    });
    io.readAsync.mockImplementation(async () => {
      if (failed) afterError++;
      return shownAsync ? shownAsync() : [];
    });
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(atCheck).toBe(2);
    expectRecord(r, io, "check", "checks:task-1");
    expect(offLines(r)).toEqual([cleanupOffLine(PS_TIMEOUT)]);
    expect(r.run().cleanupOff).toBe(PS_TIMEOUT);
    expect(r.run().tasks[0]?.checks.map((c) => c.cmd)).toContain(LINT);
    expect(afterError).toBe(0);
  });
});

type ProcessEvent = "exit" | "uncaughtExceptionMonitor" | "SIGTERM";

/**
 * Runs `fn` with only the listeners it adds for `events`: the listeners vitest's worker has for them stay out of the
 * test while it emits them, and come back after.
 */
async function alone<T>(events: ProcessEvent[], fn: () => Promise<T>): Promise<T> {
  // rawListeners gives Function[]; each one was added through process.on, so it takes the event's arguments.
  const saved = events.map((e) => ({ e, ls: process.rawListeners(e) as ((...args: unknown[]) => void)[] }));
  for (const e of events) process.removeAllListeners(e);
  try {
    return await fn();
  } finally {
    for (const { e, ls } of saved) for (const l of ls) process.on(e, l);
  }
}

/** Catches the lines given to console.error (stderr); they stay after `restore`. */
function catchStderr(): { cleanups: () => string[]; restore: () => void } {
  const lines: string[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  });
  return { cleanups: () => lines.filter((l) => l.startsWith("Cleanup after ")), restore: () => spy.mockRestore() };
}

/** A stopped task run (its base-check failed), so a run file exists at base-check. */
async function stoppedRun(): Promise<Repo> {
  const r = stopping();
  expect(await startRun({ ...r.opts(), processes: fakeIo(null), mode: "task", description: DESC })).toBe(1);
  expect(r.run().next).toBe("base-check");
  return r;
}

/** The watch of a fake child of the run in `r`, with the run's own token. */
function fakeWatch(r: Repo, io: ProcessIo): { child: number; watch: ProcessWatch } {
  const child = 4_000_100;
  return { child, watch: startWatch(io, ownSet(child, `${r.run().id}:${process.pid}`), () => undefined) };
}

describe("watch1 AC-8: the driver ends while a watch runs", () => {
  it("watch1 AC-8: process exit (the second signal) kills the set's entry and writes one record when end", async () => {
    const r = await stoppedRun();
    const io = markedIo(r, "base-check");
    const run = r.run();
    const { child, watch } = fakeWatch(r, io);
    registerWatch({ run, projectDir: r.dir, io, watch, child });
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const err = catchStderr();
    try {
      await alone(["exit", "SIGTERM"], async () => {
        const s = abortOnSignals();
        try {
          process.emit("SIGTERM", "SIGTERM");
          // The first signal only aborts: the watch is the engine's to clean up.
          expect(io.kill).not.toHaveBeenCalled();
          process.emit("SIGTERM", "SIGTERM");
          expect(exit).toHaveBeenCalledWith(1);
          // process.exit(1) emits 'exit'; the stub does not, so the test does.
          process.emit("exit", 1);
          // A second 'exit' finds no live watch.
          process.emit("exit", 1);
        } finally {
          s.dispose();
        }
      });
    } finally {
      exit.mockRestore();
      err.restore();
    }
    expect(io.kill).toHaveBeenCalledWith(LEFT);
    const cleanups = r.run().cleanups ?? [];
    expect(cleanups).toHaveLength(1);
    const rec = cleanups[0];
    if (!rec) throw new Error("no cleanup record");
    expect(rec).toMatchObject({ when: "end", step: "base-check", count: 1, failed: 0, killed: [{ name: LEFT_NAME, ageSec: 12 }] });
    expect(err.cleanups()).toEqual([cleanupLine(rec)]);
    expect(progressLog(r)).toContain(`\tbase-check\t${cleanupLine(rec)}\n`);
  });

  it("watch1 AC-8: an uncaught error fires the monitor and then exit: the watch is cleaned once", async () => {
    const r = await stoppedRun();
    const io = markedIo(r, "base-check");
    const { child, watch } = fakeWatch(r, io);
    registerWatch({ run: r.run(), projectDir: r.dir, io, watch, child });
    const err = catchStderr();
    let readsAfterMonitor = 0;
    try {
      await alone(["exit", "uncaughtExceptionMonitor"], async () => {
        const s = abortOnSignals();
        try {
          process.emit("uncaughtExceptionMonitor", new Error("boom"), "uncaughtException");
          readsAfterMonitor = io.read.mock.calls.length;
          process.emit("exit", 1);
        } finally {
          s.dispose();
        }
      });
    } finally {
      err.restore();
    }
    expect(readsAfterMonitor).toBeGreaterThan(0);
    expect(io.read.mock.calls.length).toBe(readsAfterMonitor);
    expect(r.run().cleanups).toMatchObject([{ when: "end", step: "base-check", count: 1 }]);
    expect(err.cleanups()).toHaveLength(1);
  });

  it("watch1 AC-8: the end path skips a watch whose io is in the cleanup-off state", async () => {
    const r = await stoppedRun();
    const io = markedIo(r, "base-check");
    const { child, watch } = fakeWatch(r, io);
    registerWatch({ run: r.run(), projectDir: r.dir, io, watch, child });
    turnCleanupOff(io, PS_TIMEOUT);
    io.read.mockClear();
    await alone(["exit"], async () => {
      const s = abortOnSignals();
      try {
        process.emit("exit", 1);
      } finally {
        s.dispose();
      }
    });
    expect(io.read).not.toHaveBeenCalled();
    expect(io.kill).not.toHaveBeenCalled();
    expect(r.run().cleanups).toBeUndefined();
  });

  it("watch1 AC-8: process exit while base-check runs: the engine's watch is cleaned with when end, and not again by the engine", async () => {
    const r = scripted(": > .git/in-check; sleep 60");
    const io = markedIo(r, "base-check");
    const err = catchStderr();
    try {
      await alone(["exit"], async () => {
        const s = abortOnSignals();
        let fired = false;
        const poll = setInterval(() => {
          if (!fired && existsSync(join(r.dir, ".git", "in-check"))) {
            fired = true;
            process.emit("exit", 1);
          }
        }, 50);
        try {
          expect(await startRun({ ...r.opts({ signal: s.signal }), processes: io, mode: "task", description: DESC })).toBe(1);
        } finally {
          clearInterval(poll);
          s.dispose();
        }
        expect(fired).toBe(true);
      });
    } finally {
      err.restore();
    }
    expect(io.kill).toHaveBeenCalledWith(LEFT);
    expect(r.run().cleanups).toMatchObject([{ when: "end", step: "base-check", count: 1 }]);
    expect(r.run().cleanups).toHaveLength(1);
    expect(err.cleanups()).toHaveLength(1);
    expect(cleanupLines(r)).toEqual([]);
  });
});

describe("watch1 AC-19: the driver ends with no live watch", () => {
  it("watch1 AC-19: exit after the watch was removed makes no reading and writes no record", async () => {
    const r = await stoppedRun();
    const io = markedIo(r, "base-check");
    const { child, watch } = fakeWatch(r, io);
    const remove = registerWatch({ run: r.run(), projectDir: r.dir, io, watch, child });
    await watch.stop();
    remove();
    io.read.mockClear();
    io.readAsync.mockClear();
    const before = readFileSync(join(r.dir, ".claude/tmp/runs", r.run().id, "run.json"), "utf8");
    const err = catchStderr();
    try {
      await alone(["exit"], async () => {
        const s = abortOnSignals();
        try {
          process.emit("exit", 1);
        } finally {
          s.dispose();
        }
      });
    } finally {
      err.restore();
    }
    expect(readings(io)).toBe(0);
    expect(io.kill).not.toHaveBeenCalled();
    expect(readFileSync(join(r.dir, ".claude/tmp/runs", r.run().id, "run.json"), "utf8")).toBe(before);
    expect(err.cleanups()).toEqual([]);
  });

  it("watch1 AC-19: exit after a run whose checks and call ran makes no reading: the engine removed each watch", async () => {
    const r = repo();
    r.script([impl({ writes: FIXED })]);
    const io = fakeIo(null);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC }), text(r)).toBe(0);
    expect(readings(io)).toBeGreaterThan(0);
    const after = readings(io);
    await alone(["exit"], async () => {
      const s = abortOnSignals();
      try {
        process.emit("exit", 1);
      } finally {
        s.dispose();
      }
    });
    expect(readings(io)).toBe(after);
    expect(r.run().cleanups).toBeUndefined();
  });
});

describe("watch1 AC-7: the first signal ends a check as aborted", () => {
  it("watch1 AC-7: SIGTERM while base-check runs: one record when check, written before the run is written interrupted", async () => {
    const r = scripted(": > .git/in-check; sleep 60");
    const io = markedIo(r, "base-check");
    await alone(["SIGTERM"], async () => {
      const s = abortOnSignals();
      let fired = false;
      const poll = setInterval(() => {
        if (!fired && existsSync(join(r.dir, ".git", "in-check"))) {
          fired = true;
          process.emit("SIGTERM", "SIGTERM");
        }
      }, 50);
      try {
        expect(await startRun({ ...r.opts({ signal: s.signal }), processes: io, mode: "task", description: DESC })).toBe(1);
      } finally {
        clearInterval(poll);
        s.dispose();
      }
    });
    const run = r.run();
    expect(run.status).toBe("running");
    expect(run.next).toBe("base-check");
    expectRecord(r, io, "check", "base-check");
    const lines = r.out;
    const cleanupAt = lines.findIndex((l) => l.startsWith("Cleanup after base-check (check)"));
    const interruptedAt = lines.findIndex((l) => l.startsWith("Interrupted at base-check"));
    expect(cleanupAt).toBeGreaterThanOrEqual(0);
    expect(interruptedAt).toBeGreaterThan(cleanupAt);
  });
});

describe("list2-4: the first signal reads the process list into each live watch before the group kill", () => {
  const CHILD = 4_000_200;
  const WORKER = 4_000_201;
  const GRANDCHILD = 4_000_202;
  /** An entry with no visible run mark (on macOS a process that sets its title hides its environment from ps). */
  const unmarkedEntry = (pid: number, ppid: number): ProcEntry => ({
    pid,
    ppid,
    pgid: pid,
    zombie: false,
    ageSec: 1,
    name: "node",
    owner: null,
    start: "Tue Nov 3 04:05:06 2026",
  });

  /** A live watch whose readings so far saw nothing; the next `read()` shows the check's process, its worker and the grandchild. */
  async function liveWatch(r: Repo, io: FakeIo): Promise<{ watch: ProcessWatch; remove: () => boolean }> {
    const watch = startWatch(io, ownSet(CHILD, `${r.run().id}:${process.pid}`), () => undefined);
    await watch.stop();
    const remove = registerWatch({ run: r.run(), projectDir: r.dir, io, watch, child: CHILD });
    io.read.mockImplementation(() => [unmarkedEntry(CHILD, process.pid), unmarkedEntry(WORKER, CHILD), unmarkedEntry(GRANDCHILD, WORKER)]);
    return { watch, remove };
  }

  async function firstSignal(): Promise<void> {
    await alone(["SIGTERM"], async () => {
      const s = abortOnSignals();
      try {
        process.emit("SIGTERM", "SIGTERM");
        expect(s.signal.aborted).toBe(true);
      } finally {
        s.dispose();
      }
    });
  }

  it("list2-4 signal: a worker with no visible mark whose parent the group kill ends joins the set by the parent rule", async () => {
    const r = await stoppedRun();
    const io = fakeIo(null);
    const { watch, remove } = await liveWatch(r, io);
    try {
      expect(watch.set.members()).toEqual([]);
      await firstSignal();
    } finally {
      remove();
    }
    expect(io.read).toHaveBeenCalledTimes(1);
    expect(watch.set.members().map((m) => m.pid).sort((a, b) => a - b)).toEqual([CHILD, WORKER, GRANDCHILD]);
    // The first signal still kills nothing itself: the engine's cleanup does.
    expect(io.kill).not.toHaveBeenCalled();
  });

  it("list2-4 signal: a live watch whose io is in the cleanup-off state gets no reading", async () => {
    const r = await stoppedRun();
    const io = fakeIo(null);
    const { watch, remove } = await liveWatch(r, io);
    turnCleanupOff(io, PS_TIMEOUT);
    try {
      await firstSignal();
    } finally {
      remove();
    }
    expect(io.read).not.toHaveBeenCalled();
    expect(watch.set.members()).toEqual([]);
  });
});

describe("watch1 AC-16: no spawn, no watch (check half)", () => {
  it("watch1 AC-16: an empty commands.test at base-check starts no watch and makes no reading", async () => {
    const r = repo({ test: "" });
    r.script([impl({ writes: FIXED })]);
    const io = fakeIo(null);
    const steps: string[] = [];
    io.read.mockImplementation(() => {
      steps.push(stepOf(r));
      return [];
    });
    io.readAsync.mockImplementation(async () => {
      steps.push(stepOf(r));
      return [];
    });
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: io, mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    // The io is live: the claude call makes readings; the skipped checks make none.
    expect(steps).toContain("implement:task-1");
    expect(steps).not.toContain("base-check");
    expect(steps).not.toContain("checks:task-1");
  });

  it("watch1 AC-16: a check started after the signal aborted makes no reading", async () => {
    // The first check at checks:task-1 is red; its cleanup reading aborts the signal, so the rerun starts aborted.
    const r = repo({ test: "test ! -f notes.txt" });
    r.script([impl({ writes: NOTES })]);
    const ac = new AbortController();
    const io = fakeIo(null);
    let atCheck = 0;
    let afterAbort = 0;
    io.read.mockImplementation(() => {
      if (ac.signal.aborted) afterAbort++;
      else if (stepOf(r) === "checks:task-1") {
        atCheck++;
        ac.abort();
      }
      return [];
    });
    io.readAsync.mockImplementation(async () => {
      if (ac.signal.aborted) afterAbort++;
      return [];
    });
    expect(await startRun({ ...r.opts({ signal: ac.signal }), processes: io, mode: "task", description: DESC })).toBe(1);
    expect(text(r)).toContain("Interrupted at checks:task-1");
    expect(atCheck).toBe(1);
    expect(afterAbort).toBe(0);
  });
});
