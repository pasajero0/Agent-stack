/** An overloaded machine is not loaded more (brief 18a, want 4). Levels: loadWarn 5, maxLoad 10, loadResume 3 (machine-fixtures.ts). */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { beforeStep } from "../../src/line/task-cycle/machine.js";
import type { Run } from "../../src/line/task-cycle/types.js";
import { quiet } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";

/** The real source reads `os.loadavg()`: here it says 12 and counts the readings. */
const reads = vi.hoisted(() => ({ count: 0 }));
vi.mock("node:os", async (original) => ({
  ...(await original<typeof import("node:os")>()),
  loadavg: () => {
    reads.count++;
    return [12, 12, 12];
  },
}));
import { fakeLoad, fakeProcesses, lockedWith, machineRepo, proc, walkWith, warningsOf } from "./machine-fixtures.js";

afterEach(cleanProjects);

const TWO = [{ step: "a", role: "implementer" }, { step: "b", role: "code-reviewer" }];

describe("machine: load (18a, 4)", () => {
  it("4: the load before each step is on the step line", async () => {
    const dir = machineRepo(TWO);
    const l = fakeLoad([1.234, 2]);
    const { lines } = await walkWith(dir, { load: l.io });
    expect(lines.map((x) => x.load)).toEqual([1.23, 2]);
  });

  it("4: a platform with no load: nothing happens", async () => {
    const dir = machineRepo(TWO);
    const l = fakeLoad([null]);
    const { answer, lines } = await walkWith(dir, { load: l.io });
    expect(answer.kind).toBe("done");
    expect(lines.map((x) => x.load)).toEqual([null, null]);
    expect(l.state.sleeps).toEqual([]);
  });

  it("4: a load above loadWarn is a warning on the step line, and the step runs", async () => {
    const dir = machineRepo(TWO);
    const { answer, lines } = await walkWith(dir, { load: fakeLoad([6, 1]).io });
    expect(answer.kind).toBe("done");
    expect(lines[0]?.warnings).toEqual(["load 6.00 is above run.loadWarn 5"]);
    expect(lines[1]?.warnings).toEqual([]);
  });

  it("4: a load above maxLoad cleans the leftovers first, then waits every 15 s until it is below loadResume", async () => {
    const dir = machineRepo(TWO);
    const p = fakeProcesses([proc(900)]);
    // before step a: 12 (wait), 11 (wait), 2 (below loadResume 3): go on; before step b: 1.
    const l = fakeLoad([12, 11, 2, 1]);
    const events: string[] = [];
    const sleep = l.io.sleep.bind(l.io);
    l.io.sleep = (ms, s) => {
      events.push(...p.state.events.map((e) => `p:${e}`), "sleep");
      return sleep(ms, s);
    };
    const { answer, lines } = await walkWith(dir, { load: l.io, processes: p.io });
    expect(answer.kind).toBe("done");
    expect(l.state.sleeps).toEqual([15_000, 15_000]);
    expect(events[0]).toBe("p:kill 900");
    expect(lines.map((x) => x.load)).toEqual([2, 1]);
    expect(lines).toHaveLength(2);
  });

  it("4: a load that stays above maxLoad for the hold time stops the run as blocked, and the step does not run", async () => {
    const dir = machineRepo(TWO);
    let called = 0;
    const l = fakeLoad([12], { holdMs: 60_000 });
    const { answer, lines } = await walkWith(dir, { load: l.io }, () => (called++, { kind: "ok" }));
    expect(called).toBe(0);
    expect(lines).toEqual([]);
    expect(l.state.sleeps).toEqual([15_000, 15_000, 15_000, 15_000]);
    expect(answer).toMatchObject({ kind: "stop", name: "blocked", reason: "the machine stays overloaded: load 12.00 above 10 for 1 min" });
  });

  it("4: a signal during the wait ends the run as aborted", async () => {
    const dir = machineRepo(TWO);
    const control = new AbortController();
    const l = fakeLoad([12]);
    l.io.sleep = () => {
      control.abort();
      return Promise.resolve();
    };
    const { answer } = await walkWith(dir, { load: l.io }, undefined, control.signal);
    expect(answer.kind).toBe("aborted");
    expect(warningsOf(answer).filter((w) => w.startsWith("load") || w.startsWith("cleanup"))).toEqual([]);
  });

  it("4: a lock lost during the wait stops the run: no step and no commit runs", async () => {
    const dir = machineRepo(TWO);
    let called = 0;
    // The load falls at the second reading, but the wait took the lock away from this run.
    const l = fakeLoad([12, 2]);
    l.io.sleep = () => {
      const lock = join(dir, ".claude", "tmp", "runs", "lock");
      mkdirSync(dirname(lock), { recursive: true });
      writeFileSync(lock, JSON.stringify({ id: "r-20261201-100000", pid: 1 }));
      return Promise.resolve();
    };
    const { answer, lines } = await lockedWith(dir, { load: l.io }, () => (called++, { kind: "ok" }));
    expect(called).toBe(0);
    expect(lines).toEqual([]);
    expect(answer).toMatchObject({ kind: "stop", name: "blocked", reason: expect.stringContaining("the lock now belongs to run r-20261201-100000") });
  });

  it("4: the default load source reads every 15 s and holds as long as the old guard (10 min)", async () => {
    vi.useFakeTimers();
    try {
      reads.count = 0;
      // Only what `beforeStep` reads from the run: the levels, the signal, the id and the warnings.
      const run = { config: { loadWarn: 1, maxLoad: 10, loadResume: 3 }, job: { task: { id: "r-20261216-100000" } }, warnings: [] } as unknown as Run;
      const waiting = beforeStep(run, { processes: quiet().processes, env: {} });
      await vi.advanceTimersByTimeAsync(14_999);
      expect(reads.count).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(reads.count).toBe(2);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(await waiting).toEqual({ kind: "blocked", reason: "the machine stays overloaded: load 12.00 above 10 for 10 min" });
    } finally {
      vi.useRealTimers();
    }
  });
});
