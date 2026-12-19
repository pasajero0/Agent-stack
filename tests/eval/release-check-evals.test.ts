/** relcheck1 Task 4: part evals runs the eval set, and a second call on the same commit runs only the parts that did not pass. */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "../child-env.js";
import {
  cleanup,
  commitAll,
  gitStatus,
  logOf,
  relcheckEnv,
  relcheckRepo,
  resultOf,
  resultPath,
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
const shortHead = (root: string): string => execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const specCalls = (root: string): number => stubCalls(root).filter((c) => c.args[0] === "start" && c.args[1] === "spec").length;
/**
 * Puts a fake eval runner in place of scripts/eval.mjs of `root` and commits it. `body` runs after the folder
 * evals/results/ is made; `out` is the path of its results file, `print` writes a line to stdout.
 */
function fakeEvalRunner(root: string, body: string): void {
  writeFileSync(
    join(root, "scripts", "eval.mjs"),
    `import { mkdirSync, writeFileSync } from "node:fs";\n` +
      `mkdirSync("evals/results", { recursive: true });\n` +
      `const out = process.cwd() + "/evals/results/2026-12-18-1000.json";\n` +
      `const print = (line) => process.stdout.write(line + "\\n");\n` +
      body,
  );
  commitAll(root, "fake eval runner");
}
const releaseDir = (root: string): string => join(realpathSync(root), ".claude", "tmp", "release-check");

const resultsFiles = (root: string): string[] => {
  const dir = join(root, "evals", "results");
  return existsSync(dir) ? readdirSync(dir) : [];
};

describe("relcheck1: part evals and the second call", () => {
  it("relcheck1 AC-1: the lines come in the order of the Contract, every child has stdin closed, and the call ends", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const out = lines(r.stdout);
    expect(out[0]).toBe(`release check 0.7.2 at ${shortHead(root)} · clean tree · claude: claude`);
    expect(out[1]).toBe("result: .claude/tmp/release-check/result.json");
    expect(out[2]).toBe("log: .claude/tmp/release-check/log.txt");
    expect(out[3]).toBe("no result file: starting from the beginning");
    expect(out[4]).toMatch(/^estimate: /);
    expect(out.slice(5, 17).every((l) => /^story: [^:]+: ok · /.test(l))).toBe(true);
    expect(out[17]).toMatch(/^story: pass · \$/);
    expect(out[18]).toMatch(/^evals: pass · 3 of 3 tries passed · /);
    expect(out[19]).toBe("release check: pass");
    expect(out).toHaveLength(20);
    expect(stubCalls(root).length).toBeGreaterThan(7);
    expect(stubCalls(root).every((c) => c.stdin === 0)).toBe(true);
  }, 120_000);

  it("relcheck1 AC-5: part evals runs the eval runner with --runner --keep --yes and reads its results file", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(lines(logOf(root)).some((l) => l.startsWith("$ ") && l.endsWith("scripts/eval.mjs --runner --keep --yes"))).toBe(true);
    const evals = resultOf(root)?.evals;
    const [name] = resultsFiles(root);
    const file = join(root, "evals", "results", name);
    const totals = (JSON.parse(readFileSync(file, "utf8")) as { totals: { costUsd: number; costUnknownCalls: number } }).totals;
    expect(evals?.end).toBe("pass");
    expect(evals?.tries).toBe(3);
    expect(evals?.passed).toBe(3);
    expect(evals?.costUsd).toBe(totals.costUsd);
    expect(evals?.costUnknownCalls).toBe(totals.costUnknownCalls);
    expect(evals?.notPassed).toEqual([]);
    expect(realpathSync(evals?.results ?? "")).toBe(realpathSync(file));
  }, 120_000);

  it("relcheck1 AC-7: a second call runs only the part that did not pass; a third runs nothing", async () => {
    const root = repo();
    const first = await runRelcheck(root, [], relcheckEnv(root, { STUB_EVAL: "stop" }));
    expect(first.code).toBe(2);
    expect(resultOf(root)?.evals.end).toBe("fail");
    const startedAt = resultOf(root)?.startedAt;
    const second = await runRelcheck(root, [], relcheckEnv(root));
    expect(second.code, second.stdout + second.stderr).toBe(0);
    expect(lines(second.stdout)).toContain(`story: pass on ${shortHead(root)}, not run again`);
    expect(specCalls(root)).toBe(1);
    expect(resultOf(root)?.startedAt).toBe(startedAt);
    expect(resultOf(root)?.story.end).toBe("pass");
    expect(gitStatus(root)).toHaveLength(1);
    const calls = stubCalls(root).length;
    const third = await runRelcheck(root, [], relcheckEnv(root));
    expect(third.code).toBe(0);
    expect(lines(third.stdout)).toEqual([
      `story: pass on ${shortHead(root)}, not run again`,
      `evals: pass on ${shortHead(root)}, not run again`,
      "release check: pass",
    ]);
    expect(stubCalls(root)).toHaveLength(calls);
    const bad = await runRelcheck(root, ["--x"], relcheckEnv(root));
    expect(bad.code).toBe(1);
    expect(lines(bad.stdout)).toEqual(["refused: unknown option --x"]);
    expect(stubCalls(root)).toHaveLength(calls);
  }, 120_000);

  it("relcheck1 AC-8: --again starts from the beginning, replaces the log and runs both parts", async () => {
    const root = repo();
    expect((await runRelcheck(root, [], relcheckEnv(root))).code).toBe(0);
    commitAll(root, "results");
    const r = await runRelcheck(root, ["--again"], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(lines(r.stdout)).toContain("--again: starting from the beginning");
    expect(r.stdout).not.toContain("commit changed");
    expect(logOf(root)).not.toContain("no result file: starting from the beginning");
    expect(logOf(root).startsWith(`release check 0.7.2 at ${shortHead(root)}`)).toBe(true);
    expect(lines(logOf(root)).filter((l) => l === "release check: pass")).toHaveLength(1);
    expect(specCalls(root)).toBe(2);
    expect(stubCalls(root).filter((c) => c.args[0] === "start" && c.args[1] === "task")).toHaveLength(6);
  }, 120_000);

  it("relcheck1 AC-9: another commit, no result file, or a file that cannot be read start from the beginning", async () => {
    const root = repo();
    expect((await runRelcheck(root, [], relcheckEnv(root))).code).toBe(0);
    const cases: [string, () => void][] = [
      [`commit changed (`, () => {}],
      ["no result file: starting from the beginning", () => rmSync(resultPath(root))],
      ["result file cannot be read (", () => writeFileSync(resultPath(root), "{")],
    ];
    let runs = 1;
    for (const [line, change] of cases) {
      commitAll(root, `results ${runs}`);
      change();
      const r = await runRelcheck(root, [], relcheckEnv(root));
      runs++;
      expect(r.code, r.stdout + r.stderr).toBe(0);
      expect(lines(r.stdout)[3].startsWith(line), lines(r.stdout)[3]).toBe(true);
      expect(lines(r.stdout)[3].endsWith(": starting from the beginning")).toBe(true);
      expect(specCalls(root)).toBe(runs);
      expect(resultOf(root)?.evals.end).toBe("pass");
    }
  }, 120_000);

  it("relcheck1 AC-10: the estimate line names the parts that will run, and a low limit gives a warning", async () => {
    const root = repo();
    const r = await runRelcheck(root, ["--limit-usd", "1"], relcheckEnv(root, { STUB_EVAL: "stop" }));
    const out = lines(r.stdout);
    expect(out).toContain("estimate: story about $1.64 (limit $1.00) · evals about $0.75 (1 task × 3 tries) · in all about $2.39");
    const warning = out.indexOf("warning: the limit $1.00 is below the estimate $1.64 of part story");
    expect(warning).toBe(out.findIndex((l) => l.startsWith("estimate: ")) + 1);
    expect(out[warning + 1]).toMatch(/^story: spec run: /);
    expect(resultOf(root)?.estimateUsd).toEqual({ story: 1.64, evals: 0.75 });
    const repeat = await runRelcheck(root, [], relcheckEnv(root));
    expect(lines(repeat.stdout)).toContain("estimate: evals about $0.75 (1 task × 3 tries) · in all about $0.75");
    expect(repeat.stdout).not.toContain("warning:");
    expect(resultOf(root)?.estimateUsd).toEqual({ story: null, evals: 0.75 });
  }, 120_000);

  it("relcheck1 AC-10: the default limit is $5.00", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(lines(r.stdout)).toContain(
      "estimate: story about $1.64 (limit $5.00) · evals about $0.75 (1 task × 3 tries) · in all about $2.39",
    );
    expect(resultOf(root)?.limitUsd).toBe(5);
  }, 120_000);

  it("relcheck1 AC-17: tries that did not pass fail the part and move the results file out of evals/results/", async () => {
    const root = repo();
    const r = await runRelcheck(root, [], relcheckEnv(root, { STUB_EVAL: "stop" }));
    expect(r.code).toBe(2);
    const evals = resultOf(root)?.evals;
    const line = lines(r.stdout).find((l) => l.startsWith("evals: fail · ")) ?? "";
    expect(line.startsWith("evals: fail · not passed: t1 1/3, t1 2/3, t1 3/3 · results moved to ")).toBe(true);
    expect(lines(r.stdout).at(-1)).toBe("release check: fail");
    expect(resultsFiles(root)).toEqual([]);
    expect(evals?.end).toBe("fail");
    expect(evals?.notPassed).toEqual(["t1 1/3", "t1 2/3", "t1 3/3"]);
    expect(evals?.results?.startsWith(join(realpathSync(root), ".claude", "tmp", "release-check"))).toBe(true);
    expect(existsSync(evals?.results ?? "")).toBe(true);
    expect(line.endsWith(evals?.results ?? "-")).toBe(true);
  }, 120_000);

  it("relcheck1 AC-17: an eval runner that cannot write its results file fails the part with its last line", async () => {
    const root = repo();
    mkdirSync(join(root, "evals"), { recursive: true });
    writeFileSync(join(root, "evals", "results"), "a file, not a folder\n");
    commitAll(root, "results is a file");
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code).toBe(2);
    expect(resultOf(root)?.evals.end).toBe("fail");
    expect(resultOf(root)?.evals.reason).toContain("cannot write");
    expect(lines(r.stdout).at(-1)).toBe("release check: fail");
  }, 120_000);

  it("relcheck1 AC-17: a results file that cannot be read fails the part and is moved", async () => {
    const root = repo();
    fakeEvalRunner(root, `writeFileSync(out, "{");\nprint("results: " + out);\n`);
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(2);
    const evals = resultOf(root)?.evals;
    expect(evals?.end).toBe("fail");
    expect(evals?.reason?.startsWith("the results file cannot be read (not JSON) · results moved to ")).toBe(true);
    expect(evals?.results).toBe(join(releaseDir(root), "2026-12-18-1000.json"));
    expect(resultsFiles(root)).toEqual([]);
    expect(gitStatus(root)).toEqual([]);
  }, 120_000);

  it("relcheck1 AC-17: an eval runner that ends with no results line still has its results file moved", async () => {
    const root = repo();
    fakeEvalRunner(root, `writeFileSync(out, "{}\\n");\nprint("error: the fake eval runner breaks");\nprocess.exit(1);\n`);
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(2);
    const evals = resultOf(root)?.evals;
    expect(evals?.end).toBe("fail");
    expect(evals?.reason).toContain(` · results moved to ${join(releaseDir(root), "2026-12-18-1000.json")}`);
    expect(evals?.results).toBe(join(releaseDir(root), "2026-12-18-1000.json"));
    expect(resultsFiles(root)).toEqual([]);
    expect(gitStatus(root)).toEqual([]);
  }, 120_000);

  it("relcheck1 AC-5: a try with the outcome error fails the part even when it says pass", async () => {
    const root = repo();
    const file = {
      k: 1,
      tasks: [{ id: "t1", tries: [{ n: 1, outcome: "error", pass: true }] }],
      totals: { tries: 1, passed: 1, costUsd: 0, costUnknownCalls: 0 },
    };
    fakeEvalRunner(root, `writeFileSync(out, ${JSON.stringify(JSON.stringify(file))});\nprint("results: " + out);\n`);
    const r = await runRelcheck(root, [], relcheckEnv(root));
    expect(r.code, r.stdout + r.stderr).toBe(2);
    expect(resultOf(root)?.evals.end).toBe("fail");
    expect(resultOf(root)?.evals.reason?.startsWith("a try has the outcome error · results moved to ")).toBe(true);
  }, 120_000);

  it("relcheck1 AC-20: a signal during part evals stops the eval runner, ends the part stopped and leaves the tree clean", async () => {
    const root = repo();
    const hang = `${root}-tmp/hang`;
    const { child, done } = startRelcheck(root, [], relcheckEnv(root, { STUB_HANG: "eval-start", STUB_HANG_FILE: hang }));
    expect(await waitForFile(hang, 60_000)).toBe(true);
    child.kill("SIGINT");
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(130);
    expect(resultOf(root)?.story.end).toBe("pass");
    expect(resultOf(root)?.evals.end).toBe("stopped");
    expect(resultOf(root)?.evals.reason?.startsWith("SIGINT")).toBe(true);
    expect(resultOf(root)?.child).toBeNull();
    expect(lines(r.stdout).at(-1)).toBe("release check: stopped");
    expect(gitStatus(root)).toEqual([]);
  }, 120_000);

  it("relcheck1 AC-20: a signal during part evals moves the results file that the eval runner had written", async () => {
    const root = repo();
    const hang = `${root}-tmp/hang`;
    fakeEvalRunner(
      root,
      `writeFileSync(out, "{}\\n");\nprint("results: " + out);\n` +
        `writeFileSync(${JSON.stringify(hang)}, String(process.pid));\nsetInterval(() => {}, 1000);\n`,
    );
    const { child, done } = startRelcheck(root, [], relcheckEnv(root));
    expect(await waitForFile(hang, 60_000)).toBe(true);
    child.kill("SIGINT");
    const r = await done;
    expect(r.code, r.stdout + r.stderr).toBe(130);
    const evals = resultOf(root)?.evals;
    const moved = join(releaseDir(root), "2026-12-18-1000.json");
    expect(evals?.end).toBe("stopped");
    expect(evals?.reason).toBe(`SIGINT · results moved to ${moved}`);
    expect(evals?.results).toBe(moved);
    expect(existsSync(moved)).toBe(true);
    expect(resultsFiles(root)).toEqual([]);
    expect(gitStatus(root)).toEqual([]);
  }, 120_000);

  it("relcheck1 AC-24: a call leaves the tree as it was, but the results file of a passed part evals", async () => {
    const root = repo();
    expect((await runRelcheck(root, [], relcheckEnv(root))).code).toBe(0);
    const status = gitStatus(root);
    expect(status).toHaveLength(1);
    expect(status[0]).toMatch(/^\?\? evals\/results\/[0-9-]+\.json$/);
    commitAll(root, "results");
    for (const extra of [{ STUB_RED: "trace" }, { STUB_EVAL: "stop" }]) {
      const r = await runRelcheck(root, ["--again"], relcheckEnv(root, extra));
      expect(r.code).toBe(2);
      expect(gitStatus(root)).toEqual([]);
    }
    const refused = await runRelcheck(root, ["--limit-usd", "0"], relcheckEnv(root));
    expect(refused.code).toBe(1);
    expect(gitStatus(root)).toEqual([]);
  }, 120_000);
});
