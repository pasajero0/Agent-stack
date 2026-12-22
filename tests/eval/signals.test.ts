/** Try timeout (AC-14) and signals (AC-16): the eval runner stops the running child and leaves no orphan process. */
import { spawn } from "../child-env.js";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EVAL_SCRIPT, FAKE, makeFakeExecutable, tempDir } from "./helpers.js";
import { answerLine, journalOf, runnerTasks, stepLine, stubEnv, stubRoot, TESTABLE } from "./runner-helpers.js";

interface Try {
  n: number;
  outcome: string;
  check: number | null;
  pass: boolean;
  runId: string | null;
  costUsd: number;
  costUnknownCalls: number;
  durationSec: number;
  error: string | null;
}

interface Ran {
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  outDir: string;
  ms: number;
}

const ID = "r-20260101-000000";

function tasksDir(check: string): string {
  return runnerTasks(["t1"], { task: { check } });
}

/** A journal with one role call of a known cost and one of an unknown cost. */
const costs = (): string => journalOf(stepLine("implementer", { cost: 0.25 }), stepLine("code-reviewer", { cost: null }), answerLine("done"));
/** A try of the stub that writes its run folder, then does what `env` says. */
const stubbed = (env: Record<string, string>): Record<string, string> => ({ ...stubEnv([{ id: ID, journal: costs() }], 0), ...env });

/** Starts the eval runner; `onStart` may send it a signal. */
function startEval(args: string[], env: Record<string, string>, script = stubRoot()) {
  const outDir = join(tempDir(), "out");
  mkdirSync(outDir, { recursive: true });
  const started = Date.now();
  const child = spawn(process.execPath, [script, ...args, "--out", outDir], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d: Buffer) => (stdout += String(d)));
  child.stderr.on("data", (d: Buffer) => (stderr += String(d)));
  const done = new Promise<Ran>((resolve) => {
    child.on("close", (code, signal) => resolve({ code, signal, stdout, stderr, outDir, ms: Date.now() - started }));
  });
  return { child, done };
}

function tries(outDir: string): Try[] {
  const files = readdirSync(outDir).filter((f) => f.endsWith(".json"));
  expect(files.length).toBe(1);
  const res = JSON.parse(readFileSync(join(outDir, files[0] ?? ""), "utf8")) as { tasks: { tries: Try[] }[] };
  return res.tasks.flatMap((t) => t.tries);
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const pids = (file: string): number[] =>
  existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter((l) => l !== "").map((l) => Number(l.split(" ")[0])) : [];

/** The calls of the stub that start a try. */
const starts = (log: string): number => readFileSync(log, "utf8").split("\n").filter((l) => l.includes('"start"')).length;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(test: () => boolean, ms = 40_000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error("waited too long");
    await sleep(100);
  }
}

/** Orphans may need a moment to be reaped after SIGKILL. */
async function expectDead(list: number[]): Promise<void> {
  expect(list.length).toBeGreaterThan(0);
  await waitFor(() => list.every((p) => !alive(p)), 3000).catch(() => undefined);
  for (const p of list) expect(alive(p), `pid ${p} is still alive`).toBe(false);
}

