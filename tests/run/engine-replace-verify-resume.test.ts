/**
 * defer1: `e <command>` at gate:limit, resume and repeat. A driver killed after the run file write is finished on
 * --resume: subtasks.json is written first, the checks run with no implement call (AC-13). A second `e` adds a second
 * entry, in order; the card shows both; the review prompt says a human replaced the verify (AC-3).
 * Spec: docs/specs/defer1/SPEC.md, Contract "Replace verify".
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/flows/runner/index.js";
import { taskNext } from "../../src/run/core/rules/transitions.js";
import { impl, makeFakeExecutable, repo, review, text, type Json, type Repo } from "./engine-fixture.js";
import { patchRun, plan, TASKS_PATH, toPlanApprove, TWO_TASKS } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const STUCK = "test -f nothere.txt";
const MID = "test -f still-not-there.txt";
const GOOD = "test -f hello.txt";

const T2_DONE = (): Json[] => [impl({ writes: { "bye.txt": "bye\n" }, subject: "Add the bye file" }), review()];

const t1 = (r: Repo) => {
  const t = r.run().tasks.find((x) => x.id === "T1");
  if (!t) throw new Error("no T1");
  return t;
};

const planVerify = (r: Repo, id = "T1"): unknown => {
  const raw: unknown = JSON.parse(readFileSync(join(r.dir, TASKS_PATH), "utf8"));
  const tasks = typeof raw === "object" && raw !== null && "tasks" in raw && Array.isArray(raw.tasks) ? raw.tasks : [];
  const found: unknown = tasks.find((t: unknown) => typeof t === "object" && t !== null && "id" in t && t.id === id);
  return typeof found === "object" && found !== null && "verify" in found ? found.verify : undefined;
};

/** The run waits at gate:limit (blocked) before implement:T1; 5 calls so far. */
async function toStuckT1(r: Repo, after: Json[] = []): Promise<void> {
  const tasks = [{ ...TWO_TASKS[0]!, verify: STUCK }, TWO_TASKS[1]!];
  await toPlanApprove(r, [plan({ tasks }), impl({ status: "BLOCKED", report: "the verify cannot pass", writes: { "hello.txt": "hello\n" } }), ...after]);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked" });
  expect(r.logged().length).toBe(5);
  r.out.length = 0;
}

describe("defer1: e resume and repeat", () => {
  it("defer1 AC-13: a kill after the run file write, then --resume, writes subtasks.json and runs the checks with no implement call", async () => {
    const r = repo();
    await toStuckT1(r, [review(), ...T2_DONE()]);
    // The state a kill leaves: the run file holds the gate record, the change and the route; subtasks.json is old.
    const run = r.run();
    patchRun(r, {
      next: taskNext("checks", "T1"),
      handFix: "blocked",
      returnTo: taskNext("checks", "T1"),
      gates: [...run.gates, { gate: "gate:limit", at: new Date().toISOString(), decision: "replace-verify", comment: GOOD, reason: "blocked" }],
      tasks: run.tasks.map((t) => (t.id === "T1" ? { ...t, verifyChanges: [{ from: STUCK, to: GOOD, at: new Date().toISOString() }] } : t)),
    });
    expect(planVerify(r)).toBe(STUCK);
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(planVerify(r)).toBe(GOOD);
    expect(r.run().next).toBe("gate:accept");
    expect(t1(r).commit).toMatch(/^[0-9a-f]{40}$/);
    expect(t1(r).attempts).toBe(1);
    // Review of T1, implement and review of T2: no implement call for T1.
    expect(r.logged().length).toBe(8);
    expect(t1(r).verifyChanges).toHaveLength(1);
    // T1's replace-verify record is the newest gate record when T2's checks run; T2's verify does not change.
    expect(planVerify(r, "T2")).toBe(TWO_TASKS[1]!.verify);
  });

  it("defer1 AC-3: two e answers give two entries in order, and the card shows both lines", async () => {
    const r = repo();
    await toStuckT1(r);
    expect(await resumeRun({ ...r.opts({ gate: [`e ${MID}`] }) }), text(r)).toBe(3);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: [`e ${MID} && test -f hello.txt`] }) }), text(r)).toBe(3);
    expect(t1(r).verifyChanges?.map((c) => [c.from, c.to])).toEqual([
      [STUCK, MID],
      [MID, `${MID} && test -f hello.txt`],
    ]);
    expect(text(r)).toContain(`verify replaced`);
    expect(text(r)).toContain(`${STUCK} → ${MID}`);
    expect(text(r)).toContain(`${MID} → ${MID} && test -f hello.txt`);
  });

  it("defer1 AC-3: the review prompt says a human replaced the verify, one line per change, oldest first", async () => {
    const r = repo();
    await toStuckT1(r, [review(), ...T2_DONE()]);
    expect(await resumeRun({ ...r.opts({ gate: [`e ${MID}`] }) }), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: [`e ${GOOD}`] }) }), text(r)).toBe(3);
    const prompt = r.logged()[5]?.prompt ?? "";
    const one = `A human replaced this task's verify at gate:limit: \`${STUCK}\` → \`${MID}\`.`;
    const two = `A human replaced this task's verify at gate:limit: \`${MID}\` → \`${GOOD}\`.`;
    expect(prompt).toContain(one);
    expect(prompt).toContain(two);
    expect(prompt.indexOf(one)).toBeLessThan(prompt.indexOf(two));
    expect(planVerify(r, "T2")).toBe(TWO_TASKS[1]!.verify);
  });
});
