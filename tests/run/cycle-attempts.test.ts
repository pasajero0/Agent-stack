/**
 * cycle1: one attempts limit from gates.json (`run.attempts`) for both modes. Spec: docs/specs/cycle1/SPEC.md,
 * AC-9, AC-12.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { runDir } from "../../src/run/core/run-file/store.js";
import { DESC, impl, makeFakeExecutable, quickRepo, repo, sh, text, type Repo } from "./engine-fixture.js";
import { mergeSpec, plan, toSpecMerge } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

/** The `run` object of the repo's gates.json. */
function runSettings(r: Repo): Record<string, unknown> {
  const g: unknown = JSON.parse(readFileSync(join(r.dir, ".claude/gates.json"), "utf8"));
  if (typeof g !== "object" || g === null || !("run" in g)) return {};
  const run: unknown = g.run;
  return typeof run === "object" && run !== null ? { ...run } : {};
}

/** A story run whose T1 is red twice: plan approved, then two implement calls that never make hello.txt. */
async function taskTwoRed(r: Repo): Promise<number> {
  await toSpecMerge(r, [plan(), impl({ writes: { "wrong.txt": "1\n" } }), impl({ writes: { "wrong.txt": "2\n" }, model: "opus" })]);
  mergeSpec(r);
  return resumeRun({ ...r.opts({ gate: ["a"] }) });
}

describe("cycle1: one attempts limit", () => {
  it("cycle1 AC-9: a sub-task in story mode with two red checks stops at gate:limit attempts; the card says attempts 2 of 2", async () => {
    const r = repo();
    expect(await taskTwoRed(r), text(r)).toBe(3);
    const run = r.run();
    expect(run).toMatchObject({ next: "gate:limit", limitReason: "attempts", returnTo: "implement:T1" });
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(2);
    expect(text(r)).toContain("T1: attempts 2 of 2");
  });

  it("cycle1 AC-9: run.attempts 3 in gates.json gives a third attempt in a task run", async () => {
    const r = quickRepo({ test: "test ! -f bad.txt", run: { attempts: 3 } });
    r.script([
      impl({ writes: { "bad.txt": "x\n" } }),
      impl({ writes: { "bad.txt": "y\n" }, model: "opus" }),
      impl({ deletes: ["bad.txt"], writes: { "README.md": "# demo\nfixed\n" }, model: "opus" }),
    ]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("finished");
    expect(run.tasks[0]?.attempts).toBe(3);
    expect(r.logged().length).toBe(4);
  });

  it("cycle1 AC-12: a 0.6.8 run file with a task at attempts 3 stops at gate:limit attempts at its next failure and the card says attempts 3 of 2", async () => {
    const r = repo({ test: "test ! -f bad.txt" });
    expect(runSettings(r)).not.toHaveProperty("attempts");
    writeFileSync(join(r.dir, "bad.txt"), "x\n");
    const id = "r-20261201-000012";
    // A run file as 0.6.8 wrote it: killed during the checks of Q1, after a third attempt (0.6.8 allowed 3 in story mode).
    const old = {
      id,
      description: DESC,
      // Old words: a run file without names says quick for one change.
      mode: "quick",
      specFlow: "merge",
      specApproved: null,
      status: "running",
      next: "checks:Q1",
      returnTo: null,
      limitReason: null,
      proposal: null,
      stage: null,
      stagePrefill: null,
      size: null,
      branch: "main",
      baseCommit: null,
      tasks: [
        { id: "Q1", taskBase: sh(r.dir, "rev-parse", "HEAD"), attempts: 3, blockingCount: null, lastFeedback: "x", checks: [], notes: [], allowedChanges: [], pendingChanges: [], commit: null },
      ],
      createdBranches: [],
      gates: [],
      answers: [],
      humanDecisions: [],
      costUsd: 0,
      costUnknownCalls: 0,
      card: null,
      steps: [],
      estimateSec: null,
      calls: 3,
      fuse: { calls: 40 },
    };
    mkdirSync(runDir(r.dir, id), { recursive: true });
    writeFileSync(join(runDir(r.dir, id), "run.json"), JSON.stringify(old));
    expect(await resumeRun({ ...r.opts(), id }), text(r)).toBe(3);
    const run = r.run();
    expect(run).toMatchObject({ next: "gate:limit", limitReason: "attempts", returnTo: "implement:Q1" });
    expect(run.tasks[0]?.attempts).toBe(3);
    expect(r.logged().length).toBe(0);
    expect(text(r)).toContain("Q1: attempts 3 of 2");
  });

  it("cycle1 AC-12: a gates.json without run.attempts allows 2 attempts", async () => {
    const r = repo({ run: { smallReviewLines: 120 } });
    expect(runSettings(r)).not.toHaveProperty("attempts");
    expect(await taskTwoRed(r), text(r)).toBe(3);
    const run = r.run();
    expect(run).toMatchObject({ next: "gate:limit", limitReason: "attempts" });
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(2);
    expect(r.logged().filter((c) => /implement/i.test(c.prompt.split("\n").find((l) => l.trim() !== "") ?? "")).length).toBe(2);
    expect(text(r)).toContain("T1: attempts 2 of 2");
  });
});