describe("eval runner try timeout", () => {
  it("evals1 AC-14: a timeout in the runner sends SIGTERM, records error timeout with no check, takes the cost from the journal and goes on", async () => {
    const probe = tempDir();
    const termed = join(probe, "termed");
    const dir = tasksDir(`echo x >> ${probe}/checked`);
    const env = stubbed({ STUB_HANG: join(probe, "hang"), STUB_TERM: termed });
    const { done } = startEval(["--runner", "--tasks-dir", dir, "--k", "2", "--yes", "--keep", "--timeout-min", "0.15"], env);
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const t = tries(r.outDir);
    expect(t.length).toBe(2);
    const kept = [...r.stdout.matchAll(/ · kept (\S+)/g)].map((m) => m[1] ?? "");
    expect(kept.length).toBe(2);
    t.forEach((x, i) => {
      expect(x).toMatchObject({ outcome: "error", error: "timeout", check: null, pass: false, runId: ID, costUsd: 0.25, costUnknownCalls: 1 });
      expect(existsSync(join(kept[i] ?? "", ".claude", "tmp", "workflow-runs", ID, "journal.jsonl"))).toBe(true);
    });
    expect(existsSync(join(probe, "checked"))).toBe(false);
    expect(r.stdout).toContain("t1 1/2: error · check - · fail · ");
    expect(r.stdout).toContain("t1 2/2: error · check - · fail · ");
    expect(pids(termed).length).toBe(2);
    await expectDead(pids(termed));
  }, 120_000);

  it("evals1 AC-14: a start that ignores SIGTERM gets SIGKILL to its process group after 10 s", async () => {
    const probe = tempDir();
    const stubPids = join(probe, "pids");
    const dir = tasksDir(`touch ${probe}/checked`);
    const env = stubbed({ STUB_DEAF: "1", STUB_PIDS: stubPids });
    const { done } = startEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes", "--timeout-min", "0.05"], env);
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(r.ms).toBeGreaterThanOrEqual(13_000);
    expect(tries(r.outDir)[0]).toMatchObject({
      outcome: "error", error: "timeout", check: null, pass: false, runId: ID, costUsd: 0.25, costUnknownCalls: 1,
    });
    expect(existsSync(join(probe, "checked"))).toBe(false);
    await expectDead(pids(stubPids));
  }, 60_000);

  it("evals1 AC-14: a timeout in the check sends SIGKILL to its process group and records check null", async () => {
    const probe = tempDir();
    const dir = tasksDir(`sleep 120 & echo $! > ${probe}/pids; wait`);
    const { done } = startEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes", "--timeout-min", "0.05"], stubbed({}));
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(r.ms).toBeLessThan(13_000);
    expect(tries(r.outDir)[0]).toMatchObject({
      outcome: "error", error: "timeout", check: null, pass: false, runId: ID, costUsd: 0.25, costUnknownCalls: 1,
    });
    expect(r.stdout).toContain("t1 1/1: error · check - · fail · ");
    await expectDead(pids(join(probe, "pids")));
  }, 60_000);

  it("evals1 AC-14: a timeout in prepare records timeout and durationSec 0, starts no driver, and goes on", async () => {
    const probe = tempDir();
    const stubPids = join(probe, "pids");
    const dir = tasksDir(`touch ${probe}/checked`);
    const env = stubbed({ STUB_GENERATE_HANG: "1", STUB_PIDS: stubPids });
    const { done } = startEval(["--runner", "--tasks-dir", dir, "--k", "2", "--yes", "--timeout-min", "0.03"], env);
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const t = tries(r.outDir);
    expect(t.length).toBe(2);
    for (const x of t) {
      expect(x).toMatchObject({ outcome: "error", error: "timeout", check: null, pass: false, runId: null, durationSec: 0, costUsd: 0 });
    }
    expect(readFileSync(env.STUB_LOG ?? "", "utf8")).toContain('"generate"');
    expect(starts(env.STUB_LOG ?? "")).toBe(0);
    expect(existsSync(join(probe, "checked"))).toBe(false);
    await expectDead(pids(stubPids));
  }, 60_000);
});

