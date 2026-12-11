import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/flows/runner/index.js";
import { finishedText } from "../../src/run/flows/runner/end-texts.js";
import { impl, makeFakeExecutable, repo, review, text, type Json } from "./engine-fixture.js";
import { plan, toPlanApprove, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const THREE: PlanSubtask[] = [
  { id: "T1", ac: ["AC-1"], desc: "make a", verify: "test -f a.txt" },
  { id: "T2", ac: ["AC-1"], desc: "make b", verify: "test -f b.txt" },
  { id: "T3", ac: ["AC-2"], desc: "make c", verify: "test -f c.txt" },
];
const TWO: PlanSubtask[] = [THREE[0] as PlanSubtask, { ...(THREE[2] as PlanSubtask), id: "T2" }];

const done = (file: string): Json[] => [impl({ writes: { [file]: "x\n" }, subject: `Add ${file}` }), review()];
const blocked = (): Json => impl({ status: "BLOCKED", report: "stuck", writes: { "half.txt": "half\n" } });

describe("defer1: gate:accept with deferred tasks", () => {
  it("defer1 AC-2: one task of three deferred: the final check runs the other ids, the card shows the deferral", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: THREE }), ...done("a.txt"), blocked(), ...done("c.txt")]);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["a", "d needs the key", "a"] }) }), text(r)).toBe(0);
    const t = text(r);
    expect(t).toContain("Accept: B1 · 3 task(s), 1 deferred");
    expect(t).toMatch(/T2: deferred \(blocked\): needs the key; attempts \d+; patch \.claude\/tmp\/runs\/[^/\s]+\/deferred-T2\.patch/);
    expect(t).toContain("Final check: .claude/bin/verify T1 T3 (left out, deferred: T2) → 0");
    expect(t).toMatch(/with 2 commit\(s\); deferred: T2\. Nothing was pushed/);
  });

  it("defer1 AC-2: a deferred task with no changes says there is nothing to keep", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: THREE }), ...done("a.txt"), impl({ status: "BLOCKED", report: "stuck" }), ...done("c.txt")]);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["a", "d nothing yet", "a"] }) }), text(r)).toBe(0);
    expect(text(r)).toMatch(/T2: deferred \(blocked\): nothing yet; attempts \d+; no changes to keep/);
  });

  it("defer1 AC-2: with every task deferred the run still reaches gate:accept, with no final check", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: TWO }), blocked(), blocked()]);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["a", "d one", "d two"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    const t = text(r);
    expect(t).toContain("Accept: B1 · 2 task(s), 2 deferred");
    expect(t).toContain("Final check: none (every task is deferred)");
    expect(t).not.toContain("final verify");
    expect(t).toMatch(/T1: deferred \(blocked\): one;/);
    expect(t).toMatch(/T2: deferred \(blocked\): two;/);
  });

  it("defer1 AC-2: a gate:accept reject makes F1, which runs the same verify as the final check", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: THREE }), ...done("a.txt"), blocked(), ...done("c.txt"), impl({ model: "sonnet", writes: { "d.txt": "x\n" }, subject: "Add d" }), review()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "d later", "r", "add d", "a"] }) }), text(r)).toBe(0);
    const f1 = r.run().tasks.find((x) => x.id === "fix-1");
    expect(f1?.checks[0]?.cmd).toBe(".claude/bin/verify T1 T3");
    expect(text(r).match(/Final check:/g)?.length).toBe(1);
  });

  it("defer1 AC-2: with no deferred task, finishedText and the final check line stay as they were", () => {
    const run = { id: "r1", branch: "b", tasks: [{ id: "T1", commit: "a".repeat(40) }] } as unknown as Parameters<typeof finishedText>[0];
    expect(finishedText(run)).toBe("Run r1 finished on b with 1 commit(s). Nothing was pushed: push and merge are yours.");
  });
});
