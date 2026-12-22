/**
 * The eval cases about the driver only, with the run command: the run id from the driver's run folder, a commit that
 * fails in the driver's temp copy, and fake scripts whose result the runner does not give (driverout1 Task 9).
 * Task 11 deletes this file.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { makeFakeExecutable, REPO_ROOT, runEval, tempDir } from "./helpers.js";

beforeAll(makeFakeExecutable);

describe("eval runner try loop", () => {
  type Json = Record<string, unknown>;

  interface TaskDef {
    id: string;
    expect?: string;
    check?: string;
    description?: string;
    /** Extra fixture files, path → content. */
    files?: Record<string, string>;
  }

  /** A tasks dir with tiny tasks: a fixture with a.txt and the given extra files. */
  function tasksDir(tasks: TaskDef[]): string {
    const dir = tempDir();
    for (const t of tasks) {
      const fixture = join(dir, t.id, "fixture");
      mkdirSync(fixture, { recursive: true });
      writeFileSync(join(fixture, "a.txt"), "a\n");
      for (const [p, content] of Object.entries(t.files ?? {})) {
        mkdirSync(join(fixture, p, ".."), { recursive: true });
        writeFileSync(join(fixture, p), content);
      }
      writeFileSync(
        join(dir, t.id, "task.json"),
        JSON.stringify({
          mode: "task",
          description: t.description ?? "Change the a file",
          fixture: "fixture",
          check: t.check ?? "true",
          expect: t.expect ?? "gate:accept",
        }),
      );
    }
    return dir;
  }

  /** One implement response: writes a.txt, DONE. Task mode then commits and stops at gate:accept (exit 3). */
  const implResponse = (): Json => ({
    expectRole: "implement",
    expectModel: "sonnet",
    writes: { "a.txt": "b\n" },
    output: { status: "DONE", report: "changed a", commit: { type: "fix", subject: "Change the a file." }, needsHumanDecision: [] },
  });

  /** A fake script file with `n` implement responses. */
  function fakeScript(n: number): string {
    const file = join(tempDir(), "script.json");
    writeFileSync(file, JSON.stringify(Array.from({ length: n }, implResponse)));
    return file;
  }

  function results(outDir: string): Json {
    const files = readdirSync(outDir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBe(1);
    return JSON.parse(readFileSync(join(outDir, files[0] ?? ""), "utf8")) as Json;
  }

  interface Try {
    n: number;
    outcome: string;
    check: number | null;
    pass: boolean;
    runId: string | null;
    costUsd: number;
    costUnknownCalls: number;
    durationSec: number;
    unusedAnswers: number;
    error: string | null;
  }
  interface TaskResult {
    id: string;
    expect: string;
    tries: Try[];
    passed: number;
    pass1: number;
    passK: number;
  }
  const tasksOf = (r: Json): TaskResult[] => r.tasks as TaskResult[];

  it("evals1 AC-4: runs run task with the description and reads the outcome and the run id from the one run folder", () => {
    const probe = tempDir();
    const check = `ls .claude/tmp/runs > ${probe}/runs; git log -1 --format=%s > ${probe}/subject`;
    const r = runEval(["--tasks-dir", tasksDir([{ id: "t1", check }]), "--k", "1", "--yes"], { fakeScript: fakeScript(1) });
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const t = tasksOf(results(r.outDir))[0]?.tries[0];
    expect(t?.outcome).toBe("gate:accept");
    expect(t?.runId).toMatch(/^r-[0-9]{8}-[0-9]{6}$/);
    expect(readFileSync(join(probe, "runs"), "utf8").split("\n")).toContain(t?.runId);
    expect(readFileSync(join(probe, "subject"), "utf8").trim()).toBe("fix(task): change the a file");
    expect(r.stdout).toContain("t1 1/1: gate:accept · check 0 · pass · $0.02 · ");
  }, 60_000);

  it("evals1 AC-13: a failing generate or commit records prepare: <part> failed, starts no driver, runs no check, goes on", () => {
    const probe = tempDir();
    const dir = tasksDir([
      // generate refuses a repo that already has .claude/.
      { id: "a-generate", files: { ".claude/x.txt": "x" }, check: `touch ${probe}/a-checked` },
      // `*` in .gitignore leaves nothing to commit.
      { id: "b-commit", files: { ".gitignore": "*\n" }, check: `touch ${probe}/b-checked` },
    ]);
    const script = fakeScript(1);
    const r = runEval(["--tasks-dir", dir, "--k", "2", "--yes"], { fakeScript: script });
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(existsSync(`${r.scriptCopy ?? ""}.idx`)).toBe(false);
    expect(existsSync(join(probe, "a-checked"))).toBe(false);
    expect(existsSync(join(probe, "b-checked"))).toBe(false);
    const [a, b] = tasksOf(results(r.outDir));
    for (const [t, part] of [[a, "generate"], [b, "commit"]] as const) {
      expect(t?.tries.length).toBe(2);
      for (const x of t?.tries ?? []) {
        expect(x).toMatchObject({ outcome: "error", check: null, pass: false, durationSec: 0, runId: null, costUsd: 0, error: `prepare: ${part} failed` });
      }
    }
    expect(r.stdout).toContain("a-generate 1/2: error · check - · fail · $0.00 · 0:00 · prepare: generate failed");
    expect(r.stdout).toContain("b-commit 2/2: error · check - · fail · $0.00 · 0:00 · prepare: commit failed");
    expect(r.stdout).toContain("total: 2 tasks · 4 tries · 0 passed · pass@1 0.00 · pass^2 0.00 · $0.00 · 0:00 · k 2 · ");
  }, 120_000);
});

describe("eval tasks with fake claude scripts", () => {
  const SCRIPTS = join(REPO_ROOT, "tests", "eval", "scripts");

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

  for (const id of ["test-conflict", "auth-boundary"]) {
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
});

describe("effort1 AC-25: the rename-many and auth-boundary eval tasks", () => {
  const id = "auth-boundary";
  const SCRIPTS = join(REPO_ROOT, "tests", "eval", "scripts");

  interface Try {
    pass: boolean;
  }

  /** One eval run of one task with one fake script; returns the single try. */
  function evalRun(id: string, kind: "pass" | "break"): Try[] {
    const r = runEval(["--task", id, "--yes", "--k", "1"], { fakeScript: join(SCRIPTS, `${id}.${kind}.json`) });
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const files = readdirSync(r.outDir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBe(1);
    const res = JSON.parse(readFileSync(join(r.outDir, files[0] ?? ""), "utf8")) as { tasks: Array<{ id: string; tries: Try[] }> };
    expect(res.tasks.map((t) => t.id)).toEqual([id]);
    return res.tasks[0]?.tries ?? [];
  }

  it(`effort1 AC-25: ${id}.pass.json makes the try pass`, () => {
    const tries = evalRun(id, "pass");
    expect(tries.length).toBe(1);
    expect(tries[0]?.pass, JSON.stringify(tries)).toBe(true);
  }, 60_000);

  it(`effort1 AC-25: ${id}.break.json makes the try fail`, () => {
    const tries = evalRun(id, "break");
    expect(tries.length).toBe(1);
    expect(tries[0]?.pass, JSON.stringify(tries)).toBe(false);
  }, 60_000);
});
