// The files of the release check: paths, the log, the terminal, the result file and the lock. Built-ins only.
import { spawnSync } from "node:child_process";
import { appendFileSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stamp } from "../eval/common.mjs";

/** The repository root: the folder above `scripts/`. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DIR = join(ROOT, ".claude", "tmp", "release-check");
export const RESULT = join(DIR, "result.json");
const LOG = join(DIR, "log.txt");
export const LOCK = join(DIR, "lock");
export const SHOWN = { result: ".claude/tmp/release-check/result.json", log: ".claude/tmp/release-check/log.txt" };

const reasonOf = (e) => e?.code ?? (e instanceof Error ? e.message : String(e));

/** AC-21: a closed terminal (EIO, EPIPE) does not stop the release check; the log and the result file go on. */
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (e) => {
    if (e?.code !== "EIO" && e?.code !== "EPIPE") throw e;
  });
}

export function toTerminal(line) {
  try {
    process.stdout.write(`${line}\n`);
  } catch {
    // AC-21: the terminal is gone.
  }
}

/**
 * What happens when a file of the release check cannot be written (AC-19). Before the first paid command the call is
 * refused; `onWriteFail` puts another handler in place once paid commands may run.
 */
let writeFailHandler = (line) => {
  toTerminal(`refused: ${line}`);
  process.exit(1);
};
let failing = false;

export function onWriteFail(handler) {
  writeFailHandler = handler;
}

function writeFailed(path, e) {
  if (failing) return;
  failing = true;
  try {
    writeFailHandler(`cannot write ${path}: ${reasonOf(e)}`);
  } finally {
    failing = false;
  }
}

/** Appends one line to the log; the folder is made when needed. */
export function appendLog(line) {
  try {
    mkdirSync(DIR, { recursive: true });
    appendFileSync(LOG, `${line}\n`);
  } catch (e) {
    writeFailed(LOG, e);
  }
}

/** Empties the log: a new start (AC-8, AC-9). */
export function emptyLog() {
  try {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(LOG, "");
  } catch (e) {
    writeFailed(LOG, e);
  }
}

/** One line of the release check: to the log first, then to the terminal. */
export function say(line) {
  appendLog(line);
  toTerminal(line);
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The result file: `{ result }`, `{ missing: true }`, or `{ why }` when it cannot be read. */
export function readResult() {
  let text;
  try {
    text = readFileSync(RESULT, "utf8");
  } catch (e) {
    return e?.code === "ENOENT" ? { missing: true } : { why: reasonOf(e) };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { why: "not JSON" };
  }
  if (!isObject(data) || data.version !== 1) return { why: "version is not 1" };
  if (typeof data.commit !== "string" || !isObject(data.story) || !isObject(data.evals)) return { why: "no commit or no parts" };
  return { result: data };
}

/** The result of this call, as the Contract of the spec says (`saveResult` writes it), and when the running part began. */
export const run = { result: null, partStarted: null };

/**
 * The stop of this call (AC-19, AC-20): `why` is set by the handler of a signal, an error or a failed write before it
 * stops the paid child; `byError` when an error or a failed write set it. Once set, the part code goes no further.
 */
export const halt = { why: null, byError: false };

/** A part that did not run: its numbers and paths are null, its lists empty. */
export const notStarted = {
  story: () => ({
    end: "not started", reason: null, costUsd: null, unknownCostSteps: null, seconds: null,
    project: null, stage: null, runs: { spec: null, plan: null }, checks: [],
  }),
  evals: () => ({
    end: "not started", reason: null, costUsd: null, costUnknownCalls: null, seconds: null,
    results: null, tries: null, passed: null, notPassed: [],
  }),
};

/** A new result: both parts `not started`. */
export function newResult({ agentStack, commit, claude, limitUsd, estimateUsd }) {
  const now = stamp(new Date());
  return {
    version: 1, agentStack, commit, clean: true, claude, startedAt: now, updatedAt: now, limitUsd, estimateUsd,
    child: null, story: notStarted.story(), evals: notStarted.evals(),
  };
}

/** AC-6: writes `run.result` by a temp file in the same folder and a rename. */
export function saveResult() {
  run.result.updatedAt = stamp(new Date());
  const temp = join(DIR, `result.json.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
  try {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(temp, `${JSON.stringify(run.result, null, 2)}\n`);
    renameSync(temp, RESULT);
  } catch (e) {
    rmSync(temp, { force: true });
    writeFailed(RESULT, e);
  }
}

/** Removes the result file: a new start. */
export function removeResult() {
  rmSync(RESULT, { force: true });
}

/** git in `cwd` with no GIT_* variable, so it acts on that folder only: `{ code, stdout, stderr }`. */
export function git(args, cwd = ROOT) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) if (!key.startsWith("GIT_")) env[key] = value;
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? String(r.error ?? "") };
}

const readText = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/** Makes `file` with the exclusive flag: false when it exists. */
function create(file, text) {
  try {
    writeFileSync(file, text, { flag: "wx" });
    return true;
  } catch (e) {
    if (e?.code === "EEXIST") return false;
    throw e;
  }
}

/** A pid that runs: `kill(pid, 0)` works, or the pid belongs to another user (EPERM). */
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === "EPERM";
  }
}

const holder = (text) => (text ?? "").trim() || "unknown";

/**
 * Takes over the lock that was judged dead (`seen` is its text), the way of `takeOver` in src/runner/story-lock.ts:
 * rename it to a unique name, compare the renamed text with `seen`, and only then make a new lock. Null when the lock
 * is ours now, else the pid text of the lock that holds.
 */
export function takeOver(lock, seen, text = String(process.pid)) {
  const moved = `${lock}.stale.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}`;
  try {
    renameSync(lock, moved);
  } catch (e) {
    if (e?.code === "ENOENT") return holder(readText(lock));
    throw e;
  }
  try {
    const now = readText(moved);
    if (now !== seen) {
      try {
        linkSync(moved, lock);
      } catch (e) {
        if (e?.code !== "EEXIST") throw e;
      }
      return holder(now);
    }
    return create(lock, text) ? null : holder(readText(lock));
  } finally {
    rmSync(moved, { force: true });
  }
}

let lockTaken = false;

/**
 * AC-22: makes the lock with the exclusive flag and the pid. A lock of a dead pid is taken over. Null when the lock
 * is ours, else the pid text of the live call that holds it. Throws when the lock cannot be written.
 */
export function takeLock() {
  const text = String(process.pid);
  mkdirSync(DIR, { recursive: true });
  let held = null;
  if (!create(LOCK, text)) {
    const seen = readText(LOCK);
    if (seen === null) held = create(LOCK, text) ? null : holder(readText(LOCK));
    // An empty text may be a lock whose pid is not written yet: it counts as live (the refusal says how to remove it).
    else if (seen.trim() === "" || pidAlive(Number(seen.trim()))) held = holder(seen);
    else held = takeOver(LOCK, seen, text);
  }
  if (held === null && !lockTaken) {
    lockTaken = true;
    // Every end of this call removes the lock it took.
    process.on("exit", () => {
      if (readText(LOCK)?.trim() === text) rmSync(LOCK, { force: true });
    });
  }
  return held;
}
