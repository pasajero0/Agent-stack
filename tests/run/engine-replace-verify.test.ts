/**
 * defer1: `e <command>` at gate:limit replaces the stopped plan task's verify. The driver checks the command,
 * records the gate and the change, writes the run file and then subtasks.json, and runs the checks with no implement
 * call and no attempt (AC-3). A red check stops at gate:limit again (AC-10); a refused command changes nothing
 * (AC-9). Spec: docs/specs/defer1/SPEC.md, Contract "Replace verify".
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import { writeTaskVerify } from "../../src/run/engine/replace-verify.js";
import { DESC, impl, makeFakeExecutable, repo, review, text, type Json, type Repo } from "./engine-fixture.js";
import { plan, TASKS_PATH, toPlanApprove, TWO_TASKS } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

/** T1's verify in the plan: it can never pass, whatever implement does. */
const STUCK = "test -f nothere.txt";
const GOOD = "test -f hello.txt";
const REFUSED = "The gate keeps waiting; nothing was applied.";
const EMPTY = "Answer e and the new verify command.";
const BAD = "The verify must be one line of at most 500 characters.";
const OLD_INVALID = "Answer r (retry, text may follow), v (fixed by hand) or c (cancel).";
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const T2_DONE = (): Json[] => [impl({ writes: { "bye.txt": "bye\n" }, subject: "Add the bye file" }), review()];

const t1 = (r: Repo) => {
  const t = r.run().tasks.find((x) => x.id === "T1");
  if (!t) throw new Error("no T1");
  return t;
};

const tasksText = (r: Repo): string => readFileSync(join(r.dir, TASKS_PATH), "utf8");
const planTask = (r: Repo, id: string): Json => {
  const raw: unknown = JSON.parse(tasksText(r));
  const tasks = typeof raw === "object" && raw !== null && "tasks" in raw && Array.isArray(raw.tasks) ? raw.tasks : [];
  const found: unknown = tasks.find((t: unknown) => typeof t === "object" && t !== null && "id" in t && t.id === id);
  if (typeof found !== "object" || found === null) throw new Error(`no ${id} in subtasks.json`);
  return { ...found };
};

/**
 * A story run whose plan task T1 has a verify that cannot pass; implement reports BLOCKED with hello.txt in the
 * tree, so the run waits at gate:limit (blocked) before implement:T1. 5 calls so far.
 */
async function toStuckT1(r: Repo, after: Json[] = []): Promise<void> {
  const tasks = [{ ...TWO_TASKS[0]!, verify: STUCK }, TWO_TASKS[1]!];
  await toPlanApprove(r, [plan({ tasks }), impl({ status: "BLOCKED", report: "the verify cannot pass", writes: { "hello.txt": "hello\n" } }), ...after]);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T1" });
  expect(r.logged().length).toBe(5);
  r.out.length = 0;
}

