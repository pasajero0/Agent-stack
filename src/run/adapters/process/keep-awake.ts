/**
 * Keep awake (Q1 load guard): while a run is live the machine does not sleep. Every keep-awake process ends by itself
 * (defect 131). macOS: `caffeinate -i -w <driver pid>`; Linux: `systemd-inhibit` holding `tail --pid=<driver pid>`.
 * When neither tool exists: one line, no stop.
 * `keepAwake` is this pid-linked tool. The driver uses `makeAwake` below (Q1): the machine does not sleep during the
 * whole run, gate waits included. A step runs with a detached process tied to the driver pid; its pid is in
 * `<run folder>/awake.pid`. When the driver stops at a gate it replaces that process by one that outlives the driver
 * and has a time limit: `run.awakeAtGateMin` minutes, or 12 hours when it is 0. On resume it replaces the gate one by
 * a step one; when the run ends it stops it. Any driver command stops the process of a run that is not running or
 * waiting (`sweepAwake`). A pid stays in `awake.pid` while its process may still live (`leftoverAwake` names it).
 * Gate command: macOS `caffeinate -i -t <seconds>`; Linux `systemd-inhibit` holding `sleep <seconds>`.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AWAKE_OVERLAP_MS } from "../../core/config/lists.js";
import { listRuns, pidAlive, readLock, readRun, runDir } from "../../core/run-file/store.js";

/** Starts `cmd args`; the real one is `child_process.spawn`, a test passes a fake. */
export type Spawner = (cmd: string, args: string[]) => ChildProcess;

const linkedSpawn: Spawner = (cmd, args) => spawn(cmd, args, { stdio: "ignore" });

const inhibit = (...hold: string[]): { cmd: string; args: string[] } => ({
  cmd: "systemd-inhibit",
  args: ["--what=idle:sleep", "--who=agent-stack", "--why=agent-stack run", "--mode=block", ...hold],
});

