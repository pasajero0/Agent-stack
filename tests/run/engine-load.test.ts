/**
 * Q1 load guard, wired into a real task run: the load pause waits and goes on, or stops at gate:limit `load`; the
 * driver starts keep-awake when a run goes live and stops it when the run ends. The load source and the keep-awake
 * tool are fakes.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects } from "../hooks/fixture.js";
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import type { LoadIo } from "../../src/run/adapters/load/load-source.js";
import { DESC, impl, makeFakeExecutable, quickRepo, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

/** `high` until the pause has slept `lowAfter` times (never when null), then 5. Sleeps cost no time. */
function fakeLoad(high: number, lowAfter: number | null, over: Partial<LoadIo> = {}): LoadIo & { slept: number } {
  const io = {
    slept: 0,
    read: (): number => (lowAfter !== null && io.slept >= lowAfter ? 5 : high),
    sleep: async (): Promise<void> => {
      io.slept += 1;
    },
    minuteMs: 60_000,
    pollMs: 30_000,
    holdMs: 120_000,
    ...over,
  };
  return io;
}

const settings = { run: { maxLoad: 40, loadResume: 20, loadWarn: 30 } };
const progressOf = (r: Repo): string => {
  const p = join(r.dir, ".claude/tmp/runs", r.run().id, "progress.log");
  return existsSync(p) ? readFileSync(p, "utf8") : "";
};

describe("Q1 load guard: the run wiring", () => {
  it("Q1 load AC-3: above maxLoad before a step the run waits, and goes on when the load is below loadResume", async () => {
    const r = quickRepo(settings);
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = fakeLoad(55, 2);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC, load: io, awake: () => () => undefined });
    expect(code, text(r)).toBe(0);
    expect(io.slept).toBe(2);
    expect(r.run().status).toBe("finished");
    expect(r.logged().length).toBe(2);
    expect(text(r)).toContain("is above run.maxLoad 40");
    expect(text(r)).toContain("is below run.loadResume 20: the run goes on");
    expect(progressOf(r)).toMatch(/base-check\t {3}load 55\.00|base-check\tload 55\.00/);
  });

  it("Q1 load AC-3: a load that stays high for holdMs stops at gate:limit with the reason load; no call is made", async () => {
    const r = repo(settings);
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = fakeLoad(55, null, { pollMs: 30_000, holdMs: 90_000 });
    const code = await startRun({ ...r.opts(), mode: "task", description: DESC, load: io, awake: () => () => undefined });
    expect(code, text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("load");
    expect(run.loadStop).toMatchObject({ load: 55, maxLoad: 40, loadResume: 20, waitedSec: 90 });
    expect(io.slept).toBe(3);
    expect(r.logged().length).toBe(0);
    expect(text(r)).toContain("the run stops at gate:limit (load)");
  });

  it("Q1 load AC-5: the driver starts keep-awake when the run goes live and stops it when the run ends", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const events: string[] = [];
    const awake = (): (() => void) => {
      events.push("start");
      return () => events.push("stop");
    };
    const code = await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC, awake });
    expect(code, text(r)).toBe(0);
    expect(events).toEqual(["start", "stop"]);
  });

  it("Q1 keep AC-7: the driver starts a step process, swaps it at a gate, and stops it when the run finishes", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const spawned: string[][] = [];
    const killed: number[] = [];
    let pid = 500;
    const awakeIo = {
      spawner: (cmd: string, args: string[]) => {
        spawned.push([cmd, ...args]);
        return Object.assign(new EventEmitter(), { pid: ++pid, unref: () => undefined }) as unknown as ChildProcess;
      },
      kill: (p: number) => {
        killed.push(p);
        return true;
      },
      platform: "darwin" as const,
      enabled: true,
    };
    const code = await startRun({ ...r.opts(), mode: "task", description: DESC, awakeIo });
    expect(code, text(r)).toBe(3);
    expect(spawned).toEqual([["caffeinate", "-i", "-s", "-w", String(process.pid)], ["caffeinate", "-i", "-s", "-t", "1200"]]);
    expect(killed).toEqual([501]);
    const code2 = await resumeRun({ ...r.opts({ gate: ["a"] }), awakeIo });
    expect(code2, text(r)).toBe(0);
    expect(spawned[2]).toEqual(["caffeinate", "-i", "-s", "-w", String(process.pid)]);
    expect(killed).toEqual([501, 502, 503]);
  });

  it("Q1 keep AC-8: a throw while the run waits at a gate swaps the step process for a gate one", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const spawned: string[][] = [];
    const killed: number[] = [];
    let pid = 600;
    const awakeIo = {
      spawner: (cmd: string, args: string[]) => {
        spawned.push([cmd, ...args]);
        return Object.assign(new EventEmitter(), { pid: ++pid, unref: () => undefined }) as unknown as ChildProcess;
      },
      kill: (p: number) => {
        killed.push(p);
        return true;
      },
      platform: "darwin" as const,
      enabled: true,
    };
    const base = r.opts();
    // The run is waiting when the driver prints its waiting line; that print throws.
    const out = (line: string): void => {
      if (r.run().status === "waiting") throw new Error("print broke");
      base.out?.(line);
    };
    await expect(startRun({ ...base, out, mode: "task", description: DESC, awakeIo })).rejects.toThrow("print broke");
    expect(r.run().status).toBe("waiting");
    expect(spawned).toEqual([["caffeinate", "-i", "-s", "-w", String(process.pid)], ["caffeinate", "-i", "-s", "-t", "1200"]]);
    expect(killed).toEqual([601]);
  });
});
