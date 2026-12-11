import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AWAKE_OVERLAP_MS } from "../../src/run/core/config/lists.js";
import { runDir } from "../../src/run/core/run-file/store.js";
import { makeAwake, sweepAwake, type AwakeIo } from "../../src/run/adapters/process/keep-awake.js";

const ID = "r-20260101-000000";
const dirs: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(platform: NodeJS.Platform = "darwin") {
  const dir = mkdtempSync(join(tmpdir(), "awake-overlap-"));
  dirs.push(dir);
  mkdirSync(runDir(dir, ID), { recursive: true });
  const events: string[] = [];
  let pid = 100;
  const io: AwakeIo = {
    spawner: (cmd, args) => {
      const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, pid: ++pid, unref: () => undefined, kill: () => true });
      events.push(`start ${child.pid} ${cmd} ${args.join(" ")}`);
      return child as unknown as ChildProcess;
    },
    kill: (p) => {
      events.push(`stop ${p}`);
      return true;
    },
    platform,
    enabled: true,
  };
  const file = join(runDir(dir, ID), "awake.pid");
  return { dir, io, events, file };
}

describe("defect 155: keep awake overlap", () => {
  it("D155 AC-1: the overlap is five seconds", () => {
    expect(AWAKE_OVERLAP_MS).toBe(5000);
  });

  it("D155 AC-2: the new hold starts first; the leftover hold stops only after the overlap", () => {
    const t = setup();
    writeFileSync(t.file, "50\n");
    makeAwake(t.dir, ID, 20, () => undefined, t.io).step();
    expect(t.events).toHaveLength(1);
    expect(t.events[0]).toMatch(/^start 101 caffeinate/);
    vi.advanceTimersByTime(AWAKE_OVERLAP_MS - 1);
    expect(t.events).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(t.events).toEqual([expect.stringMatching(/^start 101/), "stop 50"]);
  });

  it("D155 AC-3: the stop after the overlap never stops the new hold", () => {
    const t = setup();
    writeFileSync(t.file, "50\n51\n");
    makeAwake(t.dir, ID, 20, () => undefined, t.io).step();
    vi.advanceTimersByTime(AWAKE_OVERLAP_MS * 3);
    expect(t.events.filter((e) => e.startsWith("stop"))).toEqual(["stop 50", "stop 51"]);
  });

  it("D155 AC-4: the sweep skips the pids it is told to keep", () => {
    const t = setup();
    const a = makeAwake(t.dir, ID, 20, () => undefined, t.io);
    a.step();
    expect(a.held?.()).toEqual([101]);
    sweepAwake(t.dir, t.io.kill, a.held?.());
    expect(t.events.filter((e) => e.startsWith("stop"))).toEqual([]);
  });

  it("D155 AC-5: if the run ends before the overlap is over, the leftover holds are still stopped", () => {
    const t = setup();
    writeFileSync(t.file, "50\n");
    const a = makeAwake(t.dir, ID, 20, () => undefined, t.io);
    a.step();
    a.stop();
    expect(t.events.filter((e) => e.startsWith("stop")).sort()).toEqual(["stop 101", "stop 50"]);
    vi.advanceTimersByTime(AWAKE_OVERLAP_MS * 2);
    expect(t.events.filter((e) => e.startsWith("stop"))).toHaveLength(2);
  });

  it("D155 AC-6: macOS holds both -i and -s for a step and for a gate, and never -d", () => {
    const t = setup();
    const a = makeAwake(t.dir, ID, 20, () => undefined, t.io);
    a.step();
    a.gate();
    const starts = t.events.filter((e) => e.startsWith("start"));
    expect(starts[0]).toContain("caffeinate -i -s -w");
    expect(starts[1]).toContain("caffeinate -i -s -t 1200");
    expect(starts.join(" ")).not.toContain(" -d");
  });

  it("D155 AC-7: Linux commands do not change", () => {
    const t = setup("linux");
    makeAwake(t.dir, ID, 20, () => undefined, t.io).step();
    expect(t.events[0]).not.toContain(" -s ");
    expect(t.events[0]).toContain("systemd-inhibit");
  });
});
