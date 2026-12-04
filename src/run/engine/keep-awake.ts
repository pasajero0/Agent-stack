/**
 * Keep awake (Q1 load guard): while a run is live the machine does not sleep. macOS: `caffeinate -i -w <driver pid>`;
 * Linux: `systemd-inhibit` holding `tail --pid=<driver pid>`. When neither tool exists: one line, no stop.
 * `keepAwake` is this pid-linked tool. The driver uses `makeAwake` below (Q1): the machine does not sleep during the
 * whole run, gate waits included. A step runs with a detached keep-awake process that has no link to the driver pid;
 * its pid is in `<run folder>/awake.pid`. When the driver stops at a gate it replaces that process by one that ends by
 * itself after `run.awakeAtGateMin` minutes (0: until the run ends). On resume it replaces the gate one by a step one;
 * when the run ends it stops it. Any driver command stops the process of a run that is not running or waiting
 * (`sweepAwake`). macOS: `caffeinate -i [-t seconds]`. Linux: `systemd-inhibit` holding `sleep <seconds|infinity>`.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listRuns, pidAlive, readLock, readRun, runDir } from "../store.js";

/** Starts `cmd args`; the real one is `child_process.spawn`, a test passes a fake. */
export type Spawner = (cmd: string, args: string[]) => ChildProcess;

const linkedSpawn: Spawner = (cmd, args) => spawn(cmd, args, { stdio: "ignore" });

/** The command to start for `platform`, or null when the platform has none. */
export function awakeCommand(platform: NodeJS.Platform, pid: number): { cmd: string; args: string[] } | null {
  if (platform === "darwin") return { cmd: "caffeinate", args: ["-i", "-w", String(pid)] };
  if (platform === "linux") {
    return { cmd: "systemd-inhibit", args: ["--what=idle:sleep", "--who=agent-stack", "--why=agent-stack run", "--mode=block", "tail", `--pid=${pid}`, "-f", "/dev/null"] };
  }
  return null;
}

/**
 * Starts the tool. `note` gets the one line when the tool is missing or cannot start. Returns the stop function; the
 * caller calls it when the run ends (the tool also ends by itself when the driver pid is gone).
 */
export function keepAwake(note: (line: string) => void, pid: number = process.pid, platform: NodeJS.Platform = process.platform, spawner: Spawner = linkedSpawn): () => void {
  const c = awakeCommand(platform, pid);
  if (c === null) {
    note(`keep awake: no tool on ${platform}; the machine may sleep during the run`);
    return () => undefined;
  }
  let child: ChildProcess;
  try {
    child = spawner(c.cmd, c.args);
  } catch {
    note(`keep awake: ${c.cmd} could not start; the machine may sleep during the run`);
    return () => undefined;
  }
  child.on("error", () => note(`keep awake: ${c.cmd} is not installed; the machine may sleep during the run`));
  child.unref();
  return () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  };
}

/** Stops the process group of `pid` (the keep-awake process is the leader of its group); a test passes a fake. */
export type Killer = (pid: number) => void;

export interface AwakeIo {
  spawner: Spawner;
  kill: Killer;
  platform: NodeJS.Platform;
  /** False: keep awake starts nothing and prints nothing (the tests). */
  enabled: boolean;
}

const realSpawn: Spawner = (cmd, args) => spawn(cmd, args, { stdio: "ignore", detached: true });

/** The command name of `pid` (`ps -o comm= -p pid`, works on macOS and Linux), or null when the pid is not alive. */
export type CommandOf = (pid: number) => string | null;

const realCommandOf: CommandOf = (pid) => {
  try {
    const out = execFileSync("ps", ["-o", "comm=", "-p", String(pid)], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return out === "" ? null : out;
  } catch {
    return null;
  }
};

/** True when `pid` is alive and its command is `caffeinate` or `systemd-inhibit`: only such a pid is ever killed. */
export function isAwakeProcess(pid: number, commandOf: CommandOf = realCommandOf): boolean {
  const c = commandOf(pid);
  if (c === null) return false;
  const name = c.split(/[\\/]/).pop();
  return name === "caffeinate" || name === "systemd-inhibit";
}

const realKill: Killer = (pid) => {
  if (!isAwakeProcess(pid)) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Already gone.
    }
  }
};

