/** Runs the check commands of a task (test, lint, typecheck) as child processes and reads their result. */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { RunError } from "../../core/rules/errors.js";
import { trackGroup } from "../../../adapters/process/process-group.js";
import { onlyTestTimeouts } from "../../core/rules/test-timeouts.js";
import type { CheckResult } from "../../core/types/types.js";

const TAIL_LINES = 50;

/** Defect 60: limits of the failing lines kept from the whole output. Constants, no config key. */
const FAILING_MAX_LINES = 40;
const FAILING_MAX_CHARS = 300;
/** Line starts (after spaces) that test runners print for a failure: vitest/jest, vitest marks, TAP, go test. */
const FAILURE_MARKERS: readonly string[] = ["FAIL", "×", "✗", "not ok", "--- FAIL"];
/** ANSI escape sequences (colour codes); built from a string so the escape character stays visible. */
const ANSI = new RegExp("\\u001b\\[[0-9;?]*[ -/]*[@-~]", "g");

/**
 * The lines of `text` that name failing tests (defect 60): ANSI colour codes removed, in order, exact repeats
 * dropped, at most FAILING_MAX_LINES lines of at most FAILING_MAX_CHARS characters, then how many were dropped.
 * Empty when no line matches.
 */
export function failingLines(text: string): string {
  const seen = new Set<string>();
  for (const raw of text.split("\n")) {
    const line = raw.replace(ANSI, "").replace(/\r$/, "");
    const start = line.trimStart();
    if (FAILURE_MARKERS.some((m) => start.startsWith(m))) seen.add(line.slice(0, FAILING_MAX_CHARS));
  }
  const all = [...seen];
  const kept = all.slice(0, FAILING_MAX_LINES);
  const dropped = all.length - kept.length;
  if (dropped > 0) kept.push(`(${dropped} more failing lines not shown)`);
  return kept.join("\n");
}

/**
 * True when `failing` (the output of failingLines) lost something: the "more failing lines not shown" line is
 * there, or a line reached the length limit. A file named in a lost part would be missed.
 */
export function failingCut(failing: string): boolean {
  return failing.split("\n").some((l) => /^\(\d+ more failing lines not shown\)$/.test(l) || l.length >= FAILING_MAX_CHARS);
}

/** A check result plus the last lines of its output. */
export interface CheckRun extends CheckResult {
  tail: string;
  /** Defect 60: the lines that name failing tests, from the whole output; set only for a red check. */
  failing?: string;
  /** Defect 134: set for a red check whose every failed test hit its test time limit. */
  timeoutsOnly?: boolean;
  /** Set when the signal stopped the check: the step is interrupted, not red. */
  aborted?: boolean;
  /** Set when the check ran past its limit: the environment's fault, not a red check (AC-60). */
  timedOut?: boolean;
  /** Q1: set with `timedOut` when the silence limit stopped the check: it printed no new line for that long. */
  silent?: boolean;
}

function lastLines(text: string): string {
  const lines = text.replace(/\n+$/, "").split("\n");
  return lines.slice(-TAIL_LINES).join("\n");
}

/**
 * Run `cmd` through `bash -c`; decide by exit code only. Empty command is skipped. A timeout or an abort of
 * `signal` kills the whole process group; an aborted check reports `aborted` (AC-51). When the check ends in
 * any way, what is left of its group is killed before the result resolves (defect 49; a process that left the
 * group, such as a daemon or a tool that calls setsid, is not reached). `env` is added to the
 * check's environment (driverCheck passes `AGENT_STACK_RUN` to the harness scripts, AC-89). `onSpawn` is called
 * once, right after the spawn, with the pid of bash (watch1: driverCheck starts the watch); never when no child is
 * spawned (an empty command, an aborted signal). Q1: with `silentMs` above 0, a check that prints no new line (stdout
 * or stderr, ended by LF or CR) for that long is stopped too, and reports `timedOut` and `silent`.
 */
