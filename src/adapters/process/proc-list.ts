/**
 * The process list (stop1): reads it on macOS (`ps`) and Linux (`/proc` and `ps`) and parses it into entries.
 * Cleanup of leftover processes (`leftovers.ts`) works on these entries.
 */

import { execFile, execFileSync, spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

import type { ProcEntry } from "../../run/core/types/types.js";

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

/** The options of one `ps` call: C locale, the time left, the output buffer. */
const psOptions = (left: number) =>
  ({ encoding: "utf8", timeout: left, maxBuffer: PS_MAX_BUFFER, env: { ...process.env, LC_ALL: "C" } }) as const;

const MAC_FIRST = ["-A", "-ww", "-E", "-o", "pid=,ppid=,pgid=,state=,etime=,lstart=,command="];
const MAC_SECOND = ["-A", "-ww", "-o", "pid=,command="];

function runPs(args: string[], deadline: number, bin: string): string | { error: string } {
  const left = deadline - Date.now();
  if (left <= 0) return { error: TIMED_OUT };
  try {
    return execFileSync(bin, args, { ...psOptions(left), stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    return { error: psFailure(err) };
  }
}

function runPsAsync(args: string[], deadline: number, bin: string): Promise<string | { error: string }> {
  const left = deadline - Date.now();
  if (left <= 0) return Promise.resolve({ error: TIMED_OUT });
  return new Promise((resolve) => {
    try {
      execFile(bin, args, psOptions(left), (err, stdout, stderr) => {
        const e = err as { killed?: unknown; signal?: unknown; code?: unknown; stderr?: unknown } | null;
        if (!e) resolve(String(stdout));
        else if (e.killed === true && e.signal) resolve({ error: TIMED_OUT });
        else resolve({ error: psFailure({ code: e.code, stderr: e.stderr ?? stderr }) });
      });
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
    const owner = environ?.split("\0").find((item) => item.startsWith(OWNER_KEY))?.slice(OWNER_KEY.length) ?? null;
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