describe("defer1: e <command> at gate:limit", () => {
  it("defer1 AC-3: e with a failing then a passing command: no implement call, no attempt; green goes on to review and commit", async () => {
    const r = repo();
    await toStuckT1(r, [review(), ...T2_DONE()]);
    const t2Before = planTask(r, "T2");

    // A command that fails: the checks run (no call) and stop here again (AC-10).
    expect(await resumeRun({ ...r.opts({ gate: ["e test -f still-not-there.txt"] }) }), text(r)).toBe(3);
    let run = r.run();
    expect(run).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T1" });
    expect(r.logged().length).toBe(5);
    expect(t1(r).attempts).toBe(1);
    expect(planTask(r, "T1")).toMatchObject({ verify: "test -f still-not-there.txt", passes: false });
    expect(t1(r).verifyChanges).toEqual([{ from: STUCK, to: "test -f still-not-there.txt", at: expect.stringMatching(ISO) }]);
    expect(run.card?.facts).toContain("T1 verify: test -f still-not-there.txt");

    // A command that passes: review, commit, then T2.
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: [`e ${GOOD}`] }) }), text(r)).toBe(3);
    run = r.run();
    expect(run.next).toBe("gate:accept");
    // Review of T1, implement and review of T2: the only implement call is T2's.
    expect(r.logged().length).toBe(8);
    expect(t1(r).attempts).toBe(1);
    expect(t1(r).commit).toMatch(/^[0-9a-f]{40}$/);
    expect(t1(r).verifyChanges?.map((c) => [c.from, c.to])).toEqual([
      [STUCK, "test -f still-not-there.txt"],
      ["test -f still-not-there.txt", GOOD],
    ]);
    expect(planTask(r, "T1").verify).toBe(GOOD);
    // T2 as the plan wrote it; only its own verify run changed passes and fails.
    expect(planTask(r, "T2")).toEqual({ ...t2Before, passes: true, fails: 0 });
    expect(run.handFix).toBeUndefined();
    expect(run.gates.filter((g) => g.decision === "replace-verify").map((g) => [g.gate, g.comment, g.reason])).toEqual([
      ["gate:limit", "test -f still-not-there.txt", "blocked"],
      ["gate:limit", GOOD, "blocked"],
    ]);
  });

  it("defer1 AC-3: the driver writes only that task's verify and passes into subtasks.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "replace-verify-"));
    const file = join(dir, "subtasks.json");
    const other = { id: "T2", ac: ["AC-2"], tier: "S", complexity: "low", desc: "two", verify: "test -f b", passes: true, fails: 1 };
    writeFileSync(file, JSON.stringify({ stage: "B1", tasks: [{ id: "T1", ac: ["AC-1"], tier: "M", complexity: "medium", desc: "one", verify: "old", passes: true, fails: 2 }, other] }));
    writeTaskVerify(file, "T1", "test -f a");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      stage: "B1",
      tasks: [{ id: "T1", ac: ["AC-1"], tier: "M", complexity: "medium", desc: "one", verify: "test -f a", passes: false, fails: 2 }, other],
    });
  });

  it("defer1 AC-10: red checks after e stop at gate:limit with the same reason and the check output; no attempt is counted", async () => {
    const r = repo();
    await toStuckT1(r);
    expect(await resumeRun({ ...r.opts({ gate: ["e test -f still-not-there.txt"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T1" });
    expect(run.handFix).toBeUndefined();
    expect(t1(r).attempts).toBe(1);
    expect(t1(r).lastFeedback).toContain("Check failed:");
    expect(t1(r).lastFeedback).toContain(".claude/bin/verify T1");
    expect(r.logged().length).toBe(5);
    expect(text(r)).toContain("Stopped: blocked");
  });

  it("defer1 AC-7: --resume --answer 'e <command>' works and is recorded in run.gates with its text", async () => {
    const r = repo();
    await toStuckT1(r, [review(), ...T2_DONE()]);
    expect(await resumeRun({ ...r.opts(), answers: [`e   ${GOOD}  `] }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    expect(run.gates.find((g) => g.decision === "replace-verify")).toMatchObject({ gate: "gate:limit", comment: GOOD, reason: "blocked" });
    expect(t1(r).verifyChanges).toEqual([{ from: STUCK, to: GOOD, at: expect.stringMatching(ISO) }]);
    expect(t1(r).attempts).toBe(1);
  });
});

/** What a refused e must leave as it was: subtasks.json and the run file's gates, tasks and route. */
interface Before {
  tasksJson: string;
  gates: unknown;
  tasks: unknown;
  returnTo: string | null;
  handFix: unknown;
}
const snapshot = (r: Repo): Before => ({ tasksJson: tasksText(r), gates: r.run().gates, tasks: r.run().tasks, returnTo: r.run().returnTo, handFix: r.run().handFix });

function expectNothingApplied(r: Repo, before: Before): void {
  const run = r.run();
  expect(run.next).toBe("gate:limit");
  expect(tasksText(r)).toBe(before.tasksJson);
  expect(run.gates).toEqual(before.gates);
  expect(run.tasks).toEqual(before.tasks);
  expect(run.returnTo).toBe(before.returnTo);
  expect(run.handFix).toEqual(before.handFix);
}

/** Under --answer the refusal exits 1 and the gate keeps waiting. */
async function refusedAnswer(r: Repo, answer: string, why: string): Promise<void> {
  const before = snapshot(r);
  const calls = r.logged().length;
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts(), answers: [answer] }), text(r)).toBe(1);
  expect(text(r)).toContain(`${why} ${REFUSED}`);
  expectNothingApplied(r, before);
  expect(r.logged().length).toBe(calls);
}

/** At a terminal the gate shows the refusal and asks again (no more input: exit 3); under --answer it exits 1. */
async function expectRefused(r: Repo, answer: string, why: string): Promise<void> {
  const before = snapshot(r);
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts({ gate: [answer] }) }), text(r)).toBe(3);
  expect(text(r)).toContain(why);
  expectNothingApplied(r, before);
  await refusedAnswer(r, answer, why);
}

