import { describe, expect, it } from "vitest";
import { guardLoad, senseLoad, senseWhile } from "../../src/run/adapters/load/load-guard.js";
import type { Ctx } from "../../src/run/adapters/run/context.js";
import type { LoadIo } from "../../src/run/adapters/load/load-source.js";
import { realLoad } from "../../src/run/adapters/load/load-source.js";
import type { ProcEntry, RunFile } from "../../src/run/core/types/types.js";
import { loadStopOf } from "../../src/run/core/run-file/run-file-load.js";
import { stepTime } from "../../src/run/core/run-file/run-file-records.js";

/** A fake load source: each read gives the next value, then the last one again; sleeps cost no time. */
function fakeLoad(values: (number | null)[], over: Partial<LoadIo> = {}): LoadIo & { reads: number; slept: number[] } {
  const io = {
    reads: 0,
    slept: [] as number[],
    read(): number | null {
      const v = values[Math.min(io.reads, values.length - 1)] ?? null;
      io.reads += 1;
      return v;
    },
    sleep: async (ms: number): Promise<void> => {
      io.slept.push(ms);
    },
    minuteMs: 5,
    pollMs: 30_000,
    holdMs: 600_000,
    ...over,
  };
  return io;
}

interface Fake {
  ctx: Ctx;
  out: string[];
  log: string[];
  run: RunFile;
  killed: number[];
}

/** A context with only what the load guard touches; the cast is the test's, the guard reads nothing else. */
function fake(load: LoadIo, procs: ProcEntry[] = [], signal: AbortSignal = new AbortController().signal): Fake {
  const out: string[] = [];
  const log: string[] = [];
  const killed: number[] = [];
  const run = { id: "r-1", next: "implement:T1", steps: [{ step: "implement:T1", start: "2026-01-01T00:00:00Z", end: null }], returnTo: null, limitReason: null } as unknown as RunFile;
  const ctx = {
    cfg: { loadWarn: 20, maxLoad: 40, loadResume: 20 },
    run,
    out: (l: string) => out.push(l),
    progress: { line: (l: string) => log.push(l) },
    processes: {
      read: () => procs.filter((p) => !killed.includes(p.pid)),
      readAsync: async () => [],
      kill: (pid: number) => killed.push(pid),
      markCheck: () => null,
    },
    signal,
    load,
  } as unknown as Ctx;
  return { ctx, out, log, run, killed };
}

describe("Q1 load guard: the sensor", () => {
  it("Q1 load AC-1: a reading goes to progress.log and the step's entry; the entry keeps the highest", () => {
    const f = fake(fakeLoad([3.456, 1, 7.1]));
    senseLoad(f.ctx);
    expect(f.log).toEqual(["   load 3.46"]);
    expect(f.run.steps[0]?.load).toBe(3.46);
    senseLoad(f.ctx);
    expect(f.run.steps[0]?.load).toBe(3.46);
    senseLoad(f.ctx);
    expect(f.run.steps[0]?.load).toBe(7.1);
  });

  it("Q1 load AC-1: while a check runs the sensor reads once per period, and stops when stopped", async () => {
    const io = fakeLoad([2], { minuteMs: 5 });
    const f = fake(io);
    const stop = senseWhile(f.ctx);
    await new Promise((r) => setTimeout(r, 60));
    stop();
    const n = io.reads;
    expect(n).toBeGreaterThanOrEqual(2);
    await new Promise((r) => setTimeout(r, 30));
    expect(io.reads).toBe(n);
  });

  it("Q1 load AC-1: a platform with no load (null) writes nothing", () => {
    const f = fake(fakeLoad([null]));
    expect(senseLoad(f.ctx)).toBeNull();
    expect(f.log).toEqual([]);
    expect(f.run.steps[0]?.load).toBeUndefined();
  });

  it("Q1 load AC-7: the real source on win32 reads nothing", () => {
    expect(realLoad("win32").read()).toBeNull();
    expect(typeof realLoad("linux").read()).toBe("number");
  });
});

describe("Q1 load guard: the light", () => {
  it("Q1 load AC-2: above run.loadWarn one warning line goes to the output and progress.log", () => {
    const f = fake(fakeLoad([25]));
    senseLoad(f.ctx);
    expect(f.out).toHaveLength(1);
    expect(f.out[0]).toContain("warning: load 25.00 is above run.loadWarn 20");
    expect(f.log.filter((l) => l.includes("warning"))).toHaveLength(1);
  });

  it("Q1 load AC-2: at or below run.loadWarn there is no warning", () => {
    const f = fake(fakeLoad([20]));
    senseLoad(f.ctx);
    expect(f.out).toEqual([]);
  });
});