/** The command that ends when `pid` ends, or null when the platform has none. */
export function awakeCommand(platform: NodeJS.Platform, pid: number): { cmd: string; args: string[] } | null {
  if (platform === "darwin") return { cmd: "caffeinate", args: ["-i", "-s", "-w", String(pid)] };
  if (platform === "linux") return inhibit("tail", `--pid=${pid}`, "-f", "/dev/null");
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

/**
 * Stops the process group of `pid` (the keep-awake process is the leader of its group); a test passes a fake.
 * `true` only when the process is gone or was stopped; `false` otherwise.
 */
export type Killer = (pid: number) => boolean;

export interface AwakeIo {
  spawner: Spawner;
  kill: Killer;
  /** How `leftoverAwake` reads a command name; the real `ps` when not given. */
  commandOf?: CommandOf;
  platform: NodeJS.Platform;
  /** False: keep awake starts nothing and prints nothing (the tests). */
  enabled: boolean;
}

const realSpawn: Spawner = (cmd, args) => spawn(cmd, args, { stdio: "ignore", detached: true });

/** The command name of `pid` (`ps -o comm= -p pid`, works on macOS and Linux), or null when `ps` does not give it. */
type CommandOf = (pid: number) => string | null;

const realCommandOf: CommandOf = (pid) => {
  try {
    const out = execFileSync("ps", ["-o", "comm=", "-p", String(pid)], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return out === "" ? null : out;
  } catch {
    return null;
  }
};

const isAwakeName = (command: string): boolean => {
  const name = command.split(/[\\/]/).pop();
  return name === "caffeinate" || name === "systemd-inhibit";
};

/** True when `pid` is alive and its command is `caffeinate` or `systemd-inhibit`: only such a pid is ever killed. */
export function isAwakeProcess(pid: number, commandOf: CommandOf = realCommandOf): boolean {
  const c = commandOf(pid);
  return c !== null && isAwakeName(c);
}

/** `process.kill`; a negative pid is a process group, signal 0 only asks. A test passes a fake. */
type Signal = (pid: number, signal: NodeJS.Signals | 0) => void;

const realSignal: Signal = (pid, signal) => {
  process.kill(pid, signal);
};

const noSuchProcess = (e: unknown): boolean => (e as NodeJS.ErrnoException).code === "ESRCH";

/**
 * The real killer. True: the pid is gone, another program has it now (it is not signalled), or the kill succeeded.
 * False: the process may still live, because its command cannot be read or the kill was refused.
 */
export function awakeKiller(commandOf: CommandOf = realCommandOf, signal: Signal = realSignal): Killer {
  return (pid) => {
    try {
      signal(pid, 0);
    } catch (e) {
      if (noSuchProcess(e)) return true;
    }
    const command = commandOf(pid);
    if (command === null) return false;
    if (!isAwakeName(command)) return true;
    try {
      signal(-pid, "SIGTERM");
      return true;
    } catch {
      try {
        signal(pid, "SIGTERM");
        return true;
      } catch (e) {
        return noSuchProcess(e);
      }
    }
  };
}

const realKill: Killer = awakeKiller();

/** The real tools. `AGENT_STACK_KEEP_AWAKE=0` (the tests) starts nothing and prints nothing. */
export function realAwakeIo(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): AwakeIo {
  if (env.AGENT_STACK_KEEP_AWAKE === "0") {
    return {
      spawner: () => {
        throw new Error("keep awake is off");
      },
      kill: () => false,
      platform,
      enabled: false,
    };
  }
  return { spawner: realSpawn, kill: realKill, platform, enabled: true };
}

/** The command that outlives the driver and ends by itself after `minutes`. Null when the platform has no tool. */
export function detachedCommand(platform: NodeJS.Platform, minutes: number): { cmd: string; args: string[] } | null {
  const sec = String(Math.max(1, Math.round(minutes * 60)));
  if (platform === "darwin") return { cmd: "caffeinate", args: ["-i", "-s", "-t", sec] };
  if (platform === "linux") return inhibit("sleep", sec);
  return null;
}

/** The limit at a gate when `run.awakeAtGateMin` is 0. */
const GATE_CAP_MIN = 12 * 60;

const pidFile = (dir: string, id: string): string => join(runDir(dir, id), "awake.pid");

/** The pids in the file, one per line. More than one: an older process could not be stopped. */
function readPids(file: string): number[] {
  try {
    return readFileSync(file, "utf-8")
      .split(/\r?\n/)
      .map((line) => Number(line.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
  } catch {
    return [];
  }
}

const writePids = (file: string, pids: number[]): void => writeFileSync(file, pids.map((p) => `${p}\n`).join(""));

/**
 * Stops the processes in the pid file of run `id`. The file keeps the pids that may still live; when there are none it
 * is removed. Nothing when there is no file. The real killer is `awakeKiller`.
 */
export function stopAwakeOf(dir: string, id: string, kill: Killer, keep: readonly number[] = []): void {
  const file = pidFile(dir, id);
  if (!existsSync(file)) return;
  const left = readPids(file).filter((pid) => keep.includes(pid) || kill(pid) !== true);
  if (left.length === 0) rmSync(file, { force: true });
  else writePids(file, left);
}

/** The ids of the runs that have a pid file and are not running or waiting. */
function idleAwakeRuns(dir: string): string[] {
  const lock = readLock(dir);
  return listRuns(dir).filter((id) => {
    if (!existsSync(pidFile(dir, id))) return false;
    const run = readRun(dir, id);
    // A run marked running whose driver is gone (no live lock pid) counts as not running.
    return !(run !== null && (run.status === "waiting" || (run.status === "running" && lock?.id === id && pidAlive(lock.pid))));
  });
}

/** Any driver command: stops the process of every run that is not running or waiting. */
export function sweepAwake(dir: string, kill: Killer = realKill, keep: readonly number[] = []): void {
  for (const id of idleAwakeRuns(dir)) stopAwakeOf(dir, id, kill, keep);
}

/**
 * One line per keep-awake that is left of a run that is not live. Call it after `sweepAwake`. When the process list gives
 * no answer for a pid, the line says so and asks to confirm it before the kill. A pid of another program has no line.
 */
export function leftoverAwake(dir: string, commandOf: CommandOf = realCommandOf): string[] {
  return idleAwakeRuns(dir).flatMap((id) =>
    readPids(pidFile(dir, id)).flatMap((pid) => {
      const head = `Leftover keep-awake of run ${id} (not live): pid ${pid}`;
      const command = commandOf(pid);
      if (command === null) {
        return [`${head} was not checked. Outside the sandbox, first confirm that it is caffeinate or systemd-inhibit: ps -p ${pid} -o comm= — then: kill ${pid}`];
      }
      return isAwakeName(command) ? [`${head}. Stop it outside the sandbox: kill ${pid}`] : [];
    })
  );
}

export interface Awake {
  /** A step runs: replace any process by one tied to the driver. */
  step(): void;
  /** The driver stops at a gate: replace it by one that ends after the gate minutes. */
  gate(): void;
  /** The run ended: stop it. */
  stop(): void;
  /** The pids of the hold started last; the sweep never stops them. */
  held?(): number[];
}

/**
 * The keep-awake of one run. `note` gets the one line when the tool is missing or cannot start. `gateMin` is
 * `run.awakeAtGateMin`.
 */
export function makeAwake(dir: string, id: string, gateMin: number, note: (line: string) => void, io: AwakeIo): Awake {
  let pending: ReturnType<typeof setTimeout> | null = null;
  let held: number[] = [];
  const cancel = (): void => {
    if (pending !== null) clearTimeout(pending);
    pending = null;
  };
  // Defect 155: the new hold starts first; the older holds stop after `overlapMs` (0: at once), never the new one.
  const start = (c: { cmd: string; args: string[] } | null, overlapMs: number): void => {
    if (!io.enabled) return;
    cancel();
    held = [];
    if (c === null) {
      stopAwakeOf(dir, id, io.kill);
      note(`keep awake: no tool on ${io.platform}; the machine may sleep during the run`);
      return;
    }
    const file = pidFile(dir, id);
    let child: ChildProcess;
    try {
      child = io.spawner(c.cmd, c.args);
    } catch {
      stopAwakeOf(dir, id, io.kill);
      note(`keep awake: ${c.cmd} could not start; the machine may sleep during the run`);
      return;
    }
    child.on("error", () => note(`keep awake: ${c.cmd} is not installed; the machine may sleep during the run`));
    child.unref();
    if (child.pid !== undefined) {
      held = [child.pid];
      writePids(file, [...readPids(file), child.pid]);
    }
    const keep = held;
    if (overlapMs <= 0) {
      stopAwakeOf(dir, id, io.kill, keep);
      return;
    }
    pending = setTimeout(() => {
      pending = null;
      stopAwakeOf(dir, id, io.kill, keep);
    }, overlapMs);
    pending.unref();
  };
  return {
    step: () => start(awakeCommand(io.platform, process.pid), AWAKE_OVERLAP_MS),
    // The driver ends right after a gate hold starts, so the step hold is stopped at once (the new hold is already running).
    gate: () => start(detachedCommand(io.platform, gateMin === 0 ? GATE_CAP_MIN : gateMin), 0),
    stop: () => {
      cancel();
      held = [];
      stopAwakeOf(dir, id, io.kill);
    },
    held: () => held,
  };
}