describe("defer1: refused e answers", () => {
  it("defer1 AC-9: e with no command is refused", async () => {
    const r = repo();
    await toStuckT1(r);
    await expectRefused(r, "e", EMPTY);
    await expectRefused(r, "e    ", EMPTY);
  });

  it("defer1 AC-9: a command over 500 characters, not one line or with a control character is refused", async () => {
    const r = repo();
    await toStuckT1(r);
    await expectRefused(r, `e test -f ${"x".repeat(493)}`, BAD);
    await expectRefused(r, "e test -f a\u0007b", BAD);
    await expectRefused(r, "e test -f a\tb", BAD);
    await refusedAnswer(r, "e test -f a\ntest -f b", BAD);
  });

  it("defer1 AC-9: the same command as the task's verify in subtasks.json is refused", async () => {
    const r = repo();
    await toStuckT1(r);
    await expectRefused(r, `e   ${STUCK} `, `T1's verify is already this command; answer v to run the checks again.`);
  });

  it("defer1 AC-9: a command that cannot fail is refused with the plan check's pattern", async () => {
    const r = repo();
    await toStuckT1(r);
    await expectRefused(r, `e ${GOOD} || true`, "The new verify cannot fail (|| true); give a command that can fail.");
    await expectRefused(r, `e ${GOOD} | tee out.log`, "The new verify cannot fail (| tee); give a command that can fail.");
  });

  it("defer1 AC-9: a command the allow list refuses is refused with its why", async () => {
    const r = repo();
    await toStuckT1(r);
    await expectRefused(
      r,
      "e npx foo",
      "The new verify is refused by the allow list (a refused command (npx): npx foo). Add an entry to run.allowedCommands by hand, or give another command."
    );
  });

  it("defer1 AC-9: a command not in run.allowedCommands is refused", async () => {
    const r = repo({ run: { allowedCommands: ["true", "test", ".claude/bin/verify", ".claude/bin/trace"] } });
    await toStuckT1(r);
    await expectRefused(
      r,
      "e ls hello.txt",
      "The new verify is refused by the allow list (not on the list: ls hello.txt). Add an entry to run.allowedCommands by hand, or give another command."
    );
  });

  it("defer1 AC-9: a failed allow list check exits 1 with allow1's text; the run keeps waiting", async () => {
    const r = repo();
    await toStuckT1(r);
    // The start checks pass; the check of the new command fails. Not committed: gate:limit needs no clean tree.
    write(r.dir, ".claude/bin/allowed", `#!/bin/sh\n[ "$1" = "${GOOD}" ] && { echo "allowed: jq not found" >&2; exit 2; }\nexit 0\n`);
    const id = r.run().id;
    // --answer first: it keeps the status waiting; an exit 1 at a terminal leaves it running, as at any gate.
    for (const opts of [{ ...r.opts(), answers: [`e ${GOOD}`] }, r.opts({ gate: [`e ${GOOD}`] })]) {
      const before = snapshot(r);
      r.out.length = 0;
      expect(await resumeRun(opts), text(r)).toBe(1);
      expect(text(r)).toContain(`The allow list check failed: allowed: jq not found. Fix it, then agent-stack run --resume ${id}.`);
      expectNothingApplied(r, before);
    }
  });

  it("defer1 AC-9: e for Q1 in a task run is refused with today's text", async () => {
    const r = repo({ test: "test ! -f bad.txt" });
    r.script([impl({ writes: { "bad.txt": "x\n" } }), impl({ writes: { "bad.txt": "y\n" }, model: "opus" })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    const before = r.run();
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: [`e ${GOOD}`] })).toBe(1);
    expect(text(r)).toContain(`${OLD_INVALID} ${REFUSED}`);
    expect(r.run().gates).toEqual(before.gates);
    expect(r.run().tasks).toEqual(before.tasks);
  });
});