/** The real tools. `AGENT_STACK_KEEP_AWAKE=0` (the tests) starts nothing and prints nothing. */
export function realAwakeIo(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): AwakeIo {
  if (env.AGENT_STACK_KEEP_AWAKE === "0") {
    return {
      spawner: () => {
        throw new Error("keep awake is off");
      },
      kill: () => undefined,
      platform,
      enabled: false,
    };
  }
  return { spawner: realSpawn, kill: realKill, platform, enabled: true };
}

/**
 * The command for `platform`: it ends by itself after `minutes`, or runs until it is stopped when `minutes` is null.
 * Null when the platform has no tool.
 */
export function detachedCommand(platform: NodeJS.Platform, minutes: number | null): { cmd: string; args: string[] } | null {
  const sec = minutes === null ? null : Math.max(1, Math.round(minutes * 60));
  if (platform === "darwin") return { cmd: "caffeinate", args: sec === null ? ["-i"] : ["-i", "-t", String(sec)] };
  if (platform === "linux") {
    return { cmd: "systemd-inhibit", args: ["--what=idle:sleep", "--who=agent-stack", "--why=agent-stack run", "--mode=block", "sleep", sec === null ? "infinity" : String(sec)] };
  }
  return null;
}

const pidFile = (dir: string, id: string): string => join(runDir(dir, id), "awake.pid");

function readPid(file: string): number | null {
  try {
    const n = Number(readFileSync(file, "utf-8").trim());
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/**
 * Stops the process in the pid file of run `id` and removes the file. Nothing when there is no file. The real killer
 * kills only a live caffeinate or systemd-inhibit (`isAwakeProcess`); for any other pid it only removes the file.
 */
export function stopAwakeOf(dir: string, id: string, kill: Killer): void {
  const file = pidFile(dir, id);
  if (!existsSync(file)) return;
  const pid = readPid(file);
  if (pid !== null) kill(pid);
  rmSync(file, { force: true });
}

/**
 * Any driver command: stops the process of every run that is not running or waiting. A run marked running whose
 * driver is gone (no live lock pid) counts as not running.
 */
export function sweepAwake(dir: string, kill: Killer = realKill): void {
  const lock = readLock(dir);
  for (const id of listRuns(dir)) {
    if (!existsSync(pidFile(dir, id))) continue;
    const run = readRun(dir, id);
    const active = run !== null && (run.status === "waiting" || (run.status === "running" && lock?.id === id && pidAlive(lock.pid)));
    if (!active) stopAwakeOf(dir, id, kill);
  }
}

export interface Awake {
  /** A step runs: replace any process by one with no end. */
  step(): void;
  /** The driver stops at a gate: replace it by one that ends after the gate minutes. */
  gate(): void;
  /** The run ended: stop it. */
  stop(): void;
}

/**
 * The keep-awake of one run. `note` gets the one line when the tool is missing or cannot start. `gateMin` is
 * `run.awakeAtGateMin`.
 */
export function makeAwake(dir: string, id: string, gateMin: number, note: (line: string) => void, io: AwakeIo): Awake {
  const start = (minutes: number | null): void => {
    if (!io.enabled) return;
    stopAwakeOf(dir, id, io.kill);
    const c = detachedCommand(io.platform, minutes);
    if (c === null) {
      note(`keep awake: no tool on ${io.platform}; the machine may sleep during the run`);
      return;
    }
    let child: ChildProcess;
    try {
      child = io.spawner(c.cmd, c.args);
    } catch {
      note(`keep awake: ${c.cmd} could not start; the machine may sleep during the run`);
      return;
    }
    child.on("error", () => note(`keep awake: ${c.cmd} is not installed; the machine may sleep during the run`));
    child.unref();
    if (child.pid !== undefined) writeFileSync(pidFile(dir, id), `${child.pid}\n`);
  };
  return {
    step: () => start(null),
    gate: () => start(gateMin === 0 ? null : gateMin),
    stop: () => stopAwakeOf(dir, id, io.kill),
  };
}