export function runCheck(
  cmd: string,
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal,
  env: Record<string, string> = {},
  onSpawn?: (pid: number) => void,
  silentMs = 0,
): Promise<CheckRun> {
  if (cmd.trim() === "") return Promise.resolve({ cmd, exit: 0, skipped: true, tail: "" });
  if (signal?.aborted) return Promise.resolve({ cmd, exit: 130, skipped: false, tail: "interrupted", aborted: true });
  return new Promise((resolve) => {
    const child = spawn("bash", ["-c", cmd], { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
    if (child.pid !== undefined) onSpawn?.(child.pid);
    let out = "";
    let stopped: "timeout" | "silent" | "aborted" | null = null;
    let quiet: NodeJS.Timeout | undefined;
    const take = (chunk: Buffer): void => {
      const text = chunk.toString("utf8");
      out += text;
      if (/[\r\n]/.test(text)) quiet?.refresh();
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const group = trackGroup(child.pid);
    const stop = (why: "timeout" | "silent" | "aborted"): void => {
      if (stopped) return;
      stopped = why;
      group.kill(() => child.kill("SIGKILL"));
    };
    // Defect 49: once bash has ended, kill what is left of its group, once (also so a leftover holding the pipes
    // does not delay 'close'). A process that left the group (setsid, a daemon) is not reached.
    child.on("exit", group.end);
    const onAbort = (): void => stop("aborted");
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => stop("timeout"), timeoutMs);
    if (silentMs > 0) quiet = setTimeout(() => stop("silent"), silentMs);
    const finish = (exit: number, extra: string): void => {
      group.end();
      clearTimeout(timer);
      clearTimeout(quiet);
      signal?.removeEventListener("abort", onAbort);
      const text = extra ? (out ? `${out}\n${extra}` : extra) : out;
      const flag =
        stopped === "aborted"
          ? { aborted: true }
          : stopped === "timeout"
            ? { timedOut: true }
            : stopped === "silent"
              ? { timedOut: true, silent: true }
              : {};
      // Defect 60: only a red check keeps failing lines; a timed-out or aborted check is unchanged.
      const red = stopped === null && exit !== 0;
      const failing = red ? failingLines(text) : "";
      const timeouts = red && onlyTestTimeouts(text) ? { timeoutsOnly: true } : {};
      resolve({ cmd, exit, skipped: false, tail: lastLines(text), ...flag, ...(failing ? { failing } : {}), ...timeouts });
    };
    child.on("error", (e) => finish(1, e.message));
    child.on("close", (code) => {
      if (stopped === "timeout") finish(code !== null && code !== 0 ? code : 124, `timed out after ${timeoutMs} ms`);
      else if (stopped === "silent") finish(code !== null && code !== 0 ? code : 124, `no new output line for ${silentMs} ms`);
      else if (stopped === "aborted") finish(code !== null && code !== 0 ? code : 130, "interrupted");
      else finish(code ?? 1, "");
    });
  });
}

/** Last 50 lines of `.claude/tmp/<stage>/verify.log`; empty when there is no log. */
export function verifyTail(projectDir: string, stage: string): string {
  const log = join(projectDir, ".claude", "tmp", stage, "verify.log");
  if (!existsSync(log)) return "";
  return lastLines(readFileSync(log, "utf8"));
}

/** Failing lines of the whole `.claude/tmp/<stage>/verify.log` (defect 60); empty when there is no log. */
export function verifyFailing(projectDir: string, stage: string): string {
  const log = join(projectDir, ".claude", "tmp", stage, "verify.log");
  if (!existsSync(log)) return "";
  return failingLines(readFileSync(log, "utf8"));
}

/** Defect 60: the failing lines, then the tail, as the base-check message and the task-check feedback show them. */
export function failingText(failing: string, tail: string): string {
  return `Failing tests (from the whole output):\n${failing}\nLast lines of its output:\n${tail}`;
}

/** Bash `case` glob semantics: `*` matches `/` too. */
export function globMatch(pattern: string, path: string): boolean {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern.charAt(i);
    if (c === "*") re += ".*";
    else if (c === "?") re += ".";
    else if (c === "[") {
      const end = pattern.indexOf("]", i + 2);
      if (end === -1) {
        re += "\\[";
      } else {
        let body = pattern.slice(i + 1, end);
        let neg = false;
        if (body.startsWith("!") || body.startsWith("^")) {
          neg = true;
          body = body.slice(1);
        }
        re += `[${neg ? "^" : ""}${body.replace(/[\\\]]/g, "\\$&")}]`;
        i = end;
      }
    } else if (c === "\\" && i + 1 < pattern.length) {
      i++;
      re += pattern.charAt(i).replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
    } else re += c.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
  }
  try {
    return new RegExp(`^${re}$`, "s").test(path);
  } catch {
    return false;
  }
}

/** `./name` for a relative path, so a name such as `--fix.ts` is not read as an option. */
export function dashSafe(f: string): string {
  return isAbsolute(f) ? f : `./${f}`;
}

export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Commands to run for lint: per existing matching file with `{file}`, else once. */
export function lintRuns(
  lintCmd: string,
  files: string[],
  lintMatch: string[],
  projectDir: string,
): string[] {
  if (lintCmd.trim() === "") return [];
  if (lintCmd.includes("'{file}'") || lintCmd.includes('"{file}"'))
    throw new RunError("lint command: write {file} without quotes, the driver quotes it", 1);
  if (!lintCmd.includes("{file}")) return [lintCmd];
  return files
    .filter((f) => existsSync(join(projectDir, f)) && lintMatch.some((g) => globMatch(g, f)))
    .map((f) => lintCmd.split("{file}").join(shellQuote(dashSafe(f))));
}
