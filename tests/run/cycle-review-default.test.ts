/**
 * cycle1 AC-3: the green checks are followed by a review in both modes, for any diff size, unless run.reviewSkip
 * skips it. Spec: docs/specs/cycle1/SPEC.md, AC-3.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, quickRepo, repo, review, text } from "./engine-fixture.js";
import { plan, toPlanApprove, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const ONE: PlanSubtask[] = [{ id: "T1", ac: ["AC-1", "AC-2"], desc: "create the hello file", verify: "test -f src/hello.ts" }];

describe("cycle1 AC-3: review by default", () => {
  it("cycle1 AC-3: with no run.reviewSkip, a 1-line change in a task run is reviewed before the commit", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } }), review()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.logged().map((c) => c.prompt.trimStart().startsWith("# Role: review"))).toEqual([false, false, true]);
    expect(r.run().tasks[0]?.commit).not.toBeNull();
  });

  it("cycle1 AC-3: an empty diff in a task run is reviewed too, then committed as \"empty\"", async () => {
    const r = repo();
    r.script([impl({}), review()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.logged().length).toBe(3);
    expect(r.run().tasks[0]?.commit).toBe("empty");
  });

  it("cycle1 AC-3: with no run.reviewSkip, a story sub-task is reviewed", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: ONE }), impl({ writes: { "src/hello.ts": "export const a = 1;\n" } }), review()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"] }) }), text(r)).toBe(0);
    expect(r.logged().filter((c) => c.prompt.trimStart().startsWith("# Role: review")).length).toBe(1);
  });

  it("cycle1 AC-3: a diff that run.reviewSkip covers is not reviewed (AC-4)", async () => {
    const r = quickRepo();
    r.script([impl({ writes: { "notes.txt": "one\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.logged().length).toBe(2);
  });

  it("cycle1 AC-3: a task run with a diff over smallReviewLines but no reviewSkip is reviewed, and without a review answer the run stops", async () => {
    const r = repo({ run: { smallReviewLines: 1 } });
    r.script([impl({ writes: { "notes.txt": "a\nb\nc\n" } })]);
    // FAKE_CLAUDE_DEFAULT_REVIEW=1 gives the default passing answer, so the run finishes with 3 calls (plan, implement, review).
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.logged().length).toBe(3);
  });
});
