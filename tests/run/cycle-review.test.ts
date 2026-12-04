/**
 * cycle1: the review depth picks the review model: sonnet for a small review, opus for a full one. The depth comes
 * from the diff at each review call. Spec: docs/specs/cycle1/SPEC.md, AC-5, AC-11, AC-12; A2, A3.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/engine/index.js";
import { impl, lines, makeFakeExecutable, repo, review, text, type Json, type LoggedCall, type Repo } from "./engine-fixture.js";
import { patchRun, plan, toPlanApprove, type PlanTask } from "./engine-task-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

/** One plan task T1 that makes src/hello.ts. */
const ONE: PlanTask[] = [{ id: "T1", ac: ["AC-1", "AC-2"], desc: "create the hello file", verify: "test -f src/hello.ts" }];

/** An implement call that writes `n` lines to src/hello.ts. */
const srcLines = (n: number, o: Parameters<typeof impl>[0] = {}): Json => impl({ writes: { "src/hello.ts": lines(n) }, ...o });

/** Task mode up to the plan gate, then approve and run the scripted calls; returns the exit code. */
async function taskRun(r: Repo, rest: Json[], gate: string[] = ["a", "a"]): Promise<number> {
  await toPlanApprove(r, [plan({ tasks: ONE }), ...rest]);
  return resumeRun({ ...r.opts({ gate }) });
}

const isReview = (c: LoggedCall): boolean => c.prompt.trimStart().startsWith("# Role: review");
const modelOf = (c: LoggedCall): string | undefined => c.argv[c.argv.indexOf("--model") + 1];
const reviewModels = (r: Repo): (string | undefined)[] => r.logged().filter(isReview).map(modelOf);

describe("cycle1: the review depth picks the review model", () => {
  it("cycle1 AC-5: a 30-line src change in task mode is reviewed with --model sonnet", async () => {
    const r = repo();
    expect(await taskRun(r, [srcLines(30), review({ model: "sonnet" })]), text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
    expect(reviewModels(r)).toEqual(["sonnet"]);
    for (const c of r.logged().filter(isReview)) expect(c.argv).not.toContain("--effort");
  });

  it("cycle1 AC-5: a 200-line change, or a 3-line change of an executable file, is reviewed with --model opus", async () => {
    const big = repo();
    expect(await taskRun(big, [srcLines(200), review({ model: "opus" })]), text(big)).toBe(0);
    expect(reviewModels(big)).toEqual(["opus"]);

    const exe = repo();
    const verify = "templates/claude/bin/verify";
    const writes = { [verify]: "#!/usr/bin/env bash\necho ok\nexit 0\n", "src/hello.ts": "" };
    expect(await taskRun(exe, [impl({ writes, exec: `chmod 755 ${verify}` }), review({ model: "opus" })]), text(exe)).toBe(0);
    expect(reviewModels(exe)).toEqual(["opus"]);
    for (const c of [...big.logged(), ...exe.logged()].filter(isReview)) expect(c.argv).not.toContain("--effort");
  });

  it("cycle1 AC-5: a blocking small review counts an attempt; the next review decides its depth again", async () => {
    const r = repo();
    const code = await taskRun(r, [
      srcLines(30),
      review({ model: "sonnet", quality: "fail" }),
      srcLines(200, { model: "opus" }),
      review({ model: "opus" }),
    ]);
    expect(code, text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("finished");
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(2);
    expect(reviewModels(r)).toEqual(["sonnet", "opus"]);
  });

  it("cycle1 AC-11: fuse calls reached before a small review stops at gate:limit fuse with returnTo review:T1", async () => {
    // scout, clarify, spec, plan and implement use the 5 calls, so the fuse is reached before the review call.
    for (const [n, model] of [
      [30, "sonnet"],
      [200, "opus"],
    ] as const) {
      const r = repo({ run: { fuse: { calls: 5 } } });
      expect(await taskRun(r, [srcLines(n), review({ model })], ["a"]), text(r)).toBe(3);
      expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "fuse", returnTo: "review:T1" });
      expect(r.logged().filter(isReview)).toEqual([]);

      expect(await resumeRun({ ...r.opts({ gate: ["f 10", "a"] }) }), text(r)).toBe(0);
      expect(r.run().status).toBe("finished");
      expect(reviewModels(r), `${n} lines`).toEqual([model]);
    }
  });

  it("cycle1 AC-12: a run file waiting at review:T1 resumes with a small or full review by the diff", async () => {
    for (const [n, model] of [
      [30, "sonnet"],
      [200, "opus"],
    ] as const) {
      const r = repo({ run: { fuse: { calls: 5 } } });
      expect(await taskRun(r, [srcLines(n), review({ model })], ["a"]), text(r)).toBe(3);
      // The run file as a kill during the review call leaves it: running, next review:T1.
      patchRun(r, { status: "running", next: "review:T1", limitReason: null, returnTo: null, fuse: { calls: 40 } });
      expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
      expect(r.run().status).toBe("finished");
      expect(reviewModels(r), `${n} lines`).toEqual([model]);
    }
  });
});
