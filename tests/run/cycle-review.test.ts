/**
 * cycle1: both review depths run on opus (the Owner decided so on 04/12). The depth comes from the diff at each
 * review call, and the run file records it on the task. Spec: docs/specs/cycle1/SPEC.md, AC-5, AC-11, AC-12; A2, A3.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/flows/runner/index.js";
import { runDir } from "../../src/run/core/run-file/store.js";
import { impl, lines, makeFakeExecutable, repo, review, text, type Json, type LoggedCall, type Repo } from "./engine-fixture.js";
import { patchRun, plan, toPlanApprove, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

/** One plan task T1 that makes src/hello.ts. */
const ONE: PlanSubtask[] = [{ id: "T1", ac: ["AC-1", "AC-2"], desc: "create the hello file", verify: "test -f src/hello.ts" }];

/** An implement call that writes `n` lines to src/hello.ts. */
const srcLines = (n: number, o: Parameters<typeof impl>[0] = {}): Json => impl({ writes: { "src/hello.ts": lines(n) }, ...o });

/** Story mode up to the plan gate, then approve and run the scripted calls; returns the exit code. */
async function taskRun(r: Repo, rest: Json[], gate: string[] = ["a", "a"]): Promise<number> {
  await toPlanApprove(r, [plan({ tasks: ONE }), ...rest]);
  return resumeRun({ ...r.opts({ gate }) });
}

const isReview = (c: LoggedCall): boolean => c.prompt.trimStart().startsWith("# Role: review");
const modelOf = (c: LoggedCall): string | undefined => c.argv[c.argv.indexOf("--model") + 1];
const reviewModels = (r: Repo): (string | undefined)[] => r.logged().filter(isReview).map(modelOf);
/** The review depth the run file records for T1. */
const depthOf = (r: Repo): string | undefined => r.run().tasks.find((t) => t.id === "T1")?.reviewDepth;

describe("Q1: verifyProves is ignored for a task with no criteria", () => {
  /** T1 lists no criteria; T2 covers the spec's two. */
  const NONE_THEN_ALL: PlanSubtask[] = [
    { id: "T1", ac: [], desc: "create the hello file", verify: "test -f src/hello.ts" },
    { id: "T2", ac: ["AC-1", "AC-2"], desc: "create the two file", verify: "test -f src/two.ts" },
  ];
  const two = (o: Parameters<typeof impl>[0] = {}): Json => impl({ writes: { "src/two.ts": lines(3) }, ...o });

  it("Q1: a review whose only blocking item is verifyProves false passes a task with no criteria", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: NONE_THEN_ALL }), srcLines(30), review({ model: "opus", verifyProves: false }), two(), review({ model: "opus" })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"] }) }), text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("finished");
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(1);
    expect(reviewModels(r)).toEqual(["opus", "opus"]);
  });

  it("Q1: the same review blocks a task with criteria and lists verifyProves in the feedback", async () => {
    const r = repo();
    const code = await taskRun(r, [srcLines(30), review({ model: "opus", verifyProves: false }), srcLines(31, { model: "opus" }), review({ model: "opus" })]);
    expect(code, text(r)).toBe(0);
    const run = r.run();
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(2);
    expect(r.logged().some((c) => c.prompt.includes("verify does not prove the task's criteria"))).toBe(true);
  });

  it("Q1: with no criteria a critical finding still blocks and verifyProves is not listed", async () => {
    const r = repo();
    await toPlanApprove(r, [
      plan({ tasks: NONE_THEN_ALL }),
      srcLines(30),
      review({ model: "opus", verifyProves: false, quality: "fail" }),
      srcLines(31, { model: "opus" }),
      review({ model: "opus", verifyProves: false }),
      two(),
      review({ model: "opus" }),
    ]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"] }) }), text(r)).toBe(0);
    const feedback = r.logged().filter((c) => c.prompt.includes("The review blocks"));
    expect(feedback.length).toBeGreaterThan(0);
    for (const c of feedback) {
      expect(c.prompt).toContain("(count 1)");
      expect(c.prompt).not.toContain("verify does not prove");
    }
  });
});

