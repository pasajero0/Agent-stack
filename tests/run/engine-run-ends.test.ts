/**
 * List 2 item 4: no process of a run is left after the run ends in each hard way. A real driver run's check starts a
 * launcher (the check's process) that starts a detached worker in its own session; the worker starts a grandchild.
 * All three would live a long time. The run ends by `--cancel` (after Ctrl-C, as the live-run refusal asks), by
 * `kill -9` of the driver, or by the check timeout. Then the real process list must show none of the three.
 * After `kill -9` the driver cannot clean up; the next `--resume` must find and kill its leftover processes (stop1 AC-5).
 * These tests need an open process list; they run only with `pnpm test:procs` (vitest project `procs`).
 */
import type { ChildProcess } from "node:child_process";
import { spawn } from "../child-env.js";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelRun, startRun } from "../../src/run/flows/runner/index.js";
import { realProcesses } from "../../src/run/adapters/process/leftovers.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { DESC, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

const DRIVER = fileURLToPath(new URL("./driver-ends.mjs", import.meta.url));
const LOADER = fileURLToPath(new URL("../helpers/ts-loader.mjs", import.meta.url));

/** The grandchild: a titled node that waits until it is killed. */
const GRANDCHILD = `process.title = "node (run-ends grandchild)"; setInterval(() => {}, 60000);`;
/** The worker: writes its pid, starts the grandchild (same session), writes the grandchild's pid, waits. */
const WORKER = `process.title = "node (run-ends worker)";
const cp = require("node:child_process");
const fs = require("node:fs");
const file = process.argv[1];
fs.appendFileSync(file, process.pid + "\\n");
const g = cp.spawn(process.execPath, ["-e", ${JSON.stringify(GRANDCHILD)}], { stdio: "ignore" });
fs.appendFileSync(file, g.pid + "\\n");
setInterval(() => {}, 60000);`;
/** The launcher (the check's process): writes its pid, starts the detached worker in its own session, waits. */
const LAUNCHER = `import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
const [checkFile, childFile] = process.argv.slice(2);
appendFileSync(checkFile, process.pid + "\\n");
const worker = spawn(process.execPath, ["-e", ${JSON.stringify(WORKER)}, childFile], { detached: true, stdio: "ignore" });
worker.unref();
setInterval(() => {}, 60000);
`;

/** How long a process of the run may live after the run ended: a few seconds. */
const DEAD_MS = 10_000;
/** The wait for the check's processes to start; the driver loads the TypeScript sources first. */
const START_MS = 30_000;
const TEST_MS = 120_000;

let tmp: string;
/** The pid of the launcher: the check's own process. */
let checkFile: string;
/** The pids of the worker and the grandchild. */
let childFile: string;
/** The drivers the test starts. */
let driverFile: string;
let launcherFile: string;

beforeAll(makeFakeExecutable);
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "run-ends-procs-"));
  checkFile = join(tmp, "check.pid");
  childFile = join(tmp, "child.pid");
  driverFile = join(tmp, "driver.pid");
  launcherFile = join(tmp, "launcher.mjs");
  writeFileSync(launcherFile, LAUNCHER);
});

const pidsIn = (file: string): number[] =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split(/\r?\n/)
        .map((l) => Number(l.trim()))
        .filter((n) => Number.isInteger(n) && n > 1)
    : [];

afterEach(() => {
  for (const pid of [...pidsIn(checkFile), ...pidsIn(childFile), ...pidsIn(driverFile)]) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
  rmSync(tmp, { recursive: true, force: true });
  cleanupProjects();
});