describe("Q1 load guard: the load pause", () => {
  it("Q1 load AC-3: a load at or below run.maxLoad lets the step run; nothing waits", async () => {
    const io = fakeLoad([40]);
    const f = fake(io);
    expect(await guardLoad(f.ctx, "implement")).toBeNull();
    expect(io.slept).toEqual([]);
  });

  it("Q1 load AC-3: above run.maxLoad it waits in 30 s steps until the load is below run.loadResume, then goes on", async () => {
    const io = fakeLoad([55, 45, 21, 19]);
    const f = fake(io);
    expect(await guardLoad(f.ctx, "implement")).toBeNull();
    expect(io.slept).toEqual([30_000, 30_000, 30_000]);
    expect(f.run.limitReason).toBeNull();
    expect(f.run.loadStop).toBeUndefined();
  });

  it("Q1 load AC-3: hysteresis: a load between run.loadResume and run.maxLoad does not end the wait", async () => {
    const io = fakeLoad([50, 30, 30, 10]);
    const f = fake(io);
    await guardLoad(f.ctx, "checks");
    expect(io.slept).toHaveLength(3);
  });

  it("Q1 load AC-3: before the wait it cleans up this run's own processes and no others", async () => {
    const proc = (pid: number, owner: string): ProcEntry => ({ pid, ppid: 1, pgid: pid, zombie: false, ageSec: 5, name: "node", start: `s${pid}`, owner });
    const f = fake(fakeLoad([50, 5]), [proc(9001, `r-1:${process.pid}`), proc(9002, "r-2:1")]);
    await guardLoad(f.ctx, "implement");
    expect(f.killed).toEqual([9001]);
    expect(f.run.cleanups?.[0]?.when).toBe("load");
    expect(f.out.some((l) => l.includes("Cleanup after implement:T1 (load)"))).toBe(true);
  });

  it("Q1 load AC-3: a load that stays high for 10 minutes stops at gate:limit with the reason load and the numbers", async () => {
    const io = fakeLoad([60, 50]);
    const f = fake(io);
    const ev = await guardLoad(f.ctx, "implement");
    expect(ev).toEqual({ type: "limit" });
    expect(io.slept).toHaveLength(20);
    expect(f.run.limitReason).toBe("load");
    expect(f.run.returnTo).toBe("implement:T1");
    expect(f.run.loadStop).toEqual({ load: 50, maxLoad: 40, loadResume: 20, waitedSec: 600 });
  });

  it("Q1 load AC-3: a step with no limit row in the table (scout) is only sensed, never held", async () => {
    const io = fakeLoad([99]);
    const f = fake(io);
    expect(await guardLoad(f.ctx, "scout")).toBeNull();
    expect(io.slept).toEqual([]);
  });

  it("Q1 load AC-3: an abort during the wait is an interruption", async () => {
    const ac = new AbortController();
    const io = fakeLoad([60], {
      sleep: async () => {
        ac.abort();
      },
    });
    const f = fake(io, [], ac.signal);
    await expect(guardLoad(f.ctx, "implement")).rejects.toThrow("interrupted");
  });

  it("Q1 load AC-7: no load (null) never holds a step", async () => {
    const f = fake(fakeLoad([null]));
    expect(await guardLoad(f.ctx, "implement")).toBeNull();
  });
});

describe("Q1 load guard: the run file", () => {
  it("Q1 load AC-1: a step entry with a load reads back; an entry without one stays without", () => {
    expect(stepTime({ step: "implement:T1", start: "a", end: null, load: 3.5 }, "steps[0]").load).toBe(3.5);
    expect("load" in stepTime({ step: "implement:T1", start: "a", end: null }, "steps[0]")).toBe(false);
    expect(() => stepTime({ step: "implement:T1", start: "a", end: null, load: "high" }, "steps[0]")).toThrow();
  });

  it("Q1 load AC-3: loadStop reads back and refuses a bad value", () => {
    const s = { load: 50, maxLoad: 40, loadResume: 20, waitedSec: 600 };
    expect(loadStopOf(s)).toEqual(s);
    expect(() => loadStopOf({ ...s, load: -1 })).toThrow();
  });
});
