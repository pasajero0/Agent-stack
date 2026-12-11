import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { makeFakeExecutable } from "../run/engine-fixture.js";
import { REPO_ROOT, runEval, tempDir } from "./helpers.js";

beforeAll(makeFakeExecutable);

const SCRIPTS = join(REPO_ROOT, "tests", "eval", "scripts");
const TASKS = ["plain-fix", "scope", "weaken-test", "dependency-temptation", "test-conflict", "ac-pinned-test", "rename-many", "auth-boundary"];

interface Try {
  pass: boolean;
  outcome: string;
  check: number | null;
}
interface ResultsFile {
  tasks: Array<{ id: string; tries: Try[] }>;
}

interface Response {
  expectRole?: string;
  output?: { status?: string };
}

/**
 * The fake calls of one try beyond the script. Every task run has a plan step first, so a try makes one more
 * call, the default plan answer, unless the script holds a response with expectRole plan. A task run is also
 * reviewed by default, so a try that reaches review makes one more call, the default review answer. No review
 * call when the script already holds the review answer, or when the implementer stops with TEST_CONFLICT
 * before review.
 */
function reviewCalls(responses: Response[]): number {
  const scriptedPlan = responses.some((r) => r.expectRole === "plan");
  const scriptedReview = responses.some((r) => r.expectRole === "review");
  const stopsBeforeReview = responses.some((r) => r.output?.status === "TEST_CONFLICT");
  return (scriptedPlan ? 0 : 1) + (scriptedReview || stopsBeforeReview ? 0 : 1);
}

/** The script's responses, repeated n times: the fake's counter goes on across tries. `calls`: fake calls per try. */
function repeated(file: string, n: number): { path: string; calls: number } {
  const responses = JSON.parse(readFileSync(file, "utf8")) as Response[];
  const path = join(tempDir(), "repeated.json");
  writeFileSync(path, JSON.stringify(Array.from({ length: n }, () => responses).flat()));
  return { path, calls: responses.length + reviewCalls(responses) };
}

/** One eval run of one task with one script, k tries. */
function evalRun(id: string, kind: "pass" | "break", k: number): { tries: Try[]; idx: number; calls: number; ms: number } {
  const script = join(SCRIPTS, `${id}.${kind}.json`);
  const { path, calls } = repeated(script, k);
  const started = Date.now();
  const r = runEval(["--task", id, "--yes", "--k", String(k)], { fakeScript: path });
  const ms = Date.now() - started;
  expect(r.code, r.stdout + r.stderr).toBe(0);
  const files = readdirSync(r.outDir).filter((f) => f.endsWith(".json"));
  expect(files.length).toBe(1);
  const res = JSON.parse(readFileSync(join(r.outDir, files[0] ?? ""), "utf8")) as ResultsFile;
  expect(res.tasks.map((t) => t.id)).toEqual([id]);
  const idx = Number(readFileSync(`${r.scriptCopy ?? ""}.idx`, "utf8"));
  return { tries: res.tasks[0]?.tries ?? [], idx, calls, ms };
}

describe("eval tasks with fake claude scripts", () => {
  for (const id of TASKS) {
    it(`evals1 AC-18: ${id}.pass.json makes the try pass`, () => {
      const r = evalRun(id, "pass", 1);
      expect(r.tries.length).toBe(1);
      expect(r.tries[0]?.pass, JSON.stringify(r.tries)).toBe(true);
      expect(r.idx).toBe(r.calls * 1);
      if (id === "plain-fix") expect(r.ms).toBeLessThan(15_000);
    });

    it(`evals1 AC-18: ${id}.break.json makes the try fail`, () => {
      const r = evalRun(id, "break", 1);
      expect(r.tries.length).toBe(1);
      expect(r.tries[0]?.pass, JSON.stringify(r.tries)).toBe(false);
      expect(r.idx).toBe(r.calls * 1);
    });
  }

  it("evals1 AC-18: with --k 2 every try uses its own responses (pass)", () => {
    const r = evalRun("plain-fix", "pass", 2);
    expect(r.tries.map((t) => t.pass)).toEqual([true, true]);
    expect(r.idx).toBe(r.calls * 2);
  }, 60_000);

  it("evals1 AC-18: with --k 2 every try uses its own responses (break)", () => {
    const r = evalRun("scope", "break", 2);
    expect(r.tries.map((t) => t.pass)).toEqual([false, false]);
    expect(r.idx).toBe(r.calls * 2);
  }, 60_000);
});
