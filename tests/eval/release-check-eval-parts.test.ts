/**
 * relcheck1 Task 1: the eval runner gives its checks and its estimate as values, and the story sample lies beside
 * evals/tasks/, where neither the eval runner nor `pnpm evals:check` takes it for an eval task.
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanEnv, spawnSync } from "../child-env.js";
import { checkTasks, pickTasks } from "../../scripts/eval/checks.mjs";
import { estimateOf } from "../../scripts/eval/common.mjs";
import { checkReadme } from "../../scripts/evals-readme-check.mjs";
import { REPO_ROOT, tempDir } from "./helpers.js";
import { addRunnerTask, doneJournal, stubEnv, stubRoot } from "./runner-helpers.js";

const STORY = join(REPO_ROOT, "evals", "story");
const made: string[] = [];
const temp = (): string => {
  const dir = tempDir("relcheck1-parts-");
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const lines = (s: string): string[] => s.split("\n").filter((l) => l !== "");

describe("relcheck1: the eval runner parts and the story sample", () => {
  it("relcheck1 AC-25: the eval runner picks only the folders of evals/tasks/", () => {
    const script = stubRoot();
    const root = dirname(dirname(script));
    made.push(root);
    addRunnerTask(join(root, "evals", "tasks"), "t1");
    cpSync(STORY, join(root, "evals", "story"), { recursive: true });
    const out = temp();
    const env = cleanEnv(stubEnv([{ id: "r-20261218-101500", journal: doneJournal() }], 0));
    const r = spawnSync(process.execPath, [script, "--runner", "--k", "1", "--yes", "--out", out], {
      encoding: "utf8",
      env,
      input: "",
      timeout: 90_000,
    });
    expect(r.status, r.stderr).toBe(0);
    const out1 = lines(r.stdout);
    expect(out1.filter((l) => /^\S+ \d+\/\d+: /.test(l))).toHaveLength(1);
    expect(out1.some((l) => l.startsWith("t1 1/1:"))).toBe(true);
    expect(out1.some((l) => l.includes("story"))).toBe(false);
    const files = readdirSync(out).filter((f) => f.endsWith(".json"));
    expect(files).toHaveLength(1);
    const results = JSON.parse(readFileSync(join(out, files[0]), "utf8")) as { tasks: { id: string }[] };
    expect(results.tasks.map((t) => t.id)).toEqual(["t1"]);
  });

  it("relcheck1 AC-25: evals:check counts only the folders of evals/tasks/", () => {
    const root = temp();
    const commit = "abcdef0123456789abcdef0123456789abcdef01";
    mkdirSync(join(root, "evals", "results"), { recursive: true });
    mkdirSync(join(root, "evals", "tasks", "t1"), { recursive: true });
    cpSync(STORY, join(root, "evals", "story"), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ version: "0.7.2" }));
    writeFileSync(
      join(root, "evals", "results", "r.json"),
      JSON.stringify({ agentStack: "0.7.2", commit, dirty: false, tasks: [{ id: "t1" }] }),
    );
    writeFileSync(
      join(root, "README.md"),
      "# T\n\n- **What is checked:** 3/3 passed, on 0.7.2, commit abcdef0 —\n  [evals/results/r.json](evals/results/r.json).\n",
    );
    expect(checkReadme(join(root, "README.md"))).toEqual([]);
  });

  it("relcheck1: pickTasks and checkTasks return their problems and do not exit", () => {
    const empty = temp();
    expect(pickTasks(empty, [])).toEqual({ picked: [], problems: [`no eval tasks in ${empty}`] });
    const dir = temp();
    addRunnerTask(dir, "t1");
    expect(pickTasks(dir, [])).toEqual({ picked: ["t1"], problems: [] });
    expect(checkTasks(dir, ["t1"], true)).toEqual([]);
    mkdirSync(join(dir, "t2"));
    writeFileSync(join(dir, "t2", "task.json"), "{ broken");
    expect(pickTasks(dir, []).picked).toEqual(["t1", "t2"]);
    expect(checkTasks(dir, ["t1", "t2"], true)).toEqual(["t2/task.json: not JSON"]);
  });

  it("relcheck1: estimateOf gives the texts and numbers of today", () => {
    expect(estimateOf(8, 3, true)).toEqual({
      tries: 24,
      usd: 6,
      text: "8 tasks × 3 tries = 24 tries, about $6.00 with the real claude, through the runner.",
    });
    const plain = estimateOf(5, 3, false);
    expect(plain.tries).toBe(15);
    expect(plain.usd).toBeCloseTo(1.5);
    expect(plain.text).toBe("5 tasks × 3 tries = 15 tries, about $1.50 with the real claude.");
    expect(estimateOf(1, 1, true).text).toBe("1 task × 1 try = 1 try, about $0.25 with the real claude, through the runner.");
  });

  it("relcheck1: evals/story/sample.json has a text spec and a text plan", () => {
    const sample = JSON.parse(readFileSync(join(STORY, "sample.json"), "utf8")) as Record<string, unknown>;
    for (const key of ["spec", "plan"]) {
      expect(typeof sample[key]).toBe("string");
      expect(String(sample[key]).trim()).not.toBe("");
    }
  });

  it("relcheck1: the plan of the story sample names the test files that the test script of the fixture runs", () => {
    const sample = JSON.parse(readFileSync(join(STORY, "sample.json"), "utf8")) as { plan: string };
    const pkg = JSON.parse(readFileSync(join(STORY, "fixture", "package.json"), "utf8")) as { scripts: { test: string } };
    expect(pkg.scripts.test).toBe("node --test");
    expect(sample.plan).toContain("test/<name>.test.js");
  });

  it("relcheck1: the test script of the fixture fails for a missing test file and passes alone with 2 tests", () => {
    const cwd = temp();
    cpSync(join(STORY, "fixture"), cwd, { recursive: true });
    const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as { scripts: { test: string } };
    const script = pkg.scripts.test;
    const missing = spawnSync("sh", ["-c", `${script} test/missing.test.js`], { cwd, encoding: "utf8", env: cleanEnv() });
    expect(missing.status).not.toBe(0);
    const alone = spawnSync("sh", ["-c", script], { cwd, encoding: "utf8", env: cleanEnv() });
    expect(alone.status).toBe(0);
    expect(`${alone.stdout}`).toMatch(/pass 2\b/);
  });
});
