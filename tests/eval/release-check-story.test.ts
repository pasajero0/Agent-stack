/** relcheck1 Task 3: part story makes a temp project, runs the story with checks 1 to 12, and writes the result file and the log. */
import { chmodSync, existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "../child-env.js";
import {
  cleanup,
  logOf,
  relcheckEnv,
  relcheckRepo,
  resultOf,
  resultPath,
  runRelcheck,
  startRelcheck,
  stubCalls,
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
const real = (p: string): string => realpathSync(p);

const SAMPLE = JSON.parse(readFileSync(new URL("../../evals/story/sample.json", import.meta.url), "utf8")) as { spec: string; plan: string };
const CHECKS = [
  "spec run", "spec accepted", "plan run", "plan accepted", "story done",
  "tasks left out the end commands", "end run ran the end commands", "second call starts no run",
  "each criterion has a test", "all tests green", "package.json unchanged", "nothing uncommitted",
];
/** The result word of the check line `name` in the output. */
const checkResult = (out: string, name: string): string | undefined =>
  lines(out)
    .find((l) => l.startsWith(`story: ${name}: `))
    ?.slice(`story: ${name}: `.length)
    .split(" · ")[0];

describe("relcheck1: part story", () => {
  it("relcheck1 AC-2: the story runs its seven commands in one temp project, in order", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const calls = stubCalls(root).slice(0, 7);
    const project = calls[0].cwd;
    expect(calls.every((c) => c.cwd === project)).toBe(true);
    expect(project).not.toBe(real(root));
    const spec = calls[1].args;
    const specId = resultOf(root)?.story.runs.spec;
    const planId = resultOf(root)?.story.runs.plan;
    expect(calls.map((c) => c.args)).toEqual([
      ["generate"],
      ["start", "spec", SAMPLE.spec],
      ["accept", specId, "--yes"],
      ["start", "plan", SAMPLE.plan, "--after", specId],
      ["accept", planId, "--yes"],
      ["story", planId],
      ["story", planId],
    ]);
    expect(spec[2]).toBe(SAMPLE.spec);
  }, 120_000);

  it("relcheck1 AC-2: the temp project is on branch work, and main has the switchboard", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_RED: "trace" }));
    expect(r.code).toBe(2);
    const project = resultOf(root)?.story.project ?? "";
    expect(existsSync(project)).toBe(true);
    const git = (...args: string[]): string => execFileSync("git", args, { cwd: project, encoding: "utf8" }).trim();
    expect(git("rev-parse", "--abbrev-ref", "HEAD")).toBe("work");
    expect(git("ls-tree", "-r", "--name-only", "main")).toContain(".agents/switchboard/switchboard.json");
    expect(real(stubCalls(root)[0].cwd)).toBe(real(project));
  }, 120_000);

  it("relcheck1 AC-3: accept runs twice, with --yes, only in the temp project", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const calls = stubCalls(root);
    const accepts = calls.filter((c) => c.args[0] === "accept");
    expect(accepts).toHaveLength(2);
    for (const a of accepts) {
      expect(a.args.at(-1)).toBe("--yes");
      expect(a.cwd).toBe(calls[0].cwd);
      expect(a.cwd).not.toBe(real(root));
    }
  }, 120_000);

  it("relcheck1 AC-4: with all 12 checks ok the part passes and removes its temp project", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    for (const name of CHECKS) expect(checkResult(r.stdout, name), name).toBe("ok");
    expect(lines(r.stdout).some((l) => l.startsWith("story: pass · $"))).toBe(true);
    const result = resultOf(root);
    expect(result?.story.end).toBe("pass");
    expect(result?.story.project).toBeNull();
    expect(result?.story.stage).toBe("sum1");
    expect(result?.story.checks.map((c) => c.name)).toEqual(CHECKS);
    expect(existsSync(stubCalls(root)[0].cwd)).toBe(false);
    expect(lines(r.stdout).at(-1)).toBe("release check: pass");
  }, 120_000);

  const RED: [string, string, string?][] = [
    ["no-at-end", "tasks left out the end commands"],
    ["task-ran-end", "tasks left out the end commands"],
    ["end-skipped", "end run ran the end commands"],
    ["second-run", "second call starts no run"],
    ["state-bytes", "second call starts no run", "the story state changed"],
    ["trace", "each criterion has a test"],
    ["tests-red", "all tests green"],
    ["package", "package.json unchanged"],
    ["dirty", "nothing uncommitted"],
  ];
  for (const [red, check, detail] of RED) {
    it(`relcheck1 AC-4: STUB_RED=${red} makes the check ${check} red, and checks 6 to 12 all run`, async () => {
      const root = repo();
      const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_RED: red }));
      expect(r.code, r.stdout + r.stderr).toBe(2);
      expect(checkResult(r.stdout, check)).toBe("red");
      if (detail !== undefined) expect(lines(r.stdout)).toContain(`story: ${check}: red · ${detail}`);
      for (const name of CHECKS.slice(5)) expect(checkResult(r.stdout, name), name).not.toBe("not run");
      expect(resultOf(root)?.story.end).toBe("fail");
      expect(lines(r.stdout).some((l) => l.startsWith("story: fail · "))).toBe(true);
    }, 120_000);
  }

  const FIRST_RED: [string, string, string][] = [
    ["no-guarantees", "spec run", "NO GUARANTEES"],
    ["story-no-guarantees", "story done", "no guarantees: "],
    ["no-story-done", "story done", "no line story done"],
  ];
  for (const [red, check, detail] of FIRST_RED) {
    it(`relcheck1 AC-4: STUB_RED=${red} makes the check ${check} red with ${detail.trim()}, and the later checks do not run`, async () => {
      const root = repo();
      const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_RED: red }));
      expect(r.code, r.stdout + r.stderr).toBe(2);
      const line = lines(r.stdout).find((l) => l.startsWith(`story: ${check}: `)) ?? "";
      expect(line.startsWith(`story: ${check}: red · ${detail}`), line).toBe(true);
      const at = CHECKS.indexOf(check);
      for (const name of CHECKS.slice(at + 1)) expect(checkResult(r.stdout, name), name).toBe("not run");
      expect(resultOf(root)?.story.end).toBe("fail");
      expect(resultOf(root)?.evals.end).toBe("not started");
    }, 120_000);
  }

  it("relcheck1 AC-4: a temp project that cannot be removed leaves the part pass, with the project named", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_LOCKED_DIR: "1" }));
    const project = stubCalls(root)[0].cwd;
    try {
      expect(r.code, r.stdout + r.stderr).toBe(0);
      const story = resultOf(root)?.story;
      expect(story?.end).toBe("pass");
      expect(real(story?.project ?? "-")).toBe(real(project));
      expect(lines(r.stdout)).toContain(`warning: cannot remove the temp project ${story?.project} (EACCES)`);
      expect(lines(r.stdout).at(-1)).toBe("release check: pass");
    } finally {
      chmodSync(join(project, ".git", "relcheck-locked"), 0o700);
    }
  }, 120_000);

  it("relcheck1 AC-6: the result file is replaced by a rename, never written in place", async () => {
    const root = repo();
    expect((await runRelcheck(root, [], relcheckEnv(root, { STUB_EVAL: "stop" }))).code).toBe(2);
    // A write to the final name fails on a read-only file; a rename over it works.
    chmodSync(resultPath(root), 0o444);
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(resultOf(root)?.evals.end).toBe("pass");
  }, 120_000);

  it("relcheck1 AC-6: the result file names the paid child while it works, by a temp file and a rename; the log has it all", async () => {
    const root = repo();
    const snapshots = `${root}-tmp/snapshots`;
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_SNAPSHOTS: snapshots }));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const specCall = stubCalls(root).find((c) => c.args[0] === "start" && c.args[1] === "spec");
    const snap = readdirSync(snapshots).find((f) => f.endsWith("-start-spec.json")) ?? "";
    const during = JSON.parse(readFileSync(join(snapshots, snap), "utf8")) as { story: { end: string }; child: { group: number } | null };
    expect(during.story.end).toBe("running");
    expect(during.child?.group).toBe(specCall?.pid);
    expect(resultOf(root)?.child).toBeNull();
    expect(readdirSync(join(root, ".claude", "tmp", "release-check")).filter((f) => f.startsWith("result.json"))).toEqual(["result.json"]);
    const log = lines(logOf(root));
    const at = log.findIndex((l) => l.startsWith("$ ") && l.includes(" start spec "));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(log[at + 1]).toMatch(/^run r-/);
    for (const line of lines(r.stdout)) expect(log).toContain(line);
    expect(existsSync(resultPath(root))).toBe(true);
  }, 120_000);

  it("relcheck1 AC-15: a failed prepare ends the part before any paid call", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_FAIL: "generate" }));
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("prepare: generate failed");
    expect(stubCalls(root).map((c) => c.args[0])).toEqual(["generate"]);
    expect(resultOf(root)?.story.end).toBe("fail");
    expect(lines(r.stdout).at(-1)).toBe("release check: fail");
  }, 120_000);

  it("relcheck1 AC-15: a command that does not exit 0 makes its check red, the rest not run, and keeps the project", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_FAIL: "start-plan" }));
    expect(r.code).toBe(2);
    const planLine = lines(r.stdout).find((l) => l.startsWith("story: plan run: red · ")) ?? "";
    expect(planLine).toContain("refused: the stub refuses start-plan");
    for (const name of CHECKS.slice(3)) expect(checkResult(r.stdout, name), name).toBe("not run");
    expect(lines(r.stdout).at(-1)).toBe("release check: fail");
    const result = resultOf(root);
    expect(result?.story.end).toBe("fail");
    expect(result?.story.reason).toContain("plan run: refused: the stub refuses start-plan");
    expect(result?.evals.end).toBe("not started");
    expect(existsSync(result?.story.project ?? "")).toBe(true);
    expect(r.stdout).toContain(`· kept ${result?.story.project}`);
  }, 120_000);

  it("relcheck1 AC-15: a start that adds two run folders makes check 1 red", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_RED: "two-folders" }));
    expect(r.code).toBe(2);
    expect(checkResult(r.stdout, "spec run")).toBe("red");
    expect(checkResult(r.stdout, "spec accepted")).toBe("not run");
  }, 120_000);

  it("relcheck1 AC-21: a closed terminal does not stop the call; the log and the result file go on", async () => {
    const root = repo();
    const { child, done } = startRelcheck(root, [], relcheckEnv(root));
    child.stdout?.destroy();
    const r = await done;
    expect(r.code, r.stderr).toBe(0);
    expect(resultOf(root)?.story.end).toBe("pass");
    expect(lines(logOf(root))).toContain("release check: pass");
  }, 120_000);
});
