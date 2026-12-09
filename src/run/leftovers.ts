/**
 * Leftover processes of a run (stop1). The run mark: `AGENT_STACK_OWNER`, which the driver puts into the
 * environment of every claude call and every check, so everything they start inherits it.
 */

import { execFile, execFileSync, spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

import { clock } from "./engine/timing.js";
import type { CleanupRecord, CleanupWhen, Next, OwnSet, ProcEntry } from "./types.js";

export type { ProcEntry };

export interface ProcessIo {
  /** The processes of the list, or the reason the list cannot be read. */
  read(): ProcEntry[] | { error: string };
  /** One reading that does not block the event loop while `ps` runs. Same result and reasons as `read()`. */
  readAsync(): Promise<ProcEntry[] | { error: string }>;
  /** SIGKILL to one pid; throws as process.kill does. */
  kill(pid: number): void;
  /** null when the driver sees its own test child with its parent pid and start time, else the reason. */
  markCheck(): string | null;
}

/** The output buffer of one `ps` call (AC-31). */
export const PS_MAX_BUFFER = 64 * 1024 * 1024;

/** The time one `read()` has in all, in ms. */
const READ_BUDGET_MS = 10_000;

const NAME_RULE = /^(\S+)( \([^)]{1,40}\))?/;
const CONTROL = /[\u0000-\u001f\u007f]/g;

/** The name of a process: base name of the program, then the bracket title if any; at most 60 characters. */
export function procName(command: string): string {
  const clean = command.replace(CONTROL, "?");
  const m = NAME_RULE.exec(clean);
  if (!m) return "";
  const first = m[1] ?? "";
  const base = first.slice(first.lastIndexOf("/") + 1) || first;
  return `${base}${m[2] ?? ""}`.slice(0, 60);
}

/** `etime` `[[dd-]hh:]mm:ss` to seconds, or null. */
export function etimeToAgeSec(etime: string): number | null {
  const m = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(etime.trim());
  if (!m) return null;
  const [, d, h, mi, s] = m;
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(mi) * 60 + Number(s);
}

/** The reason for a failed `ps` call (an error of `execFileSync`). */
export function psFailure(err: unknown): string {
  const e = (err ?? {}) as { code?: unknown; status?: unknown; stderr?: unknown };
  if (e.code === "ENOENT") return "ps not found";
  if (e.code === "ETIMEDOUT") return "ps timed out after 10 s";
  if (e.code === "ENOBUFS" || e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return "ps output is larger than 64 MiB";
  const stderr = typeof e.stderr === "string" ? e.stderr : Buffer.isBuffer(e.stderr) ? e.stderr.toString("utf8") : "";
  const line = (stderr.split("\n")[0] ?? "").trim().slice(0, 120);
  return `ps failed: ${line}`;
}

const OWNER_KEY = "AGENT_STACK_OWNER=";

function ownerOf(envPart: string): string | null {
  let from = 0;
  for (;;) {
    const i = envPart.indexOf(OWNER_KEY, from);
    if (i < 0) return null;
    if (i === 0 || envPart[i - 1] === " ") {
      const value = /^\S+/.exec(envPart.slice(i + OWNER_KEY.length));
      return value ? value[0] : null;
    }
    from = i + 1;
  }
}

/** pid ppid pgid state etime, then `lstart` (five C-locale words, groups 6 to 10), then the command (group 11). */
const MAC_LINE =
  /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+([A-Z][a-z]{2}) +([A-Z][a-z]{2}) +(\d{1,2}) +(\d{2}:\d{2}:\d{2}) +(\d{4})\s+(.*)$/;

/** Joins the two macOS `ps` outputs (with and without the environment) into entries. */
export function parseMacList(withEnv: string, plain: string): ProcEntry[] {
  const commands = new Map<number, string>();
  for (const line of plain.split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m) commands.set(Number(m[1]), m[2] ?? "");
  }
  const out: ProcEntry[] = [];
  for (const line of withEnv.split("\n")) {
    const m = MAC_LINE.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    const full = m[11] ?? "";
    const own = commands.get(pid);
    let owner: string | null = null;
    if (own !== undefined && full.startsWith(own)) owner = ownerOf(full.slice(own.length).replace(/^ /, ""));
    out.push({
      pid,
      ppid: Number(m[2]),
      pgid: Number(m[3]),
      zombie: (m[4] ?? "").startsWith("Z"),
      ageSec: etimeToAgeSec(m[5] ?? ""),
      name: procName(own ?? full),
      owner,
      start: `${m[6]} ${m[7]} ${m[8]} ${m[9]} ${m[10]}`,
    });
  }
  return out;
}

