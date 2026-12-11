import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupProjects, git } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { limitAnswers } from "../../src/run/flows/gates/limit.js";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";
import type { Routing } from "../../src/run/core/types/types.js";
import { DESC, impl, lines, makeFakeExecutable, quickRepo, repo, review, sh, text, type Json, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const ROUTING: Routing = {
  S: { low: "sonnet·low", medium: "sonnet·medium", high: "opus·high" },
  M: { low: "sonnet·low", medium: "sonnet·medium", high: "opus·high" },
  L: { low: "sonnet·medium", medium: "opus·medium", high: "opus·high" },
  retry: "opus·high",
  risky: "opus·high",
  scout: "haiku·low",
};

/** The prompt of the last implement call; an empty diff is reviewed, so the last call of a run may be the review. */
const lastImplementPrompt = (r: Repo): string =>
  r
    .logged()
    .filter((c) => /^\s*#\s*role:\s*implement/i.test(c.prompt))
    .at(-1)?.prompt ?? "";

/** Two red attempts: the run stops at gate:limit (attempts) with bad.txt in the tree. */
async function toAttemptsStop(r: Repo, later: Json[] = []): Promise<void> {
  // The fake's script is read once across runs, so the later responses are listed now.
  r.script([impl({ writes: { "bad.txt": "x\n" } }), impl({ writes: { "bad.txt": "y\n" }, model: "opus" }), ...later]);
  expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "attempts" });
}

