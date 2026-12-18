/** relcheck1 Task 5: the limit, the timeout, a signal, an error and a failed write stop the paid child. */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readJournal } from "../../scripts/eval/runner.mjs";
import {
  cleanup,
  logOf,
  logPath,
  relcheckEnv,
  resultPath,
  relcheckRepo,
  resultOf,
  runRelcheck,
  startRelcheck,
  stubCalls,
  waitForFile,
} from "./release-check-helpers.js";

const made: string[] = [];
afterEach(() => {
  for (const root of made.splice(0)) cleanup(root);
});
const repo = (): string => {
  const root = relcheckRepo();
  made.push(root);
  return root;
};
const lines = (s: string): string[] => s.split("\n").filter((l) => l !== "");
const hangFile = (root: string): string => `${root}-tmp/hang`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** True when no process of the group `pid` is left. */
function groupGone(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return false;
  } catch {
    return true;
  }
}

/** True when the process `pid` runs. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Waits until `check` is true; false after `ms`. */
async function until(check: () => boolean, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (check()) return true;
  return check();
}

/** The `child` of the result file; undefined when the file is not there or cannot be read. */
function childOf(root: string): { group: number } | null | undefined {
  try {
    return (JSON.parse(readFileSync(resultPath(root), "utf8")) as { child: { group: number } | null }).child;
  } catch {
    return undefined;
  }
}

/** The temp projects of part story that are left in the TMPDIR of the calls of `root`. */
const projectsLeft = (root: string): string[] => readdirSync(`${root}-tmp`).filter((n) => n.startsWith("agent-stack-eval-"));

/** The pid of the hanging stub, from its hang file. */
const hangPid = (root: string): number => Number(readFileSync(hangFile(root), "utf8").split(" ")[0]);
const accepts = (root: string): number => stubCalls(root).filter((c) => c.args[0] === "accept").length;

