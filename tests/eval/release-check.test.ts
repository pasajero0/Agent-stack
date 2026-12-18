/** relcheck1 Task 2: `node scripts/release-check.mjs` refuses before any paid command, and the stub of its tests. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execFileSync, spawn, spawnSync } from "../child-env.js";
import { takeOver } from "../../scripts/release-check/files.mjs";
import { MACHINE_VARIABLES } from "../../scripts/release-check/refusals.mjs";
import { addRunnerTask } from "./runner-helpers.js";
import {
  cleanup,
  commitAll,
  gitStatus,
  lockPath,
  logOf,
  logPath,
  relcheckEnv,
  relcheckRepo,
  resultOf,
  resultPath,
  runRelcheck,
  startRelcheck,
  STUB,
  stubCalls,
  waitForFile,
  type RelcheckEnd,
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

const OLD_LOG = "an old line\n";
const OLD_RESULT = `${JSON.stringify({ version: 1, commit: "0".repeat(40), child: null, story: { end: "fail" }, evals: { end: "not started" } })}\n`;

/** Writes an old result file and an old log, runs the call, and checks the things every refusal keeps. */
async function refused(root: string, args: string[], extra: Record<string, string> = {}): Promise<RelcheckEnd> {
  mkdirSync(join(root, ".claude", "tmp", "release-check"), { recursive: true });
  writeFileSync(resultPath(root), OLD_RESULT);
  writeFileSync(logPath(root), OLD_LOG);
  const r = await runRelcheck(root, args, relcheckEnv(root, extra));
  expect(r.code, r.stdout + r.stderr).toBe(1);
  expect(stubCalls(root)).toEqual([]);
  expect(readFileSync(resultPath(root), "utf8")).toBe(OLD_RESULT);
  expect(logOf(root)).toBe(OLD_LOG + r.stdout);
  expect(existsSync(lockPath(root))).toBe(false);
  return r;
}

/** A call with no refusal: exit 0, no `refused:` line, no lock. From Task 3 on it runs both parts with the stub. */
async function passes(root: string, args: string[] = [], extra: Record<string, string> = {}): Promise<void> {
  const r = await runRelcheck(root, args, relcheckEnv(root, extra));
  expect(r.code, r.stdout + r.stderr).toBe(0);
  expect(r.stdout).not.toContain("refused:");
  expect(existsSync(lockPath(root))).toBe(false);
}

const setTime = (path: string, ms: number): void => utimesSync(path, new Date(ms), new Date(ms));
const DAY = 24 * 3600 * 1000;
const shortHead = (root: string): string => execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