/** Fails the test where the driver cannot see its own child in the process list (a closed sandbox). */
function requireOpenList(): void {
  const reason = realProcesses.markCheck();
  if (reason !== null) throw new Error(`the process list is closed here (${reason}): run this test outside the sandbox`);
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

async function until(cond: () => boolean, what: string, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for: ${what}`);
    await delay(50);
  }
}

/** The check's processes: the launcher, then the worker and the grandchild. */
const runPids = (): number[] => [...pidsIn(checkFile), ...pidsIn(childFile)];

/** Waits until the launcher, the worker and the grandchild all run; gives their pids. */
async function checkProcesses(output: () => string): Promise<number[]> {
  try {
    await until(() => pidsIn(checkFile).length >= 1 && pidsIn(childFile).length >= 2, "the check's launcher, worker and grandchild", START_MS);
  } catch (e) {
    throw new Error(`${(e as Error).message}\n${output()}`);
  }
  const pids = runPids();
  for (const pid of pids) expect(alive(pid), `pid ${pid} runs`).toBe(true);
  return pids;
}

/** Asserts with the real process list that none of `pids` is alive within `ms`. */
async function allDead(pids: number[], output: () => string, ms = DEAD_MS): Promise<void> {
  try {
    await until(() => pids.every((p) => !alive(p)), `pids ${pids.join(", ")} of the run are dead`, ms);
  } catch (e) {
    throw new Error(`${(e as Error).message}; alive: ${pids.filter(alive).join(", ")}\n${output()}`);
  }
}

/** The check command: the launcher. */
const launcher = (): string => `${process.execPath} ${launcherFile} ${checkFile} ${childFile}`;

/** The default allow list; a task run also runs health and trace at gate:measure. */
const DEFAULT_LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health"];

/** A fixture whose test command is the launcher, allowed by that exact command in run.allowedCommands. */
const launcherRepo = (run: Record<string, unknown> = {}): Repo =>
  repo({ test: launcher(), run: { allowedCommands: [...DEFAULT_LIST, launcher()], ...run } });

/** The environment of a process with no run mark. */
function unmarked(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env["AGENT_STACK_OWNER"];
  return env;
}

interface Driver {
  proc: ChildProcess;
  /** stdout and stderr so far, for the failure message. */
  output: () => string;
  /** The exit code, or the signal name; rejects when the driver has not ended within `ms`. */
  exited: (ms: number) => Promise<number | string | null>;
}

/** Starts tests/run/driver-ends.mjs on the repo. */
function startDriver(dir: string, mode: "start" | "resume"): Driver {
  const proc = spawn(process.execPath, ["--experimental-transform-types", "--no-warnings", "--import", LOADER, DRIVER, dir, mode], {
    stdio: ["ignore", "pipe", "pipe"],
    env: unmarked(),
  });
  if (proc.pid !== undefined) appendFileSync(driverFile, `${proc.pid}\n`);
  let out = "";
  const add = (c: Buffer): void => {
    out += c.toString("utf8");
  };
  proc.stdout?.on("data", add);
  proc.stderr?.on("data", add);
  const done = new Promise<number | string | null>((resolve) => proc.on("exit", (code, signal) => resolve(code ?? signal)));
  return {
    proc,
    output: () => out,
    exited: (ms) =>
      Promise.race([
        done,
        delay(ms).then(() => {
          throw new Error(`the driver did not end within ${ms / 1000} s:\n${out}`);
        }),
      ]),
  };
}

describe("list2-4: the run ends by --cancel", () => {
  it(
    "list2-4 cancel: after Ctrl-C and run --cancel, the check's process, its detached worker and the grandchild are dead",
    async () => {
      requireOpenList();
      const r = launcherRepo();
      const d = startDriver(r.dir, "start");
      const pids = await checkProcesses(d.output);
      // A live run refuses --cancel; the refusal says: stop it first (Ctrl-C).
      d.proc.kill("SIGINT");
      expect(await d.exited(START_MS), d.output()).toBe(1);
      const out: string[] = [];
      const code = await cancelRun({ projectDir: r.dir, out: (l) => out.push(l), processes: realProcesses });
      expect(code, out.join("\n")).toBe(0);
      expect(r.run().status).toBe("cancelled");
      await allDead(pids, () => `${d.output()}\n${out.join("\n")}`);
    },
    TEST_MS
  );
});

describe("list2-4: the driver is killed with kill -9", () => {
  it(
    "list2-4 kill -9: the check's processes live on; the next run --resume kills them before its first step and records when resume",
    async () => {
      requireOpenList();
      const r = launcherRepo();
      const d = startDriver(r.dir, "start");
      const pids = await checkProcesses(d.output);
      d.proc.kill("SIGKILL");
      expect(await d.exited(START_MS), d.output()).toBe("SIGKILL");
      // The driver could not clean up: its check's processes are leftover processes now.
      for (const pid of pids) expect(alive(pid), `pid ${pid} outlives the killed driver`).toBe(true);
      const next = startDriver(r.dir, "resume");
      // The resumed driver loads the TypeScript sources first, as at the start; then it kills them before base-check.
      await allDead(pids, next.output, START_MS);
      // The resumed run runs the check again; Ctrl-C ends it, and its own check's processes die with it.
      await until(() => runPids().length >= pids.length + 3, "the resumed check's processes", START_MS).catch((e: unknown) => {
        throw new Error(`${(e as Error).message}\n${next.output()}`);
      });
      const records = (r.run().cleanups ?? []).filter((c) => c.when === "resume");
      expect(records, next.output()).toHaveLength(1);
      // The launcher, the worker and the grandchild; bash too, where it did not exec the launcher.
      expect(records[0]).toMatchObject({ step: "base-check", failed: 0 });
      expect(records[0]?.count ?? 0).toBeGreaterThanOrEqual(pids.length);
      expect(next.output()).toContain("Cleanup after base-check (resume): killed ");
      next.proc.kill("SIGINT");
      expect(await next.exited(START_MS), next.output()).toBe(1);
      await allDead(runPids(), next.output);
    },
    TEST_MS
  );
});

describe("list2-4: the check runs past its time limit", () => {
  it(
    "list2-4 timeout: when base-check times out, the check's process, its detached worker and the grandchild are dead",
    async () => {
      requireOpenList();
      // 0.1 min: the check times out after 6 s.
      const r = launcherRepo({ checkTimeoutMin: 0.1 });
      const code = await startRun({ ...r.opts(), processes: realProcesses, mode: "task", description: DESC });
      expect(code, text(r)).toBe(1);
      expect(text(r)).toContain("timed out");
      const pids = runPids();
      expect(pids, text(r)).toHaveLength(3);
      await allDead(pids, () => text(r));
    },
    TEST_MS
  );
});
