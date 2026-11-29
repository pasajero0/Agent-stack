/**
 * Leftover processes of a run (stop1). The run mark: `AGENT_STACK_OWNER`, which the driver puts into the
 * environment of every claude call and every check, so everything they start inherits it.
 */

import { execFileSync, spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

export interface ProcEntry {
  pid: number;
  ppid: number;
  pgid: number;
  zombie: boolean;
  ageSec: number | null;
  name: string;
  owner: string | null;
}

export interface ProcessIo {
  /** The processes of the list, or the reason the list cannot be read. */
  read(): ProcEntry[] | { error: string };
  /** SIGKILL to one pid; throws as process.kill does. */
  kill(pid: number): void;
  /** null when a marked test process shows in `read()`, else the reason. */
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

/** Joins the two macOS `ps` outputs (with and without the environment) into entries. */
export function parseMacList(withEnv: string, plain: string): ProcEntry[] {
  const commands = new Map<number, string>();
  for (const line of plain.split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m) commands.set(Number(m[1]), m[2] ?? "");
  }
  const out: ProcEntry[] = [];
  for (const line of withEnv.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    const full = m[6] ?? "";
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
    });
  }
  return out;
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

const NOT_VISIBLE = "the run mark is not visible in the process list";

/** null when an entry holds the exact owner `check:<pid>`, else the reason. */
export function markReason(list: ProcEntry[], pid: number): string | null {
  return list.some((e) => e.owner === `check:${pid}`) ? null : NOT_VISIBLE;
}

function runPs(args: string[], deadline: number, bin: string): string | { error: string } {
  const left = deadline - Date.now();
  if (left <= 0) return { error: "ps timed out after 10 s" };
  try {
    return execFileSync(bin, args, {
      encoding: "utf8",
      timeout: left,
      maxBuffer: PS_MAX_BUFFER,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    return { error: psFailure(err) };
  }
}

function readMac(deadline: number): ProcEntry[] | { error: string } {
  const withEnv = runPs(["-A", "-ww", "-E", "-o", "pid=,ppid=,pgid=,state=,etime=,command="], deadline, "/bin/ps");
  if (typeof withEnv !== "string") return withEnv;
  const plain = runPs(["-A", "-ww", "-o", "pid=,command="], deadline, "/bin/ps");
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

function readLinux(deadline: number): ProcEntry[] | { error: string } {
  let names: string[];
  try {
    names = readdirSync("/proc");
  } catch {
    return { error: "/proc cannot be read" };
  }
  const ages = new Map<number, number | null>();
  const ps = runPs(["-A", "-o", "pid=,etime="], deadline, "ps");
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

export const realProcesses: ProcessIo = {
  read: readReal,
  kill(pid) {
    process.kill(pid, "SIGKILL");
  },
  markCheck() {
    const bad = unsupported();
    if (bad) return bad;
    const child = spawn("/bin/sleep", ["30"], {
      env: { ...process.env, AGENT_STACK_OWNER: `check:${process.pid}` },
      stdio: "ignore",
    });
    child.on("error", () => {});
    try {
      if (child.pid === undefined) return "sleep could not start: /bin/sleep did not start";
      const list = readReal();
      if ("error" in list) return list.error;
      return markReason(list, process.pid);
    } finally {
      child.kill("SIGKILL");
    }
  },
};

/** One entry of the run mark: `<run id>:<driver pid>`. */
const MARK_TOKEN = /^r-[0-9]{8}-[0-9]{6}:[1-9][0-9]*$/;

/** The most tokens one run mark holds, the own token included (AC-23). */
const MAX_TOKENS = 8;

/**
 * The value of `AGENT_STACK_OWNER` the driver gives a child (AC-1, AC-23): the parts of the driver's own
 * inherited value that are mark tokens, in their order, then the own token `<runId>:<pid>`; joined by `,`.
 * Other parts are dropped; of the inherited tokens only the last 7 stay, so the value holds at most 8.
 */
export function ownerValue(inherited: string | undefined, runId: string, pid: number): string {
  const kept = (inherited ?? "").split(",").filter((part) => MARK_TOKEN.test(part));
  return [...kept.slice(-(MAX_TOKENS - 1)), `${runId}:${pid}`].join(",");
}
