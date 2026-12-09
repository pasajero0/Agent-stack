import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import { invalidLimitText, limitAnswers } from "../../src/run/engine/gates/limit-card.js";
import type { Routing } from "../../src/run/routing.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { patchRun, plan, toPlanApprove, twoTasksDone, TWO_TASKS, type PlanSubtask } from "./engine-story-fixture.js";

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

const keys = (reason: string, mode: "story" | "task", task: string | null): string[] =>
  limitAnswers(reason, ROUTING, { mode, task }).map((a) => a.key);

describe("defer1: d and e on the gate:limit card", () => {
  it("defer1 AC-7: d and e are listed for attempts, blocked and review-loop, in story mode, for a plan task", () => {
    for (const reason of ["attempts", "blocked", "review-loop"]) {
      expect(keys(reason, "story", "T2")).toEqual(["r", "v", "d", "e", "c"]);
    }
  });

  it("defer1 AC-7: the labels of d and e", () => {
    const a = limitAnswers("attempts", ROUTING, { mode: "story", task: "T1" });
    expect(a.find((x) => x.key === "d")).toMatchObject({ follows: "text", label: "defer this task (its work is saved as a patch and reset; the next task starts)" });
    expect(a.find((x) => x.key === "e")).toMatchObject({ follows: "text", label: "replace this task's verify (the checks run again; no attempt is counted)" });
  });

  it("defer1 AC-7: d and e are not listed for other reasons, in task mode, for Q1 or for F<k>", () => {
    for (const reason of ["fuse", "decision", "test-conflict", "tests-changed", "refused-command"]) {
      expect(keys(reason, "story", "T2")).not.toContain("d");
      expect(keys(reason, "story", "T2")).not.toContain("e");
    }
    expect(keys("attempts", "task", "task-1")).toEqual(["r", "v", "c"]);
    expect(keys("attempts", "task", "T2")).toEqual(["r", "v", "c"]);
    expect(keys("attempts", "story", "task-1")).toEqual(["r", "v", "c"]);
    expect(keys("attempts", "story", "fix-1")).toEqual(["r", "v", "c"]);
    expect(limitAnswers("attempts", ROUTING).map((a) => a.key)).toEqual(["r", "v", "c"]);
  });

  it("defer1 AC-8: the invalid-answer text names d and e where they apply, and stays as today elsewhere", () => {
    const scope = { mode: "story" as const, task: "T2" };
    expect(invalidLimitText("attempts", scope)).toBe("Answer r (retry, text may follow), v (fixed by hand), d <reason> (defer), e <command> (new verify) or c (cancel).");
    expect(invalidLimitText("attempts", { mode: "story", task: "fix-1" })).toBe("Answer r (retry, text may follow), v (fixed by hand) or c (cancel).");
    expect(invalidLimitText("attempts", { mode: "task", task: "task-1" })).toBe("Answer r (retry, text may follow), v (fixed by hand) or c (cancel).");
    expect(invalidLimitText("decision", scope)).toBe("Answer r and your answer, or c (cancel).");
  });

  it("defer1 AC-8: d and e in task mode are refused: nothing is written, the gate keeps waiting", async () => {
    const r = repo({ test: "test ! -f bad.txt" });
    r.script([impl({ writes: { "bad.txt": "x\n" } }), impl({ writes: { "bad.txt": "y\n" }, model: "opus" })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    const before = r.run();
    expect(await resumeRun({ ...r.opts({ gate: ["d too hard", "e true"] }) })).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.gates).toEqual(before.gates);
    expect(run.tasks[0]).toEqual(before.tasks[0]);
    expect(text(r)).toContain("Answer r (retry, text may follow), v (fixed by hand) or c (cancel).");
  });
});

/** A verify longer than the card's cut length (100 chars), so the test sees that it is kept whole. */
const LONG_VERIFY = `test -f hello.txt && test -n "${"x".repeat(120)}"`;
const PLAN: PlanSubtask[] = [{ id: "T1", ac: ["AC-1"], desc: "create the hello file", verify: LONG_VERIFY }, TWO_TASKS[1] as PlanSubtask];
const D_LABEL = "defer (d) <text> — defer this task (its work is saved as a patch and reset; the next task starts)";
const E_LABEL = "edit (e) <text> — replace this task's verify (the checks run again; no attempt is counted)";
const NEW_INVALID = "Answer r (retry, text may follow), v (fixed by hand), d <reason> (defer), e <command> (new verify) or c (cancel).";
const OLD_INVALID = "Answer r (retry, text may follow), v (fixed by hand) or c (cancel).";
const REFUSED = "The gate keeps waiting; nothing was applied.";

/** A story run whose plan task T1 reports BLOCKED: it stops at gate:limit (blocked) before T1's implement. */
async function toBlockedT1(r: Repo): Promise<void> {
  await toPlanApprove(r, [plan({ tasks: PLAN }), impl({ status: "BLOCKED", report: "the key is missing" })]);
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T1" });
}

/** A d or e answer under --resume --answer is refused: exit 1, the given text, nothing written. */
async function expectRefused(r: Repo, answer: string, why: string): Promise<void> {
  const before = r.run();
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts(), answers: [answer] }), text(r)).toBe(1);
  expect(text(r)).toContain(`${why} ${REFUSED}`);
  const run = r.run();
  expect(run.next).toBe("gate:limit");
  expect(run.limitReason).toBe(before.limitReason);
  expect(run.gates).toEqual(before.gates);
  expect(run.tasks).toEqual(before.tasks);
}

