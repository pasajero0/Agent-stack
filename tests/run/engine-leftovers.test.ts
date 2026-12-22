/**
 * watch1 real-process tests (AC-6, AC-7, AC-8, AC-12): `realProcesses` and real children, the case of 28/11. A check
 * runs a `node` launcher that spawns a detached `node` in its own session, titled `node (vitest 9)`: the group kill
 * misses it, and the own process set must find it by its parent. These tests need an open process list; they run only
 * with `pnpm test:procs` (vitest project `procs`), and fail, not skip, where the list is closed.
 * Spec: docs/specs/watch1/SPEC.md, "Acceptance criteria" and "Constraints" (Tests).
 */
import type { ChildProcess } from "node:child_process";
import { spawn } from "../child-env.js";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startRun } from "../../src/run/flows/runner/index.js";
import { cleanupLine, realProcesses, type CleanupRecord } from "../../src/run/adapters/process/leftovers.js";
import { lockedRunState } from "../../src/run/core/run-file/store.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

const DRIVER = fileURLToPath(new URL("./driver-leftovers.mjs", import.meta.url));
const LOADER = fileURLToPath(new URL("../helpers/ts-loader.mjs", import.meta.url));

/** The title of the leftover, as vitest gives its workers. */
const TITLE = "node (vitest 9)";
/** The script of a titled node that waits until it is killed. */
const WORKER = `process.title = ${JSON.stringify(TITLE)}; setInterval(() => {}, 60000);`;
/**
 * The launcher: writes its own pid to the second file, spawns the detached titled node in its own session (stdio
 * ignore) and writes the node's pid to the first file. `exit`: stays 5 s after the spawn, then exits 0. `stay`: stays
 * until it is killed.
 */
const LAUNCHER = `import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
const [childFile, otherFile, mode] = process.argv.slice(2);
appendFileSync(otherFile, process.pid + "\\n");
const child = spawn(process.execPath, ["-e", ${JSON.stringify(WORKER)}], { detached: true, stdio: "ignore" });
child.unref();
appendFileSync(childFile, child.pid + "\\n");
if (mode === "stay") setInterval(() => {}, 60000);
else setTimeout(() => process.exit(0), 5000);
`;

/** Each wait is a poll up to 30 s that ends as soon as the condition holds. */
const POLL_MS = 30_000;
const TEST_MS = 120_000;
const FIXED = { "README.md": "# demo\nfixed\n" };

let tmp: string;
/** The pids of the launchers' titled nodes. */
let childFile: string;
/** Every other pid a test starts: launchers, the test's own node, drivers. */
let otherFile: string;
let launcherFile: string;

beforeAll(makeFakeExecutable);
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "watch1-procs-"));
  childFile = join(tmp, "child.pid");
  otherFile = join(tmp, "other.pid");
  launcherFile = join(tmp, "launcher.mjs");
  writeFileSync(launcherFile, LAUNCHER);
});

const pidsIn = (file: string): number[] =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .map((l) => Number(l.trim()))
        .filter((n) => Number.isInteger(n) && n > 1)
    : [];

afterEach(() => {
  for (const pid of [...pidsIn(childFile), ...pidsIn(otherFile)]) {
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

async function until(cond: () => boolean, what: string, ms = POLL_MS): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for: ${what}`);
    await delay(50);
  }
}

/** The check command: the launcher in `mode`. */
const launcher = (mode: "exit" | "stay"): string => `${process.execPath} ${launcherFile} ${childFile} ${otherFile} ${mode}`;

/** The default allow list; a task run also runs health and trace at gate:measure. */
const DEFAULT_LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health"];

/** A fixture whose test command is the launcher, allowed by that exact command in run.allowedCommands. */
const launcherRepo = (mode: "exit" | "stay"): Repo =>
  repo({ test: launcher(mode), run: { allowedCommands: [...DEFAULT_LIST, launcher(mode)] } });

/** The environment of a process with no run mark. */
function unmarked(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env["AGENT_STACK_OWNER"];
  return env;
}

/** A detached titled node in its own session, started by the test: a child of the driver, with no run mark. */
function startSibling(): number {
  const sibling = spawn(process.execPath, ["-e", WORKER], { detached: true, stdio: "ignore", env: unmarked() });
  sibling.unref();
  const pid = sibling.pid;
  if (pid === undefined) throw new Error("the test's own node did not start");
  appendFileSync(otherFile, `${pid}\n`);
  return pid;
}

const checkRecords = (r: Repo): CleanupRecord[] => (r.run().cleanups ?? []).filter((c) => c.when === "check");

/** A task run in this process with `realProcesses`; its test command is the launcher that exits after 5 s. */
async function launcherRun(): Promise<Repo> {
  const r = launcherRepo("exit");
  r.script([impl({ writes: FIXED })]);
  const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: realProcesses, mode: "task", description: DESC });
  expect(code, text(r)).toBe(0);
  return r;
}

describe("watch1 AC-6: a check leaves a detached node (vitest 9) behind", () => {
  it(
    "watch1 AC-6: after the run each titled node is dead; each check that ran the launcher has one record when check, count 1",
    async () => {
      requireOpenList();
      const r = await launcherRun();
      const children = pidsIn(childFile);
      expect(children.length).toBeGreaterThan(0);
      for (const pid of children) await until(() => !alive(pid), `pid ${pid} (${TITLE}) is dead`);
      const records = checkRecords(r);
      expect(records.map((c) => c.step)).toEqual(["base-check", "checks:task-1"]);
      expect(records).toHaveLength(children.length);
      for (const rec of records) {
        expect(rec).toMatchObject({ when: "check", count: 1, failed: 0, killed: [{ name: TITLE }] });
        const line = cleanupLine(rec);
        expect(line.startsWith(`Cleanup after ${rec.step} (check): killed 1 leftover process of this run: ${TITLE} (`)).toBe(true);
        expect(r.out).toContain(line);
      }
    },
    TEST_MS
  );
});

describe("watch1 AC-12: a process this run did not start stays alive", () => {
  it(
    "watch1 AC-12: a detached titled node the test started (a child of the driver, no run mark) is alive after the run",
    async () => {
      requireOpenList();
      const sibling = startSibling();
      const r = await launcherRun();
      // The cleanup ran: it killed the launchers' nodes.
      expect(checkRecords(r).length).toBeGreaterThan(0);
      for (const pid of pidsIn(childFile)) await until(() => !alive(pid), `pid ${pid} (${TITLE}) is dead`);
      expect(alive(sibling)).toBe(true);
      process.kill(sibling, "SIGKILL");
      await until(() => !alive(sibling), `the test's own node ${sibling} is dead`);
    },
    TEST_MS
  );
});