/** Field 22 of a Linux `/proc/<pid>/stat` line (the 20th after the last `)`), or null when missing or not a number. */
export function linuxStart(stat: string): string | null {
  const close = stat.lastIndexOf(")");
  if (close < 0) return null;
  const f = stat.slice(close + 1).trim().split(/\s+/);
  const v = f[19];
  return v !== undefined && /^[0-9]+$/.test(v) ? v : null;
}

/** State, ppid and pgrp of a Linux `/proc/<pid>/stat` line: the fields after the last `)`. */
export function parseLinuxStat(stat: string): { state: string; ppid: number; pgid: number } | null {
  const close = stat.lastIndexOf(")");
  if (close < 0) return null;
  const f = stat.slice(close + 1).trim().split(/\s+/);
  const ppid = Number(f[1]);
  const pgid = Number(f[2]);
  if (!f[0] || f.length < 3 || !Number.isInteger(ppid) || !Number.isInteger(pgid)) return null;
  return { state: f[0], ppid, pgid };
}

const NOT_VISIBLE = "the driver's child is not visible in the process list";
const NO_START = "the process list gives no start time";
const TIMED_OUT = "ps timed out after 10 s";

/** null when the list has the child with parent pid `driverPid` and a start time, else the reason. */
export function markReason(list: ProcEntry[], childPid: number, driverPid: number): string | null {
  const e = list.find((x) => x.pid === childPid && x.ppid === driverPid);
  if (!e) return NOT_VISIBLE;
  return e.start === null ? NO_START : null;
}

const psEnv = (): NodeJS.ProcessEnv => ({ ...process.env, LC_ALL: "C" });

const MAC_FIRST = ["-A", "-ww", "-E", "-o", "pid=,ppid=,pgid=,state=,etime=,lstart=,command="];
const MAC_SECOND = ["-A", "-ww", "-o", "pid=,command="];