describe("relcheck1: the stops of the release check", () => {
  it("relcheck1 AC-16: a reading at the limit stops the paid child that works", async () => {
    const root = repo();
    const env = relcheckEnv(root, { STUB_HANG: "start-spec", STUB_HANG_FILE: hangFile(root), STUB_COST: "6" });
    const r = await runRelcheck(root, [], env);
    expect(r.code, r.stdout + r.stderr).toBe(2);
    expect(r.stdout).toContain("story: fail · limit $5.00 reached: $12.00 spent");
    expect(lines(r.stdout).at(-1)).toBe("release check: fail");
    expect(groupGone(hangPid(root))).toBe(true);
    expect(accepts(root)).toBe(0);
    const result = resultOf(root);
    expect(result?.evals.end).toBe("not started");
    expect(result?.story.checks[0]).toMatchObject({ name: "spec run", result: "red" });
    expect(result?.child).toBeNull();
  }, 120_000);

  it("relcheck1 AC-16: a step with no cost makes the spend at least the known cost", async () => {
    const root = repo();
    const env = relcheckEnv(root, { STUB_HANG: "start-spec", STUB_HANG_FILE: hangFile(root), STUB_COST: "6", STUB_NO_COST: "1" });
    const r = await runRelcheck(root, [], env);
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("story: fail · limit $5.00 reached: at least $6.00 spent");
    expect(resultOf(root)?.story.unknownCostSteps).toBe(1);
  }, 120_000);

  it("relcheck1 AC-16: a cost at the limit after a command starts no further command", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_COST: "6" }));
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("story: fail · limit $5.00 reached: $12.00 spent");
    expect(lines(r.stdout)).toContain(`story: spec run: ok · ${resultOf(root)?.story.runs.spec}`);
    expect(accepts(root)).toBe(0);
    expect(resultOf(root)?.evals.end).toBe("not started");
  }, 120_000);

  it("relcheck1 AC-16: a half-written last line of a journal is left out of the reading", async () => {
    const root = repo();
    // Two whole lines of $3 reach the limit; the half line (cost 99) neither adds nor makes the cost unknown.
    const env = relcheckEnv(root, {
      STUB_HALF_LINE: "1",
      STUB_HANG: "start-spec",
      STUB_HANG_FILE: hangFile(root),
      STUB_COST: "3",
      AGENT_STACK_RELCHECK_TIMEOUT_SEC: "20",
    });
    const r = await runRelcheck(root, [], env);
    expect(r.code, r.stdout + r.stderr).toBe(2);
    expect(r.stdout).toContain("story: fail · limit $5.00 reached: $6.00 spent · kept ");
    expect(resultOf(root)?.story.unknownCostSteps).toBe(0);
    expect(logOf(root)).not.toMatch(/^error:/m);
  }, 120_000);

  it("relcheck1 AC-16: after the limit the result file shows no child only when the whole group of the child is gone", async () => {
    const root = repo();
    const grandchild = `${root}-tmp/grandchild`;
    const env = relcheckEnv(root, {
      STUB_HANG: "start-spec",
      STUB_HANG_FILE: hangFile(root),
      STUB_COST: "6",
      STUB_GRANDCHILD: grandchild,
      AGENT_STACK_RELCHECK_GRACE_SEC: "3",
    });
    const { done } = startRelcheck(root, [], env);
    let pid = 0;
    try {
      expect(await until(() => typeof childOf(root)?.group === "number", 60_000)).toBe(true);
      expect(await until(() => childOf(root) === null, 60_000)).toBe(true);
      pid = Number(readFileSync(grandchild, "utf8"));
      expect(pid).toBeGreaterThan(0);
      // The grace time is 3 s: a member of the group that still lives now was left out of the stop.
      expect(await until(() => !alive(pid), 500)).toBe(true);
      const r = await done;
      expect(r.code, r.stdout + r.stderr).toBe(2);
      expect(r.stdout).toContain("story: fail · limit $5.00 reached: $12.00 spent");
    } finally {
      if (pid > 0 && alive(pid)) process.kill(pid, "SIGKILL");
      await done;
    }
  }, 120_000);

  it("relcheck1 AC-16: readJournal with partial leaves out only a half-written last line", () => {
    const root = repo();
    const dir = join(root, ".claude", "tmp", "workflow-runs", "r-1");
    mkdirSync(dir, { recursive: true });
    const step = JSON.stringify({ type: "step", role: "spec-writer", cost: 1 });
    writeFileSync(join(dir, "journal.jsonl"), `${step}\n${step}\n{"type":"step","role":"spec-writer","cost":99`);
    expect(readJournal(root, "r-1")).toEqual({ error: "broken line 3 in the journal" });
    expect(readJournal(root, "r-1", true)).toEqual({ lines: [JSON.parse(step), JSON.parse(step)] });
    writeFileSync(join(dir, "journal.jsonl"), `${step}\n{ broken\n${step}\n`);
    expect(readJournal(root, "r-1", true)).toEqual({ error: "broken line 2 in the journal" });
  });

  it("relcheck1 AC-18: part story still at work at its timeout stops the child and keeps the project", async () => {
    const root = repo();
    const env = relcheckEnv(root, { STUB_HANG: "story", STUB_HANG_FILE: hangFile(root), AGENT_STACK_RELCHECK_TIMEOUT_SEC: "20" });
    const r = await runRelcheck(root, [], env);
    expect(r.code, r.stdout + r.stderr).toBe(2);
    expect(r.stdout).toContain("story: fail · timeout after 20 seconds · kept ");
    const result = resultOf(root);
    expect(result?.story.reason).toBe("timeout after 20 seconds");
    expect(existsSync(result?.story.project ?? "")).toBe(true);
    expect(groupGone(hangPid(root))).toBe(true);
    expect(result?.story.checks.find((c) => c.name === "story done")?.result).toBe("red");
    expect(result?.evals.end).toBe("not started");
  }, 120_000);

  it("relcheck1 AC-19: a folder of the release check that cannot be written is refused before any paid command", async () => {
    const root = repo();
    mkdirSync(join(root, ".claude", "tmp"), { recursive: true });
    writeFileSync(join(root, ".claude", "tmp", "release-check"), "a file, not a folder\n");
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code).toBe(1);
    expect(lines(r.stdout).some((l) => l.startsWith("refused: cannot write "))).toBe(true);
    expect(stubCalls(root)).toEqual([]);
  }, 120_000);

  it("relcheck1 AC-19: a result file that cannot be written is refused before any paid command", async () => {
    const root = repo();
    mkdirSync(join(resultPath(root), "inner"), { recursive: true });
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(1);
    const result = join(realpathSync(root), ".claude", "tmp", "release-check", "result.json");
    expect(lines(r.stdout).at(-1)?.startsWith(`refused: cannot write ${result}: `), r.stdout).toBe(true);
    expect(r.stdout).not.toContain("release check: fail");
    expect(stubCalls(root)).toEqual([]);
    expect(projectsLeft(root)).toEqual([]);
  }, 120_000);

  it("relcheck1 AC-19: a log that cannot be written is refused before any paid command", async () => {
    const root = repo();
    mkdirSync(join(logPath(root), "inner"), { recursive: true });
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(1);
    const log = join(realpathSync(root), ".claude", "tmp", "release-check", "log.txt");
    expect(lines(r.stdout).at(-1)?.startsWith(`refused: cannot write ${log}: `), r.stdout).toBe(true);
    expect(r.stdout).not.toContain("release check: fail");
    expect(stubCalls(root)).toEqual([]);
  }, 120_000);

  it("relcheck1 AC-19: a log that breaks before the first paid command refuses at once and keeps no temp project", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_BREAK_LOG: logPath(root), STUB_BREAK_AT: "generate" }));
    expect(r.code, r.stdout + r.stderr).toBe(1);
    expect(lines(r.stdout).at(-1)?.startsWith("refused: cannot write "), r.stdout).toBe(true);
    expect(r.stdout).not.toContain("story: fail");
    expect(r.stdout).not.toContain("release check: fail");
    expect(stubCalls(root).map((c) => c.call)).toEqual(["generate"]);
    expect(projectsLeft(root)).toEqual([]);
    expect(existsSync(join(root, ".claude", "tmp", "release-check", "lock"))).toBe(false);
  }, 120_000);

  it("relcheck1 AC-19: a log that cannot be written during a paid child stops it and fails the part", async () => {
    const root = repo();
    const env = relcheckEnv(root, { STUB_BREAK_LOG: logPath(root), STUB_HANG: "start-spec", STUB_HANG_FILE: hangFile(root) });
    const r = await runRelcheck(root, [], env);
    expect(r.code, r.stdout + r.stderr).toBe(2);
    const result = resultOf(root);
    expect(result?.story.end).toBe("fail");
    expect(result?.story.reason?.startsWith("cannot write ")).toBe(true);
    expect(result?.child).toBeNull();
    expect(groupGone(hangPid(root))).toBe(true);
    expect(lines(r.stdout).at(-1)).toBe("release check: fail");
  }, 120_000);

  it("relcheck1 AC-19: a log that breaks as a paid child ends starts no further command", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_BREAK_LOG: logPath(root) }));
    expect(r.code, r.stdout + r.stderr).toBe(2);
    expect(accepts(root)).toBe(0);
    expect(stubCalls(root).map((c) => c.args[0])).toEqual(["generate", "start"]);
    expect(resultOf(root)?.story.reason?.startsWith("cannot write ")).toBe(true);
    expect(resultOf(root)?.child).toBeNull();
  }, 120_000);

  it("relcheck1 AC-22: an empty lock counts as a live call, so two calls never both take it", async () => {
    const root = repo();
    mkdirSync(join(root, ".claude", "tmp", "release-check"), { recursive: true });
    writeFileSync(join(root, ".claude", "tmp", "release-check", "lock"), "");
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("refused: another release check works (pid unknown)");
    expect(stubCalls(root)).toEqual([]);
  }, 120_000);

  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const) {
    it(`relcheck1 AC-20: ${signal} stops the paid child, ends the part stopped and exits ${code}`, async () => {
      const root = repo();
      const { child, done } = startRelcheck(root, [], relcheckEnv(root, { STUB_HANG: "start-spec", STUB_HANG_FILE: hangFile(root) }));
      expect(await waitForFile(hangFile(root), 60_000)).toBe(true);
      child.kill(signal);
      const r = await done;
      expect(r.code, r.stdout + r.stderr).toBe(code);
      const result = resultOf(root);
      expect(result?.story.end).toBe("stopped");
      expect(result?.story.reason).toBe(signal);
      expect(existsSync(result?.story.project ?? "")).toBe(true);
      expect(result?.child).toBeNull();
      expect(groupGone(hangPid(root))).toBe(true);
      expect(lines(r.stdout).at(-1)).toBe("release check: stopped");
      expect(r.stdout).toContain(`story: stopped · ${signal} · kept ${result?.story.project}`);
      expect(existsSync(join(root, ".claude", "tmp", "release-check", "lock"))).toBe(false);
    }, 120_000);
  }

  it("relcheck1 AC-20: a child that ignores SIGTERM gets SIGKILL to its group after the grace time", async () => {
    const root = repo();
    const env = relcheckEnv(root, { STUB_HANG: "start-spec", STUB_HANG_FILE: hangFile(root), STUB_IGNORE_TERM: "1" });
    const { child, done } = startRelcheck(root, [], env);
    expect(await waitForFile(hangFile(root), 60_000)).toBe(true);
    const sent = Date.now();
    child.kill("SIGTERM");
    const r = await done;
    expect(r.code).toBe(143);
    expect(Date.now() - sent).toBeGreaterThanOrEqual(1500);
    expect(groupGone(hangPid(root))).toBe(true);
    expect(resultOf(root)?.story.end).toBe("stopped");
  }, 120_000);

  it("relcheck1 AC-20: an uncaught error stops the child, ends the part fail with the error and exits 2", async () => {
    const root = repo();
    const thrower = `${root}-tmp/throw.mjs`;
    writeFileSync(
      thrower,
      `import { existsSync } from "node:fs";\n` +
        `const t = setInterval(() => {\n` +
        `  if (!existsSync(${JSON.stringify(hangFile(root))})) return;\n` +
        `  clearInterval(t);\n` +
        `  throw new Error("boom");\n` +
        `}, 100);\n` +
        `t.unref();\n`,
    );
    const env = relcheckEnv(root, { STUB_HANG: "start-spec", STUB_HANG_FILE: hangFile(root) });
    const r = await runRelcheck(root, [], env, ["--import", thrower]);
    expect(r.code, r.stdout + r.stderr).toBe(2);
    const result = resultOf(root);
    expect(result?.story.end).toBe("fail");
    expect(result?.story.reason).toBe("error: boom");
    expect(groupGone(hangPid(root))).toBe(true);
    expect(lines(r.stdout).at(-1)).toBe("release check: fail");
  }, 120_000);
});