describe("eval runner signals", () => {
  const SIGNALS: [NodeJS.Signals, number][] = [
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ];

  it.each(SIGNALS)("evals1 AC-16: %s stops the start, removes the temp copy, writes no results file and exits %i", async (sig, code) => {
    const probe = tempDir();
    const hang = join(probe, "hang");
    const termed = join(probe, "termed");
    const dir = tasksDir(`touch ${probe}/checked`);
    const env = stubbed({ STUB_HANG: hang, STUB_TERM: termed });
    const { child, done } = startEval(["--runner", "--tasks-dir", dir, "--k", "2", "--yes"], env);
    await waitFor(() => existsSync(hang) && readFileSync(hang, "utf8").includes(" "));
    const [pid, cwd] = readFileSync(hang, "utf8").split(" ") as [string, string];
    expect(existsSync(cwd)).toBe(true);
    child.kill(sig);
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(code);
    expect(readdirSync(r.outDir)).toEqual([]);
    expect(existsSync(cwd)).toBe(false);
    expect(existsSync(join(probe, "checked"))).toBe(false);
    // One start: the signal stops the loop before the second try.
    expect(starts(env.STUB_LOG ?? "")).toBe(1);
    expect(pids(termed)).toEqual([Number(pid)]);
    await expectDead([Number(pid)]);
  }, 60_000);

  it("evals1 AC-16: with --keep a signal keeps the temp copy of the try that runs", async () => {
    const probe = tempDir();
    const hang = join(probe, "hang");
    const dir = tasksDir("true");
    const { child, done } = startEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes", "--keep"], stubbed({ STUB_HANG: hang }));
    await waitFor(() => existsSync(hang) && readFileSync(hang, "utf8").includes(" "));
    const [pid, cwd] = readFileSync(hang, "utf8").split(" ") as [string, string];
    child.kill("SIGINT");
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(130);
    expect(readdirSync(r.outDir)).toEqual([]);
    expect(existsSync(cwd)).toBe(true);
    await expectDead([Number(pid)]);
  }, 60_000);

  it("evals1 AC-16: a signal during the check sends SIGKILL to its process group and exits 128 + the signal number", async () => {
    const probe = tempDir();
    const pidFile = join(probe, "pids");
    const dir = tasksDir(`sleep 120 & echo $! > ${pidFile}; wait`);
    const { child, done } = startEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes"], stubbed({}));
    await waitFor(() => pids(pidFile).length > 0);
    child.kill("SIGTERM");
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(143);
    expect(readdirSync(r.outDir)).toEqual([]);
    await expectDead(pids(pidFile));
  }, 60_000);
});

describe("eval runner signals with the real program", () => {
  /** The fake claude behind a shell that first writes "<its pid> <the pid of its parent>"; `exec` keeps the pid. */
  function claudeWrapper(pidLog: string): string {
    const file = join(tempDir(), "claude");
    writeFileSync(file, `#!/bin/sh\n[ "$1" = "--version" ] || echo "$$ $PPID" >> '${pidLog}'\nexec '${process.execPath}' '${FAKE}' "$@"\n`, { mode: 0o755 });
    return file;
  }

  it("evals1 AC-16: SIGTERM stops the real start, and no claude process stays", async () => {
    makeFakeExecutable();
    const probe = tempDir();
    const pidLog = join(probe, "pids");
    const script = join(probe, "script.json");
    writeFileSync(script, JSON.stringify([{ expectRole: "implement", sleepMs: 120_000, output: {} }]));
    const dir = runnerTasks(["t1"], { files: TESTABLE });
    const env = { AGENT_STACK_CLAUDE: claudeWrapper(pidLog), FAKE_CLAUDE_SCRIPT: script };
    const { child, done } = startEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes"], env, EVAL_SCRIPT);
    let ended = false;
    void done.then(() => (ended = true));
    /** The pid of the fake claude and of the start that called it, once the whole line is written. */
    const written = (): number[] => (existsSync(pidLog) && readFileSync(pidLog, "utf8").endsWith("\n") ? readFileSync(pidLog, "utf8").trim().split(/\s+/).map(Number) : []);
    try {
      await waitFor(() => written().length > 0 || ended);
      const [claude] = written();
      expect(claude, "the fake claude never started").toBeDefined();
      expect(alive(claude as number)).toBe(true);
      child.kill("SIGTERM");
      await waitFor(() => !alive(claude as number), 10_000).catch(() => undefined);
      expect(alive(claude as number), `the fake claude ${claude} is still alive`).toBe(false);
      await waitFor(() => ended, 20_000);
      expect((await done).code).toBe(143);
    } finally {
      // End what this test started, also after a failure: the eval first, so it stops its own children.
      if (!ended) {
        child.kill("SIGTERM");
        await waitFor(() => ended, 15_000).catch(() => child.kill("SIGKILL"));
      }
      for (const pid of written()) if (pid > 1 && alive(pid)) process.kill(pid, "SIGKILL");
    }
  }, 90_000);
});