interface Driver {
  proc: ChildProcess;
  /** stdout and stderr so far, for the failure message. */
  output: () => string;
  /** The exit code; rejects when the driver has not ended within `ms`. */
  exited: (ms: number) => Promise<number | null>;
}

/** Starts tests/run/driver-leftovers.mjs on the repo, as tests/adapters/process-group.test.ts starts driver-hup.mjs. */
function startDriver(dir: string, mode: "signal" | "throw"): Driver {
  const proc = spawn(process.execPath, ["--experimental-transform-types", "--no-warnings", "--import", LOADER, DRIVER, dir, mode, childFile], {
    stdio: ["ignore", "pipe", "pipe"],
    env: unmarked(),
  });
  if (proc.pid !== undefined) appendFileSync(otherFile, `${proc.pid}\n`);
  let out = "";
  const add = (c: Buffer): void => {
    out += c.toString("utf8");
  };
  proc.stdout?.on("data", add);
  proc.stderr?.on("data", add);
  const done = new Promise<number | null>((resolve) => proc.on("exit", (code) => resolve(code)));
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

/** Waits for the launcher's node of the check; the driver loads the TypeScript sources first. */
async function checkChild(d: Driver): Promise<number> {
  try {
    await until(() => pidsIn(childFile).length > 0, "the check's launcher to start its node");
  } catch (e) {
    throw new Error(`${(e as Error).message}\n${d.output()}`);
  }
  const pid = pidsIn(childFile)[0];
  if (pid === undefined) throw new Error("no pid");
  return pid;
}

describe("watch1 AC-7: SIGTERM while a check runs", () => {
  it(
    "watch1 AC-7: the driver exits 1 within 30 s, the node is dead, the run is interrupted at base-check with a record when check",
    async () => {
      requireOpenList();
      const r = launcherRepo("stay");
      const d = startDriver(r.dir, "signal");
      const child = await checkChild(d);
      await delay(5_000);
      d.proc.kill("SIGTERM");
      expect(await d.exited(POLL_MS), d.output()).toBe(1);
      await until(() => !alive(child), `pid ${child} (${TITLE}) is dead`);
      const run = r.run();
      expect(run.status).toBe("running");
      expect(run.next).toBe("base-check");
      expect(lockedRunState(r.dir)).toBe("interrupted");
      expect(run.cleanups ?? []).toEqual(expect.arrayContaining([expect.objectContaining({ when: "check", step: "base-check" })]));
    },
    TEST_MS
  );
});

describe("watch1 AC-8: an uncaught error while a check runs", () => {
  it(
    "watch1 AC-8: within 30 s the node is dead and the run file holds one record when end at base-check",
    async () => {
      requireOpenList();
      const r = launcherRepo("stay");
      const d = startDriver(r.dir, "throw");
      const child = await checkChild(d);
      // The driver throws 6 s after the node started; then 30 s.
      await d.exited(6_000 + POLL_MS);
      expect(d.output()).toContain("an uncaught error while the check runs");
      await until(() => !alive(child), `pid ${child} (${TITLE}) is dead`);
      const ends = (r.run().cleanups ?? []).filter((c) => c.when === "end");
      expect(ends, d.output()).toHaveLength(1);
      expect(ends[0]).toMatchObject({ step: "base-check", count: 1, killed: [{ name: TITLE }] });
    },
    TEST_MS
  );
});