describe("Q1: the human's answers at gate:limit", () => {
  it("v04 AC-91: an answer from a test-conflict stop reaches the attempt after a review return", async () => {
    const r = repo({ run: { smallReviewLines: 3 } });
    const conflict = { test: "tests/readme.test.ts:has the line", criterion: "the README says fixed", reason: "the test wants broken" };
    r.script([
      impl({ status: "TEST_CONFLICT", conflict, writes: { "notes.txt": lines(5) } }),
      impl({ writes: { "notes.txt": lines(6) } }),
      review({ quality: "fail" }),
      impl({ model: "opus", writes: { "notes.txt": lines(7) } }),
      review(),
    ]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    const code = await resumeRun({ ...r.opts({ gate: ["r the test is right", "a"] }) });
    expect(code, text(r)).toBe(0);
    const run = r.run();
    expect(run.tasks[0]?.humanAnswers).toEqual(["the test is right"]);
    expect(run.tasks[0]?.lastFeedback ?? "").not.toContain("FROM THE HUMAN");
    const prompts = r.logged().map((c) => c.prompt ?? "");
    expect(prompts[2]).toContain("FROM THE HUMAN: the test is right");
    // Call 5 is the attempt after the review blocked: the review feedback replaced lastFeedback, the answer stays.
    expect(prompts[4]).toContain("The review blocks");
    expect(prompts[4]).toContain("FROM THE HUMAN: the test is right");
  });

  it("v04 AC-91: every answer of a task goes to every later attempt, oldest first", async () => {
    const r = quickRepo({ test: "test ! -f bad.txt" });
    await toAttemptsStop(r, [impl({ writes: { "bad.txt": "z\n" }, model: "opus" }), impl({ deletes: ["bad.txt"], model: "opus" })]);
    expect(await resumeRun({ ...r.opts({ gate: ["r first hint"] }) })).toBe(3);
    expect(r.run().tasks[0]?.humanAnswers).toEqual(["first hint"]);
    expect(await resumeRun({ ...r.opts({ gate: ["r second hint", "a"] }) }), text(r)).toBe(0);
    expect(r.run().tasks[0]?.humanAnswers).toEqual(["first hint", "second hint"]);
    const last = lastImplementPrompt(r);
    expect(last.indexOf("FROM THE HUMAN: first hint")).toBeGreaterThan(-1);
    expect(last.indexOf("FROM THE HUMAN: second hint")).toBeGreaterThan(last.indexOf("FROM THE HUMAN: first hint"));
  });

  it("v04 AC-92: a plain r at gate:limit stores no answer; r with text stores it", async () => {
    const r = quickRepo({ test: "test ! -f bad.txt" });
    await toAttemptsStop(r, [impl({ deletes: ["bad.txt"], model: "opus" })]);
    expect(await resumeRun({ ...r.opts({ gate: ["r", "a"] }) }), text(r)).toBe(0);
    expect(r.run().tasks[0]?.humanAnswers ?? []).toEqual([]);
    // cycle1 AC-9: the limit is run.attempts (2); r at gate:limit still counts a third attempt above it.
    expect(r.run().tasks[0]?.attempts).toBe(3);
    expect(lastImplementPrompt(r)).not.toContain("FROM THE HUMAN");

    const r2 = quickRepo({ test: "test ! -f bad.txt" });
    await toAttemptsStop(r2, [impl({ deletes: ["bad.txt"], model: "opus" })]);
    expect(await resumeRun({ ...r2.opts({ gate: ["r remove bad.txt", "a"] }) }), text(r2)).toBe(0);
    const g = r2.run().gates.find((x) => x.gate === "gate:limit");
    expect(g).toMatchObject({ decision: "retry", comment: "remove bad.txt" });
    expect(r2.run().tasks[0]?.attempts).toBe(3);
    expect(lastImplementPrompt(r2)).toContain("FROM THE HUMAN: remove bad.txt");
  });

  it("v04 AC-95: the gate card lists v for attempts, blocked and review-loop, and for no other reason", async () => {
    for (const reason of ["attempts", "blocked", "review-loop"]) {
      expect(limitAnswers(reason, ROUTING).map((a) => a.key)).toEqual(["r", "v", "c"]);
    }
    for (const reason of ["fuse", "decision", "test-conflict", "tests-changed", "refused-command"]) {
      expect(limitAnswers(reason, ROUTING).map((a) => a.key)).not.toContain("v");
    }
    const r = repo({ test: "test ! -f bad.txt" });
    await toAttemptsStop(r);
    expect(text(r)).toMatch(/fixed \(v\) — I fixed it by hand/);
  });

  it("v04 AC-93: v after a hand commit goes on to the commit and gate:accept with no implement call and no attempt counted", async () => {
    const r = quickRepo({ test: "test ! -f bad.txt" });
    await toAttemptsStop(r);
    const calls = r.logged().length;
    rmSync(join(r.dir, "bad.txt"));
    writeFileSync(join(r.dir, "README.md"), "# demo\nfixed by hand\n");
    git(r.dir, "add", "README.md");
    git(r.dir, "commit", "-q", "-m", "fix: by hand");
    const code = await resumeRun({ ...r.opts({ gate: ["v", "a"] }) });
    expect(code, text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("finished");
    expect(r.logged().length).toBe(calls);
    expect(run.tasks[0]?.attempts).toBe(2);
    expect(run.tasks[0]?.commit).toBe(sh(r.dir, "rev-parse", "HEAD"));
    expect(run.gates.find((g) => g.decision === "fixed")).toMatchObject({ gate: "gate:limit", reason: "attempts" });
    expect(run.handFix).toBeUndefined();
  });

  it("v04 AC-93: v after a change in the working tree is committed by the driver", async () => {
    const r = quickRepo({ test: "test ! -f bad.txt" });
    await toAttemptsStop(r);
    rmSync(join(r.dir, "bad.txt"));
    writeFileSync(join(r.dir, "README.md"), "# demo\nfixed by hand\n");
    expect(await resumeRun({ ...r.opts({ gate: ["v", "a"] }) }), text(r)).toBe(0);
    expect(r.logged().length).toBe(3);
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe("fix(task): fix the README line");
    expect(sh(r.dir, "show", "HEAD:README.md")).toBe("# demo\nfixed by hand");
  });

  it("v04 AC-94: v with red checks stops at gate:limit again with the check output; no attempt is counted", async () => {
    const r = repo({ test: "test ! -f bad.txt" });
    await toAttemptsStop(r);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["v"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run).toMatchObject({ next: "gate:limit", limitReason: "attempts", returnTo: "implement:task-1" });
    expect(run.tasks[0]?.attempts).toBe(2);
    expect(r.logged().length).toBe(3);
    expect(text(r)).toContain("test ! -f bad.txt");
    expect(run.handFix).toBeUndefined();
  });

  it("v04 AC-95: v is refused where the card does not list it", async () => {
    const r = repo();
    r.script([impl({ status: "TEST_CONFLICT", conflict: { test: "t:x", criterion: "c", reason: "y" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["v"] }) })).toBe(3);
    expect(r.run().gates.some((g) => g.decision === "fixed")).toBe(false);
    expect(r.run().next).toBe("gate:limit");
  });

  it("Q1: cancel, a plain retry and a retry with a comment at an attempts stop record the reason", async () => {
    for (const [answer, decision] of [["c", "cancel"], ["r", "retry"], ["r look again", "retry"]] as const) {
      const r = repo({ test: "test ! -f bad.txt" });
      await toAttemptsStop(r, [impl({ writes: { "bad.txt": "z\n" }, model: "opus" })]);
      await resumeRun({ ...r.opts({ gate: [answer] }) });
      const g = r.run().gates.filter((x) => x.gate === "gate:limit");
      expect(g[0], answer).toMatchObject({ decision, reason: "attempts" });
      cleanupProjects();
    }
  });

  it("Q1: v at a review-loop stop and raise at a fuse stop record the reason", async () => {
    const r = repo({ run: { smallReviewLines: 1 } });
    r.script([impl({ writes: { "notes.txt": lines(4) } }), review({ verifyProves: false }), impl({ model: "opus" }), review({ quality: "fail" })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(r.run().limitReason).toBe("review-loop");
    await resumeRun({ ...r.opts({ gate: ["v"] }) });
    expect(r.run().gates.find((g) => g.gate === "gate:limit")).toMatchObject({ decision: "fixed", reason: "review-loop" });

    const f = repo({ run: { smallReviewLines: 1, fuse: { calls: 1 } } });
    f.script([impl({ writes: { "notes.txt": lines(4) } }), review()]);
    expect(await startRun({ ...f.opts(), mode: "task", description: DESC })).toBe(3);
    await resumeRun({ ...f.opts({ gate: ["f 3", "a"] }) });
    expect(f.run().gates.find((g) => g.gate === "gate:limit")).toMatchObject({ decision: "raise", reason: "fuse" });
  });
});

describe("Q1: a run file written by 0.6.0", () => {
  it("v04 AC-91: a task without humanAnswers and a run without handFix load", () => {
    const dir = mkdtempSync(join(tmpdir(), "agent-stack-q1-"));
    try {
      const id = "r-20261130-000012";
      const old = {
        id,
        description: "d",
        mode: "quick",
        specFlow: "merge",
        specApproved: null,
        status: "waiting",
        next: "gate:limit",
        returnTo: "implement:Q1",
        limitReason: "attempts",
        proposal: null,
        stage: null,
        stagePrefill: null,
        size: null,
        branch: "main",
        baseCommit: null,
        tasks: [{ id: "Q1", taskBase: null, attempts: 2, blockingCount: null, lastFeedback: "x", checks: [], notes: [], allowedChanges: [], pendingChanges: [], commit: null }],
        createdBranches: [],
        gates: [],
        answers: [],
        humanDecisions: [],
        costUsd: 0,
        costUnknownCalls: 0,
        card: null,
        steps: [],
        estimateSec: null,
        calls: 0,
        fuse: { calls: 40 },
      };
      mkdirSync(runDir(dir, id), { recursive: true });
      writeFileSync(join(runDir(dir, id), "run.json"), JSON.stringify(old));
      const run = readRunStrict(dir, id);
      expect(run.tasks[0]?.humanAnswers ?? []).toEqual([]);
      expect(run.handFix).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