describe("cycle1: both review depths use the opus model", () => {
  it("cycle1 AC-5: a 30-line src change in story mode gets a small review, recorded, with --model opus", async () => {
    const r = repo();
    expect(await taskRun(r, [srcLines(30), review({ model: "opus" })]), text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
    expect(reviewModels(r)).toEqual(["opus"]);
    expect(depthOf(r)).toBe("small");
    for (const c of r.logged().filter(isReview)) expect(c.argv).not.toContain("--effort");
  });

  it("cycle1 AC-5: a 200-line change, or a 3-line change of an executable file, gets a full review with --model opus", async () => {
    const big = repo();
    expect(await taskRun(big, [srcLines(200), review({ model: "opus" })]), text(big)).toBe(0);
    expect(reviewModels(big)).toEqual(["opus"]);
    expect(depthOf(big)).toBe("full");

    const exe = repo();
    const verify = "templates/claude/bin/verify";
    const writes = { [verify]: "#!/usr/bin/env bash\necho ok\nexit 0\n", "src/hello.ts": "" };
    expect(await taskRun(exe, [impl({ writes, exec: `chmod 755 ${verify}` }), review({ model: "opus" })]), text(exe)).toBe(0);
    expect(reviewModels(exe)).toEqual(["opus"]);
    expect(depthOf(exe)).toBe("full");
    for (const c of [...big.logged(), ...exe.logged()].filter(isReview)) expect(c.argv).not.toContain("--effort");
  });

  it("cycle1 AC-5: a blocking small review counts an attempt; the next review decides its depth again", async () => {
    const r = repo();
    const code = await taskRun(r, [
      srcLines(30),
      review({ model: "opus", quality: "fail" }),
      srcLines(200, { model: "opus" }),
      review({ model: "opus" }),
    ]);
    expect(code, text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("finished");
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(2);
    expect(reviewModels(r)).toEqual(["opus", "opus"]);
    expect(depthOf(r)).toBe("full");
  });

  it("cycle1 AC-11: fuse calls reached before a small review stops at gate:limit fuse with returnTo review:T1", async () => {
    // scout, clarify, spec, plan and implement use the 5 calls, so the fuse is reached before the review call.
    for (const [n, depth] of [
      [30, "small"],
      [200, "full"],
    ] as const) {
      const r = repo({ run: { fuse: { calls: 5 } } });
      expect(await taskRun(r, [srcLines(n), review({ model: "opus" })], ["a"]), text(r)).toBe(3);
      expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "fuse", returnTo: "review:T1" });
      expect(r.logged().filter(isReview)).toEqual([]);

      expect(await resumeRun({ ...r.opts({ gate: ["f 10", "a"] }) }), text(r)).toBe(0);
      expect(r.run().status).toBe("finished");
      expect(reviewModels(r), `${n} lines`).toEqual(["opus"]);
      expect(depthOf(r), `${n} lines`).toBe(depth);
    }
  });

  it("cycle1 AC-12: a run file waiting at review:T1 resumes with a small or full review by the diff", async () => {
    for (const [n, depth] of [
      [30, "small"],
      [200, "full"],
    ] as const) {
      const r = repo({ run: { fuse: { calls: 5 } } });
      expect(await taskRun(r, [srcLines(n), review({ model: "opus" })], ["a"]), text(r)).toBe(3);
      // The run file as a kill during the review call leaves it: running, next review:T1.
      patchRun(r, { status: "running", next: "review:T1", limitReason: null, returnTo: null, fuse: { calls: 40 } });
      expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
      expect(r.run().status).toBe("finished");
      expect(reviewModels(r), `${n} lines`).toEqual(["opus"]);
      expect(depthOf(r), `${n} lines`).toBe(depth);
    }
  });

  it("cycle1 AC-5: the run file keeps a recorded depth, loads without one, and refuses a bad one", async () => {
    const r = repo();
    expect(await taskRun(r, [srcLines(30), review({ model: "opus" })]), text(r)).toBe(0);
    const id = r.run().id;
    const file = join(runDir(r.dir, id), "run.json");
    const raw = JSON.parse(readFileSync(file, "utf8")) as { tasks: Record<string, unknown>[] };
    const withDepth = (v: unknown): void => {
      const tasks = raw.tasks.map((t) => {
        const { reviewDepth: _, ...rest } = t;
        return v === undefined ? rest : { ...rest, reviewDepth: v };
      });
      writeFileSync(file, JSON.stringify({ ...raw, tasks }));
    };
    withDepth("full");
    expect(depthOf(r)).toBe("full");
    withDepth(undefined);
    expect(depthOf(r)).toBeUndefined();
    for (const v of ["medium", "", 1, null]) {
      withDepth(v);
      expect(() => r.run(), JSON.stringify(v)).toThrow("run.json is malformed: tasks[0].reviewDepth");
    }
  });
});