function runPs(args: string[], deadline: number, bin: string): string | { error: string } {
  const left = deadline - Date.now();
  if (left <= 0) return { error: TIMED_OUT };
  try {
    return execFileSync(bin, args, {
      encoding: "utf8",
      timeout: left,
      maxBuffer: PS_MAX_BUFFER,
      env: psEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    return { error: psFailure(err) };
  }
}

function runPsAsync(args: string[], deadline: number, bin: string): Promise<string | { error: string }> {
  const left = deadline - Date.now();
  if (left <= 0) return Promise.resolve({ error: TIMED_OUT });
  return new Promise((resolve) => {
    try {
      execFile(
        bin,
        args,
        { encoding: "utf8", timeout: left, maxBuffer: PS_MAX_BUFFER, env: psEnv() },
        (err, stdout, stderr) => {
          if (!err) {
            resolve(String(stdout));
            return;
          }
          const e = err as { killed?: unknown; signal?: unknown; code?: unknown; stderr?: unknown };
          if (e.killed === true && e.signal) {
            resolve({ error: TIMED_OUT });
            return;
          }
          resolve({ error: psFailure({ code: e.code, stderr: e.stderr ?? stderr }) });
        },
      );
    } catch (err) {
      resolve({ error: psFailure(err) });
    }
  });
}

function readMac(deadline: number): ProcEntry[] | { error: string } {
  const withEnv = runPs(MAC_FIRST, deadline, "/bin/ps");
  if (typeof withEnv !== "string") return withEnv;
  const plain = runPs(MAC_SECOND, deadline, "/bin/ps");
  if (typeof plain !== "string") return plain;
  return parseMacList(withEnv, plain);
}

async function readMacAsync(deadline: number): Promise<ProcEntry[] | { error: string }> {
  const withEnv = await runPsAsync(MAC_FIRST, deadline, "/bin/ps");
  if (typeof withEnv !== "string") return withEnv;
  const plain = await runPsAsync(MAC_SECOND, deadline, "/bin/ps");
  if (typeof plain !== "string") return plain;
  return parseMacList(withEnv, plain);
}

function readFileOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

const LINUX_PS = ["-A", "-o", "pid=,etime="];

function procNames(): string[] | null {
  try {
    return readdirSync("/proc");
  } catch {
    return null;
  }
}

function readLinux(deadline: number): ProcEntry[] | { error: string } {
  const names = procNames();
  if (names === null) return { error: "/proc cannot be read" };
  return linuxEntries(names, runPs(LINUX_PS, deadline, "ps"));
}

async function readLinuxAsync(deadline: number): Promise<ProcEntry[] | { error: string }> {
  const names = procNames();
  if (names === null) return { error: "/proc cannot be read" };
  return linuxEntries(names, await runPsAsync(LINUX_PS, deadline, "ps"));
}

function linuxEntries(names: string[], ps: string | { error: string }): ProcEntry[] {
  const ages = new Map<number, number | null>();
  if (typeof ps === "string") {
    for (const line of ps.split("\n")) {
      const m = /^\s*(\d+)\s+(\S+)\s*$/.exec(line);
      if (m) ages.set(Number(m[1]), etimeToAgeSec(m[2] ?? ""));
    }
  }
  const out: ProcEntry[] = [];
  for (const n of names) {
    if (!/^[0-9]+$/.test(n)) continue;
    const pid = Number(n);
    const stat = readFileOrNull(`/proc/${n}/stat`);
    const parsed = stat === null ? null : parseLinuxStat(stat);
    if (stat === null || !parsed) continue;
    const cmdline = readFileOrNull(`/proc/${n}/cmdline`);
    const environ = readFileOrNull(`/proc/${n}/environ`);
    let owner: string | null = null;
    if (environ !== null) {
      for (const item of environ.split("\0")) {
        if (item.startsWith(OWNER_KEY)) {
          owner = item.slice(OWNER_KEY.length);
          break;
        }
      }
    }
    const command = (cmdline ?? "").replace(/\0/g, " ").trim();
    const comm = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
    out.push({
      pid,
      ppid: parsed.ppid,
      pgid: parsed.pgid,
      zombie: parsed.state.startsWith("Z"),
      ageSec: ages.get(pid) ?? null,
      name: procName(command || comm),
      owner,
      start: linuxStart(stat),
    });
  }
  return out;
}

function unsupported(): string | null {
  const p = process.platform;
  return p === "darwin" || p === "linux" ? null : `platform ${p} is not supported`;
}

function readReal(): ProcEntry[] | { error: string } {
  const bad = unsupported();
  if (bad) return { error: bad };
  const deadline = Date.now() + READ_BUDGET_MS;
  return process.platform === "darwin" ? readMac(deadline) : readLinux(deadline);
}

async function readRealAsync(): Promise<ProcEntry[] | { error: string }> {
  const bad = unsupported();
  if (bad) return { error: bad };
  const deadline = Date.now() + READ_BUDGET_MS;
  return process.platform === "darwin" ? readMacAsync(deadline) : readLinuxAsync(deadline);
}

export const realProcesses: ProcessIo = {
  read: readReal,
  readAsync: readRealAsync,
  kill(pid) {
    process.kill(pid, "SIGKILL");
  },
  markCheck() {
    const bad = unsupported();
    if (bad) return bad;
    const child = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
    let spawnError = "/bin/sleep did not start";
    child.on("error", (err: Error) => {
      spawnError = err.message;
    });
    try {
      if (child.pid === undefined) return `sleep could not start: ${spawnError}`;
      const list = readReal();
      if ("error" in list) return list.error;
      return markReason(list, child.pid, process.pid);
    } finally {
      child.kill("SIGKILL");
    }
  },
};

/** The mark-check answer per io, for the life of the process: null passed, a string is the cleanup-off reason. */
const markAnswers = new WeakMap<ProcessIo, string | null>();

/**
 * The mark check of one io, asked once per process (stop1): later calls give the stored answer. An io that is off
 * keeps its reason and never passes again.
 */
export function markCheckOnce(io: ProcessIo): string | null {
  if (markAnswers.has(io)) return markAnswers.get(io) ?? null;
  const answer = io.markCheck();
  markAnswers.set(io, answer);
  return answer;
}

/** watch1: cleanup is on for this io (its mark check passed and no reading error turned it off since). */
export const cleanupOn = (io: ProcessIo): boolean => markCheckOnce(io) === null;

/** watch1 AC-8: this io is in the cleanup-off state; unlike `cleanupOn`, it never runs the mark check. */
export const cleanupIsOff = (io: ProcessIo): boolean => typeof markAnswers.get(io) === "string";

/**
 * watch1 AC-15: a reading error turns cleanup off for this io, for the life of the process. False when it was off
 * already, so the caller prints the cleanup-off line once.
 */
export function turnCleanupOff(io: ProcessIo, reason: string): boolean {
  if (typeof markAnswers.get(io) === "string") return false;
  markAnswers.set(io, reason);
  return true;
}

/** The line the driver prints when cleanup turns off (watch1 Contract, "Cleanup off"). */
export const cleanupOffLine = (reason: string): string =>
  `Cleanup is off: the driver cannot read the process list here (${reason}). It cannot find processes this run leaves behind. Run the driver from a terminal outside the sandbox.`;

/** One entry of the run mark: `<run id>:<driver pid>`. */
const MARK_TOKEN = /^r-[0-9]{8}-[0-9]{6}:[1-9][0-9]*$/;

/** The most tokens one run mark holds, the own token included (AC-23). */
const MARK_LIMIT = 8;

/**
 * The value of `AGENT_STACK_OWNER` the driver gives a child (AC-1, AC-23): the parts of the driver's own
 * inherited value that are mark tokens, in their order, then the own token `<runId>:<pid>`; joined by `,`.
 * Other parts are dropped; of the inherited tokens only the last 7 stay, so the value holds at most 8.
 */
export function ownerValue(inherited: string | undefined, runId: string, pid: number): string {
  const kept = (inherited ?? "").split(",").filter((part) => MARK_TOKEN.test(part));
  return [...kept.slice(-(MARK_LIMIT - 1)), `${runId}:${pid}`].join(",");
}

/** Which tokens a scan looks for: one exact token, or a test on each token (at `--resume`). */
export type TokenMatch = string | ((token: string) => boolean);

/**
 * stop1 AC-5: the tokens of a driver of run `runId` killed with SIGKILL: `<runId>:<P>` where P is not `self` and
 * `alive(P)` is false. Their processes are leftover processes; the next `--resume` kills them.
 */
export function deadDriverToken(runId: string, self: number, alive: (pid: number) => boolean): (token: string) => boolean {
  const prefix = `${runId}:`;
  return (token) => {
    if (!token.startsWith(prefix) || !MARK_TOKEN.test(token)) return false;
    const pid = Number(token.slice(prefix.length));
    return pid !== self && !alive(pid);
  };
}

export type { CleanupRecord, CleanupWhen };

/** What one cleanup did: the counted entries (in pid order), how many of them could not be killed, a read error. */
export interface CleanupResult {
  when: CleanupWhen;
  counted: ProcEntry[];
  failed: number;
  error: string | null;
}

/** The most scans in one cleanup (AC-24). */
const MAX_SCANS = 3;
/** The most `killed` entries in one record, and names in one line (AC-25). */
const MAX_KILLED = 20;
const MAX_NAMES = 5;

function holds(owner: string | null, match: TokenMatch): boolean {
  if (owner === null) return false;
  const test = typeof match === "string" ? (t: string) => t === match : match;
  return owner.split(",").some(test);
}

/** The key of the same process (watch1): pid and start time. */
export const procKey = (pid: number, start: string): string => `${pid} ${start}`;

/** The protected pids: 1, the driver and its ancestors, by the ppid chain from `process.pid` in this list. */
export function protectedPids(list: ProcEntry[]): Set<number> {
  const parent = new Map(list.map((e) => [e.pid, e.ppid]));
  const out = new Set<number>([1]);
  let pid: number | undefined = process.pid;
  while (pid !== undefined && pid > 0 && !out.has(pid)) {
    out.add(pid);
    pid = parent.get(pid);
  }
  return out;
}

/** One read of the list: the entries that hold the match, without zombies, pid 1, the driver and its ancestors. */
export function scan(io: ProcessIo, match: TokenMatch): ProcEntry[] | { error: string } {
  const list = io.read();
  if ("error" in list) return list;
  const skip = protectedPids(list);
  return list.filter((e) => !e.zombie && !skip.has(e.pid) && holds(e.owner, match));
}

function killFailed(io: ProcessIo, pid: number): boolean {
  try {
    io.kill(pid);
    return false;
  } catch (err) {
    return (err as { code?: unknown } | null)?.code !== "ESRCH";
  }
}

/**
 * Kills the leftovers of an own process set (watch1). Each reading (at most 3, through `read()`): `set.add`, then
 * SIGKILL to each set entry the reading shows as the same process (pid and start time), not a zombie, not protected,
 * and not signalled yet. Stops at the first reading that signals no new pid. An entry in `group` (the group step one
 * just killed) gets SIGKILL but is not counted. A kill error other than ESRCH counts the pid as failed. Counted
 * entries carry the name and age of the latest reading that showed them alive.
 */
export function cleanup(io: ProcessIo, set: OwnSet, when: CleanupWhen, group?: number): CleanupResult {
  const signalled = new Set<string>();
  const counted = new Map<string, ProcEntry>();
  let failed = 0;
  let error: string | null = null;
  for (let i = 0; i < MAX_SCANS; i++) {
    const list = io.read();
    if ("error" in list) {
      error = list.error;
      break;
    }
    set.add(list);
    const own = new Set(set.members().map((m) => procKey(m.pid, m.start)));
    const skip = protectedPids(list);
    let fresh = 0;
    for (const e of list) {
      if (e.start === null || e.zombie || skip.has(e.pid)) continue;
      const key = procKey(e.pid, e.start);
      if (!own.has(key)) continue;
      if (counted.has(key)) counted.set(key, e);
      if (signalled.has(key)) continue;
      signalled.add(key);
      fresh++;
      const bad = killFailed(io, e.pid);
      if (group !== undefined && e.pgid === group) continue;
      counted.set(key, e);
      if (bad) failed++;
    }
    if (fresh === 0) break;
  }
  return { when, counted: [...counted.values()].sort((a, b) => a.pid - b.pid), failed, error };
}

/** The cleanup record, or null when the cleanup counted nothing. */
export function cleanupRecord(result: CleanupResult, step: Next, at: string = new Date().toISOString()): CleanupRecord | null {
  if (result.counted.length === 0) return null;
  return {
    at,
    step,
    when: result.when,
    count: result.counted.length,
    failed: result.failed,
    killed: result.counted.slice(0, MAX_KILLED).map((e) => ({ name: e.name, ageSec: e.ageSec })),
  };
}

/** The Contract's line of one cleanup record. */
export function cleanupLine(record: CleanupRecord): string {
  const k = record.count - record.failed;
  const names = record.killed
    .slice(0, MAX_NAMES)
    .map((e) => `${e.name} (${e.ageSec === null ? "?" : clock(e.ageSec)})`)
    .join(", ");
  const more = record.count > MAX_NAMES ? ` and ${record.count - MAX_NAMES} more` : "";
  const fail = record.failed > 0 ? `; could not kill ${record.failed}` : "";
  return `Cleanup after ${record.step} (${record.when}): killed ${k} leftover process${k === 1 ? "" : "es"} of this run: ${names}${more}${fail}`;
}