describe("defer1: the gate:limit card of a story run", () => {
  it("defer1 AC-7: a stopped plan task's card lists d and e, and shows its verify from subtasks.json whole", async () => {
    const r = repo();
    await toBlockedT1(r);
    const out = text(r);
    expect(out).toContain(D_LABEL);
    expect(out).toContain(E_LABEL);
    expect(out).toContain(`  T1 verify: ${LONG_VERIFY}\n`);
    expect(out).not.toContain("verify replaced");
  });

  it("defer1 AC-7: the card shows one line per verifyChanges entry, oldest first", async () => {
    const r = repo();
    await toBlockedT1(r);
    const run = r.run();
    const changes = [
      { from: "test -f a.txt", to: "test -f b.txt", at: "2026-11-30T10:00:00Z" },
      { from: "test -f b.txt", to: LONG_VERIFY, at: "2026-11-30T11:00:00Z" },
    ];
    patchRun(r, { tasks: run.tasks.map((t) => (t.id === "T1" ? { ...t, verifyChanges: changes } : t)) });
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    const out = text(r);
    const first = out.indexOf("  verify replaced 2026-11-30T10:00:00Z: test -f a.txt → test -f b.txt\n");
    const second = out.indexOf(`  verify replaced 2026-11-30T11:00:00Z: test -f b.txt → ${LONG_VERIFY}\n`);
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
  });

  it("defer1 AC-8: at a terminal an unknown answer for a plan task names d and e, and the gate keeps waiting", async () => {
    const r = repo();
    await toBlockedT1(r);
    const before = r.run();
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["x"] }) }), text(r)).toBe(3);
    expect(text(r)).toContain(NEW_INVALID);
    expect(r.run().gates).toEqual(before.gates);
    expect(r.run().next).toBe("gate:limit");
    expect(await resumeRun({ ...r.opts(), answers: ["x"] })).toBe(1);
    expect(text(r)).toContain(`${NEW_INVALID} ${REFUSED}`);
  });

  it("defer1 AC-8: d and e for a fix task F<k> are not listed and are refused with today's text", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), ...twoTasksDone(), impl({ status: "BLOCKED", report: "stuck" })]);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["a", "r", "greet the world"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:fix-1" });
    expect(text(r)).not.toContain(D_LABEL);
    expect(text(r)).not.toContain(E_LABEL);
    expect(text(r)).not.toContain("fix-1 verify:");
    await expectRefused(r, "d too hard", OLD_INVALID);
    await expectRefused(r, "e true", OLD_INVALID);
  });

  it("defer1 AC-8: d and e at another reason of a plan task (test-conflict) are not listed and are refused", async () => {
    const r = repo();
    const conflict = { test: "tests/hello.test.ts:has hello", criterion: "AC-1", reason: "the test wants bye" };
    await toPlanApprove(r, [plan({ tasks: PLAN }), impl({ status: "TEST_CONFLICT", conflict })]);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "test-conflict", returnTo: "implement:T1" });
    expect(text(r)).not.toContain(D_LABEL);
    expect(text(r)).not.toContain("T1 verify:");
    await expectRefused(r, "d too hard", "Answer r and your answer, or c (cancel).");
    await expectRefused(r, "e true", "Answer r and your answer, or c (cancel).");
  });

  it("defer1 AC-8: d and e for Q1 in a task run under --answer are refused with today's text", async () => {
    const r = repo({ test: "test ! -f bad.txt" });
    r.script([impl({ writes: { "bad.txt": "x\n" } }), impl({ writes: { "bad.txt": "y\n" }, model: "opus" })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(text(r)).not.toContain(D_LABEL);
    expect(text(r)).not.toContain("task-1 verify:");
    await expectRefused(r, "d too hard", OLD_INVALID);
    await expectRefused(r, "e true", OLD_INVALID);
  });
});
