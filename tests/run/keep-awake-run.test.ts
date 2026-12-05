import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runSettingDefaults } from "../../src/claude/gates.js";
import { loadRunConfig } from "../../src/run/config.js";
import { runDir, writeRun } from "../../src/run/store.js";
import type { RunFile } from "../../src/run/types.js";
import { detachedCommand, isAwakeProcess, makeAwake, realAwakeIo, sweepAwake, type AwakeIo } from "../../src/run/engine/keep-awake.js";

const ID = "r-20260101-000000";
const here = dirname(fileURLToPath(import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fakeChild(pid?: number): ChildProcess {
  const e = new EventEmitter();
  Object.assign(e, { exitCode: null, signalCode: null, pid, unref: () => undefined, kill: () => true });
  return e as unknown as ChildProcess;
}

/** A repo folder with a run folder, a fake spawner that numbers its pids, and a fake killer. */
function setup(platform: NodeJS.Platform = "darwin") {
  const dir = mkdtempSync(join(tmpdir(), "awake-"));
  dirs.push(dir);
  mkdirSync(runDir(dir, ID), { recursive: true });
  const spawned: string[][] = [];
  const killed: number[] = [];
  let pid = 100;
  const io: AwakeIo = {
    spawner: (cmd, args) => {
      spawned.push([cmd, ...args]);
      return fakeChild(++pid);
    },
    kill: (p) => killed.push(p),
    platform,
    enabled: true,
  };
  const file = join(runDir(dir, ID), "awake.pid");
  return { dir, io, spawned, killed, file };
}

function writeStatus(dir: string, id: string, status: RunFile["status"]): void {
  const run: RunFile = {
    id,
    description: "d",
    mode: "quick",
    specFlow: "merge",
    specApproved: null,
    status,
    next: "implement:T1",
    returnTo: null,
    limitReason: null,
    proposal: null,
    stage: null,
    stagePrefill: null,
    size: null,
    branch: "main",
    baseCommit: null,
    tasks: [],
    createdBranches: [],
    gates: [],
    answers: [],
    humanDecisions: [],
    costUsd: 0,
    costUnknownCalls: 0,
    card: null,
    steps: [],
    estimateSec: null,
    calls: 0,
    fuse: { calls: 40 },
  };
  writeRun(dir, run);
}

describe("Q1 keep awake: the command", () => {
  it("Q1 keep AC-0: macOS runs caffeinate with no pid link: no end for a step, -t seconds at a gate", () => {
    expect(detachedCommand("darwin", null)).toEqual({ cmd: "caffeinate", args: ["-i"] });
    expect(detachedCommand("darwin", 20)).toEqual({ cmd: "caffeinate", args: ["-i", "-t", "1200"] });
  });

  it("Q1 keep AC-0: Linux runs systemd-inhibit holding sleep, with no pid link", () => {
    const step = detachedCommand("linux", null);
    expect(step?.cmd).toBe("systemd-inhibit");
    expect(step?.args.slice(-2)).toEqual(["sleep", "infinity"]);
    expect(detachedCommand("linux", 20)?.args.slice(-2)).toEqual(["sleep", "1200"]);
    expect(step?.args.join(" ")).not.toContain("--pid");
  });

  it("Q1 keep AC-0: a platform with no tool gives null", () => {
    expect(detachedCommand("win32", null)).toBeNull();
  });
});

describe("Q1 keep awake: safe kill and the enabled flag", () => {
  it("Q1 keep AC-9: only a live caffeinate or systemd-inhibit counts; ps gets an argument array", () => {
    expect(isAwakeProcess(1, () => "caffeinate")).toBe(true);
    expect(isAwakeProcess(1, () => "/usr/bin/caffeinate")).toBe(true);
    expect(isAwakeProcess(1, () => "systemd-inhibit")).toBe(true);
    expect(isAwakeProcess(1, () => "node")).toBe(false);
    expect(isAwakeProcess(1, () => null)).toBe(false);
    // The real ps on this host: our own pid is alive and is not a keep-awake tool.
    expect(isAwakeProcess(process.pid)).toBe(false);
  });

  it("Q1 keep AC-9: a disabled AwakeIo starts nothing, kills nothing, prints nothing", () => {
    const t = setup();
    const lines: string[] = [];
    const a = makeAwake(t.dir, ID, 20, (l) => lines.push(l), { ...t.io, enabled: false });
    a.step();
    a.gate();
    a.stop();
    expect(t.spawned).toEqual([]);
    expect(lines).toEqual([]);
    expect(realAwakeIo("darwin", { AGENT_STACK_KEEP_AWAKE: "0" }).enabled).toBe(false);
    expect(realAwakeIo("darwin", {}).enabled).toBe(true);
  });

  it("Q1 keep AC-9: a pid file of a dead pid is only removed by the real killer", () => {
    const t = setup();
    writeFileSync(t.file, "999999\n");
    writeStatus(t.dir, ID, "finished");
    sweepAwake(t.dir);
    expect(existsSync(t.file)).toBe(false);
  });
});

describe("Q1 keep awake: the whole run", () => {
  it("Q1 keep AC-1: a step starts a process with no end and writes its pid to the run folder", () => {
    const t = setup();
    makeAwake(t.dir, ID, 20, () => undefined, t.io).step();
    expect(t.spawned).toEqual([["caffeinate", "-i"]]);
    expect(readFileSync(t.file, "utf-8").trim()).toBe("101");
  });

  it("Q1 keep AC-2: at a gate the step process is replaced by one that ends after awakeAtGateMin", () => {
    const t = setup();
    const a = makeAwake(t.dir, ID, 20, () => undefined, t.io);
    a.step();
    a.gate();
    expect(t.killed).toEqual([101]);
    expect(t.spawned[1]).toEqual(["caffeinate", "-i", "-t", "1200"]);
    expect(readFileSync(t.file, "utf-8").trim()).toBe("102");
  });

  it("Q1 keep AC-2: awakeAtGateMin 0 keeps the gate process until the run ends; Linux uses sleep", () => {
    const t = setup("linux");
    makeAwake(t.dir, ID, 0, () => undefined, t.io).gate();
    expect(t.spawned[0]!.slice(-2)).toEqual(["sleep", "infinity"]);
    const u = setup("linux");
    makeAwake(u.dir, ID, 5, () => undefined, u.io).gate();
    expect(u.spawned[0]!.slice(-2)).toEqual(["sleep", "300"]);
  });

  it("Q1 keep AC-3: on resume the gate process is stopped and the step one starts", () => {
    const t = setup();
    makeAwake(t.dir, ID, 20, () => undefined, t.io).gate();
    makeAwake(t.dir, ID, 20, () => undefined, t.io).step();
    expect(t.killed).toEqual([101]);
    expect(t.spawned[1]).toEqual(["caffeinate", "-i"]);
  });

  it("Q1 keep AC-4: when the run ends the process is stopped and the pid file removed", () => {
    const t = setup();
    const a = makeAwake(t.dir, ID, 20, () => undefined, t.io);
    a.step();
    a.stop();
    expect(t.killed).toEqual([101]);
    expect(existsSync(t.file)).toBe(false);
    expect(() => a.stop()).not.toThrow();
    expect(t.killed).toEqual([101]);
  });

  it("Q1 keep AC-5: a driver command stops the process of a run that is finished, and keeps a waiting one", () => {
    const t = setup();
    makeAwake(t.dir, ID, 20, () => undefined, t.io).gate();
    writeStatus(t.dir, ID, "waiting");
    sweepAwake(t.dir, t.io.kill);
    expect(t.killed).toEqual([]);
    writeStatus(t.dir, ID, "finished");
    sweepAwake(t.dir, t.io.kill);
    expect(t.killed).toEqual([101]);
    expect(existsSync(t.file)).toBe(false);
  });

  it("Q1 keep AC-5: a run marked running whose driver is gone is not running", () => {
    const t = setup();
    makeAwake(t.dir, ID, 20, () => undefined, t.io).step();
    writeStatus(t.dir, ID, "running");
    sweepAwake(t.dir, t.io.kill);
    expect(t.killed).toEqual([101]);
  });

  it("Q1 keep AC-5: a missing tool gives one line", () => {
    const t = setup("linux");
    const lines: string[] = [];
    const child = fakeChild(300);
    makeAwake(t.dir, ID, 20, (l) => lines.push(l), { ...t.io, spawner: () => child }).step();
    child.emit("error", new Error("spawn systemd-inhibit ENOENT"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("systemd-inhibit is not installed");
  });

  it("Q1 keep AC-5: a platform with no tool gives one line and starts nothing", () => {
    const t = setup("win32");
    const lines: string[] = [];
    const a = makeAwake(t.dir, ID, 20, (l) => lines.push(l), {
      ...t.io,
      spawner: () => {
        throw new Error("must not start");
      },
    });
    a.step();
    expect(lines).toHaveLength(1);
    expect(() => a.stop()).not.toThrow();
  });
});

describe("Q1 keep AC-6: run.awakeAtGateMin", () => {
  const config = (run: Record<string, unknown>) => {
    const dir = mkdtempSync(join(tmpdir(), "awake-cfg-"));
    dirs.push(dir);
    mkdirSync(join(dir, ".claude"));
    const routing = JSON.parse(readFileSync(join(here, "..", "..", "templates", "claude", "_routing.json"), "utf8"));
    writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ run, commands: {}, routing }));
    return loadRunConfig(dir);
  };

  it("Q1 keep AC-6: defaults to 20, takes 0 and other numbers, refuses a negative or a text", () => {
    expect(config({}).awakeAtGateMin).toBe(20);
    expect(runSettingDefaults().awakeAtGateMin).toBe(20);
    expect(config({ awakeAtGateMin: 0 }).awakeAtGateMin).toBe(0);
    expect(config({ awakeAtGateMin: 45 }).awakeAtGateMin).toBe(45);
    expect(() => config({ awakeAtGateMin: -1 })).toThrow(/run\.awakeAtGateMin/);
    expect(() => config({ awakeAtGateMin: "20" })).toThrow(/run\.awakeAtGateMin/);
  });
});