describe("relcheck1: the refusals of the release check", () => {
  it("relcheck1 AC-11: an untracked file is refused with its path", async () => {
    const root = repo();
    writeFileSync(join(root, "a.txt"), "a\n");
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain("refused: the tree is not clean: a.txt");
  });

  it("relcheck1 AC-11: six untracked files name five paths", async () => {
    const root = repo();
    for (let i = 1; i <= 6; i++) writeFileSync(join(root, `f${i}.txt`), "x\n");
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain("refused: the tree is not clean: f1.txt, f2.txt, f3.txt, f4.txt, f5.txt");
  });

  it("relcheck1 AC-11: an untracked file under evals/results/ counts too", async () => {
    const root = repo();
    mkdirSync(join(root, "evals", "results"), { recursive: true });
    writeFileSync(join(root, "evals", "results", "x.json"), "{}\n");
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain("refused: the tree is not clean: evals/results/x.json");
  });

  it("relcheck1 AC-12: a missing build is refused", async () => {
    const root = repo();
    rmSync(join(root, "dist", "index.js"));
    const r = await refused(root, []);
    expect(lines(r.stdout).some((l) => /^refused: the build is missing or older than .+: run pnpm build$/.test(l))).toBe(true);
  });

  it("relcheck1 AC-12: a build older than package.json is refused", async () => {
    const root = repo();
    setTime(join(root, "package.json"), Date.now() + 2 * DAY);
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain("refused: the build is missing or older than package.json: run pnpm build");
  });

  it("relcheck1 AC-12: a build older than a file under src/ is refused", async () => {
    const root = repo();
    mkdirSync(join(root, "src", "deep"), { recursive: true });
    writeFileSync(join(root, "src", "deep", "a.ts"), "export const a = 1;\n");
    commitAll(root, "src");
    setTime(join(root, "src", "deep", "a.ts"), Date.now() + 2 * DAY);
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain("refused: the build is missing or older than src/deep/a.ts: run pnpm build");
  });

  it("relcheck1 AC-12: a build older than the commit is refused", async () => {
    const root = repo();
    setTime(join(root, "package.json"), Date.now() - 2 * DAY);
    setTime(join(root, "dist", "index.js"), Date.now() - DAY);
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain(`refused: the build is missing or older than the commit ${shortHead(root)}: run pnpm build`);
  });

  it("relcheck1 AC-12: a file under src/ that git does not know is no build refusal", async () => {
    const root = repo();
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
    writeFileSync(join(root, ".gitignore"), "/.claude/\n/dist/\n.DS_Store\n");
    commitAll(root, "src");
    writeFileSync(join(root, "src", ".DS_Store"), "x");
    setTime(join(root, "src", ".DS_Store"), Date.now() + 2 * DAY);
    await passes(root);
  }, 120_000);

  for (const [name, change, why] of [
    ["not JSON", (root: string) => writeFileSync(join(root, "package.json"), "{"), "not JSON"],
    ["missing", (root: string) => rmSync(join(root, "package.json")), "ENOENT"],
  ] as const) {
    it(`relcheck1 AC-14: a package.json that is ${name} is refused, and the old result file and log stay`, async () => {
      const root = repo();
      change(root);
      commitAll(root, `package.json ${name}`);
      const r = await refused(root, []);
      expect(lines(r.stdout)).toContain(`refused: cannot read the version in package.json (${why})`);
    });
  }

  it("relcheck1 AC-13: the machine variables are the list of src/guards/human.ts", () => {
    const text = readFileSync(new URL("../../src/guards/human.ts", import.meta.url), "utf8");
    const list = /const MACHINE_VARIABLES = \[([^\]]*)\]/.exec(text)?.[1] ?? "";
    expect([...MACHINE_VARIABLES]).toEqual([...list.matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]));
  });

  for (const name of ["CLAUDECODE", "AGENT_STACK_OWNER", "AGENT_STACK_RUN"]) {
    it(`relcheck1 AC-13: ${name} set is refused`, async () => {
      const root = repo();
      const r = await refused(root, [], { [name]: "1" });
      expect(lines(r.stdout)).toContain(
        `refused: ${name} is set: this shell belongs to Claude Code or to a run; run the command in your own terminal`,
      );
    });
  }

  it("relcheck1 AC-13: an empty value is no refusal", async () => {
    const root = repo();
    await passes(root, [], { CLAUDECODE: "", AGENT_STACK_OWNER: "", AGENT_STACK_RUN: "" });
  }, 120_000);

  it("relcheck1 AC-14: an unknown option is refused first and alone", async () => {
    const root = repo();
    writeFileSync(join(root, "a.txt"), "a\n");
    const r = await refused(root, ["--x", "--y"]);
    expect(lines(r.stdout)).toEqual(["refused: unknown option --x"]);
  });

  it("relcheck1 AC-14: --limit-usd needs a number above 0", async () => {
    const root = repo();
    for (const [args, got] of [
      [["--limit-usd", "0"], "0"],
      [["--limit-usd", "abc"], "abc"],
      [["--limit-usd"], "nothing"],
    ] as const) {
      const r = await refused(root, [...args]);
      expect(lines(r.stdout)).toEqual([`refused: --limit-usd needs a number above 0, got: ${got}`]);
    }
  });

  it("relcheck1 AC-14: a sample without plan is refused", async () => {
    const root = repo();
    writeFileSync(join(root, "evals", "story", "sample.json"), JSON.stringify({ spec: "a spec" }));
    commitAll(root, "no plan");
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain("refused: evals/story/sample.json has no text plan");
  });

  it("relcheck1 AC-14: a missing fixture of the story sample is refused", async () => {
    const root = repo();
    rmSync(join(root, "evals", "story", "fixture"), { recursive: true });
    commitAll(root, "no fixture");
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain("refused: evals/story/fixture/ is missing");
  });

  it("relcheck1 AC-14: an eval task without runner is refused by the checks of the eval runner", async () => {
    const root = repo();
    addRunnerTask(join(root, "evals", "tasks"), "t2", { runner: null });
    commitAll(root, "t2");
    const r = await refused(root, []);
    expect(lines(r.stdout)).toContain("refused: t2/task.json: runner: missing (needed with --runner)");
  });

  it("relcheck1 AC-14: a sample without plan and a task without runner give their two lines", async () => {
    const root = repo();
    writeFileSync(join(root, "evals", "story", "sample.json"), JSON.stringify({ spec: "a spec" }));
    addRunnerTask(join(root, "evals", "tasks"), "t2", { runner: null });
    commitAll(root, "two problems");
    const r = await refused(root, []);
    expect(lines(r.stdout)).toEqual([
      "refused: evals/story/sample.json has no text plan",
      "refused: t2/task.json: runner: missing (needed with --runner)",
    ]);
  });

  it("relcheck1 AC-22: a lock of a live pid is refused and stays as it is", async () => {
    const root = repo();
    mkdirSync(join(root, ".claude", "tmp", "release-check"), { recursive: true });
    writeFileSync(lockPath(root), String(process.pid));
    const { done } = startRelcheck(root, [], relcheckEnv(root));
    const r = await done;
    expect(r.code).toBe(1);
    expect(lines(r.stdout)).toContain(
      `refused: another release check works (pid ${process.pid}); if that pid is not a release check (the system reused ` +
        `the number), delete the file ${lockPath(realpathSync(root))} and call the command again`,
    );
    expect(readFileSync(lockPath(root), "utf8")).toBe(String(process.pid));
    expect(stubCalls(root)).toEqual([]);
  });

  it("relcheck1 AC-22: a lock of a dead pid is taken over and removed at the end", async () => {
    const root = repo();
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    mkdirSync(join(root, ".claude", "tmp", "release-check"), { recursive: true });
    writeFileSync(lockPath(root), String(dead));
    await passes(root);
  }, 120_000);

  it("relcheck1 AC-22: takeOver refuses when the lock changed between the read and the rename", () => {
    const dir = mkdtempSync(join(tmpdir(), "relcheck1-lock-"));
    try {
      const lock = join(dir, "lock");
      writeFileSync(lock, "111");
      expect(takeOver(lock, "999")).toBe("111");
      expect(readFileSync(lock, "utf8")).toBe("111");
      expect(readdirSync(dir)).toEqual(["lock"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("relcheck1 AC-23: a live process group of a paid child in the result file is refused", async () => {
    const root = repo();
    const sleeper = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
    try {
      const group = sleeper.pid ?? 0;
      mkdirSync(join(root, ".claude", "tmp", "release-check"), { recursive: true });
      const old = { version: 1, commit: "0".repeat(40), child: { group, command: "agent-stack story r-1" }, story: { end: "running" }, evals: { end: "not started" } };
      writeFileSync(resultPath(root), `${JSON.stringify(old)}\n`);
      writeFileSync(logPath(root), OLD_LOG);
      const r = await runRelcheck(root, [], relcheckEnv(root));
      expect(r.code).toBe(1);
      expect(lines(r.stdout)).toContain(
        `refused: a paid child of an earlier call still works (process group ${group}: agent-stack story r-1); end it ` +
          `with kill -TERM -${group}, or, if that group is no such child, delete the file ${resultPath(realpathSync(root))}`,
      );
      expect(readFileSync(resultPath(root), "utf8")).toBe(`${JSON.stringify(old)}\n`);
      expect(stubCalls(root)).toEqual([]);
    } finally {
      sleeper.kill("SIGKILL");
    }
  });

  it("relcheck1 AC-23: a dead process group is no refusal", { timeout: 120_000 }, async () => {
    const root = repo();
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    mkdirSync(join(root, ".claude", "tmp", "release-check"), { recursive: true });
    const old = { version: 1, commit: "0".repeat(40), child: { group: dead, command: "agent-stack story r-1" }, story: { end: "running" }, evals: { end: "not started" } };
    writeFileSync(resultPath(root), `${JSON.stringify(old)}\n`);
    await passes(root);
    expect(gitStatus(root).every((l) => l.includes("evals/results/"))).toBe(true);
  }, 120_000);
});

/** The stub run directly in a temp git folder. */
function stubDir(): { dir: string; cli: string } {
  const dir = mkdtempSync(join(tmpdir(), "relcheck1-stub-"));
  made.push(dir);
  const cli = join(`${dir}-tmp`, "cli.mjs");
  mkdirSync(`${dir}-tmp`);
  writeFileSync(cli, STUB);
  for (const args of [["init", "-q", "-b", "main"], ["config", "user.name", "t"], ["config", "user.email", "t@x.invalid"], ["config", "commit.gpgsign", "false"]]) {
    execFileSync("git", args, { cwd: dir });
  }
  writeFileSync(join(dir, "package.json"), "{}\n");
  commitAll(dir, "start");
  return { dir, cli };
}

function stub(dir: string, cli: string, args: string[], extra: Record<string, string> = {}): { code: number | null; out: string } {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8", input: "", env: { ...relcheckEnv(dir), ...extra } });
  return { code: r.status, out: r.stdout };
}

const runsOf = (dir: string): string[] => {
  const runs = join(dir, ".claude", "tmp", "workflow-runs");
  return existsSync(runs) ? readdirSync(runs).filter((n) => !n.endsWith(".json")).sort() : [];
};
const journal = (dir: string, id: string): Record<string, unknown>[] =>
  readFileSync(join(dir, ".claude", "tmp", "workflow-runs", id, "journal.jsonl"), "utf8")
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe("relcheck1: the stub of the tests", () => {
  it("relcheck1: the stub writes the files of each call", () => {
    const { dir, cli } = stubDir();
    expect(stub(dir, cli, ["generate"]).code).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, ".agents", "switchboard", "story.json"), "utf8"))).toEqual({ atEnd: ["test"] });
    expect(JSON.parse(readFileSync(join(dir, ".claude", "gates.json"), "utf8"))).toEqual({ commands: { test: "true" } });
    expect(execFileSync(join(dir, ".claude", "bin", "trace"), ["sum1"], { encoding: "utf8" })).toBe("trace sum1: 2/2 criteria have tests\n");
    commitAll(dir, "generate");

    const spec = stub(dir, cli, ["start", "spec", "a spec"]);
    expect(spec.code).toBe(0);
    const [specId] = runsOf(dir);
    expect(spec.out).toBe(`run ${specId}: done\n`);
    const specLines = journal(dir, specId);
    expect(specLines.filter((l) => l.type === "step" && typeof l.role === "string")).toHaveLength(2);
    expect(specLines.at(-1)).toEqual({ type: "answer", kind: "done", guaranteed: true, warnings: [] });
    expect(existsSync(join(dir, "docs", "specs", "sum1", "SPEC.md"))).toBe(true);
    expect(gitStatus(dir).filter((l) => !l.includes(".claude/tmp/"))).toEqual([]);

    expect(stub(dir, cli, ["accept", specId, "--yes"])).toEqual({ code: 0, out: `accepted ${specId}\n` });
    expect(existsSync(join(dir, ".agents", "accepted", `${specId}.json`))).toBe(true);

    expect(stub(dir, cli, ["start", "plan", "a plan", "--after", specId]).code).toBe(0);
    const planId = runsOf(dir)[1];
    expect(existsSync(join(dir, "docs", "specs", "sum1", "PLAN.md"))).toBe(true);

    expect(stub(dir, cli, ["story", planId])).toEqual({ code: 0, out: "story done\n" });
    const state = JSON.parse(readFileSync(join(dir, ".claude", "tmp", "workflow-runs", `story-${planId}.json`), "utf8")) as {
      runs: { id: string; kind: string; task?: string }[];
    };
    expect(state.runs.map((r) => [r.kind, r.task])).toEqual([["task", "1"], ["task", "2"], ["end", undefined]]);
    expect(journal(dir, state.runs[2].id)[0]).toMatchObject({ commands: [{ name: "test", cmd: "true", exit: 0 }] });
    const before = runsOf(dir);
    expect(stub(dir, cli, ["story", planId])).toEqual({ code: 0, out: "story done\n" });
    expect(runsOf(dir)).toEqual(before);

    expect(stub(dir, cli, ["start", "task", "Change the a file"]).code).toBe(0);
    expect(journal(dir, runsOf(dir).at(-1) ?? "").at(-1)).toMatchObject({ kind: "done" });
    const calls = stubCalls(dir).map((c) => c.call);
    expect(calls).toEqual(["generate", "start-spec", "accept", "start-plan", "story", "story-again", "eval-start"]);
    expect(stubCalls(dir).every((c) => c.stdin === 0)).toBe(true);
  });

  it("relcheck1: the stub fails, stops and crashes when told", () => {
    const { dir, cli } = stubDir();
    expect(stub(dir, cli, ["generate"], { STUB_FAIL: "generate" })).toEqual({ code: 1, out: "refused: the stub refuses generate\n" });
    const stop = stub(dir, cli, ["start", "task", "x"], { STUB_EVAL: "stop" });
    expect(stop.code).toBe(3);
    expect(journal(dir, runsOf(dir)[0]).at(-1)).toEqual({ type: "answer", kind: "stop", name: "blocked" });
    expect(stub(dir, cli, ["start", "task", "x"], { STUB_EVAL: "crash" })).toEqual({ code: 1, out: "error: stub crash\n" });
  });

  it("relcheck1: the stub makes one check red when told", () => {
    const one = stubDir();
    stub(one.dir, one.cli, ["generate"], { STUB_RED: "trace" });
    const trace = spawnSync(join(one.dir, ".claude", "bin", "trace"), ["sum1"], { encoding: "utf8" });
    expect([trace.status, trace.stdout]).toEqual([1, "trace sum1: 1/2 criteria have tests\n"]);
    commitAll(one.dir, "generate");
    stub(one.dir, one.cli, ["start", "spec", "a spec"], { STUB_RED: "two-folders" });
    expect(runsOf(one.dir)).toHaveLength(2);
    stub(one.dir, one.cli, ["story", "r-20261218-100001"], { STUB_RED: "dirty" });
    expect(gitStatus(one.dir)).toContain("?? notes.txt");
  });

  it("relcheck1: a hanging stub writes its hang file and ends on SIGTERM with 143", async () => {
    const { dir, cli } = stubDir();
    const hang = join(`${dir}-tmp`, "hang");
    const child = spawn(process.execPath, [cli, "accept", "r-1", "--yes"], {
      cwd: dir,
      env: { ...relcheckEnv(dir), STUB_HANG: "accept", STUB_HANG_FILE: hang },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = new Promise<number | null>((resolve) => child.on("close", (code) => resolve(code)));
    expect(await waitForFile(hang, 10_000)).toBe(true);
    expect(readFileSync(hang, "utf8").split(" ")[0]).toBe(String(child.pid));
    child.kill("SIGTERM");
    expect(await closed).toBe(143);
    expect(resultOf(dir)).toBeNull();
  });
});
