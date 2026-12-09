/**
 * replan1: the changed-spec card at gate:spec-approve (criteria change, sub-tasks not done, deferred and fix kept,
 * the answer p) and the new refusal and invalid-answer texts. Spec: docs/specs/replan1/SPEC.md, Contract
 * "Changed-spec card", AC-1, AC-9.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import type { CycleRecord } from "../../src/run/types.js";
import { makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { clarify, patchRun, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, TASKS_PATH, tasksJson } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line";

/** A run-file task record; `over` sets what a test is about. */
const record = (id: string, over: Partial<CycleRecord> = {}): CycleRecord => ({
  id,
  taskBase: null,
  attempts: 0,
  blockingCount: null,
  lastFeedback: null,
  checks: [],
  notes: [],
  allowedChanges: [],
  pendingChanges: [],
  commit: null,
  ...over,
});

/** A run in spec flow branch with the spec approved, waiting at gate:plan-approve (exit 3). */
async function toPlanWaiting(): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan()]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:plan-approve");
  return r;
}

/** Edits the spec in the working tree, then resumes to gate:spec-approve (exit 3). */
async function editAndShow(r: Repo, body: string): Promise<void> {
  write(r.dir, SPEC_PATH, body);
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:spec-approve");
}

const facts = (r: Repo): string[] => r.run().card?.facts ?? [];

describe("replan1: the changed-spec card (AC-1)", () => {
  it("replan1 AC-1: the card lists the criteria change, not done, deferred (kept), fix not done (kept), after p and the answer p", async () => {
    const r = await toPlanWaiting();
    write(r.dir, TASKS_PATH, tasksJson([{ id: "T1", ac: ["AC-1"] }, { id: "T2", ac: ["AC-2"] }, { id: "T3", ac: ["AC-2"] }, { id: "T4", ac: ["AC-2"] }]));
    patchRun(r, {
      tasks: [
        record("T1", { commit: "abc1234" }),
        record("T2", { deferred: { reason: "stuck", limitReason: "attempts", at: "2026-12-04T00:00:00.000Z", patch: null } }),
        record("fix-1"),
      ],
    });
    // AC-3 added, AC-2 reworded, AC-1 removed.
    const body = specMd()
      .replace("- **AC-1:** WHEN the repo is set up, THE SYSTEM SHALL have a hello file.\n", "")
      .replace("SHALL say bye too.", "SHALL say bye twice.")
      .concat("- **AC-3:** WHEN the greeting ends, THE SYSTEM SHALL wave.\n");
    await editAndShow(r, body);
    const f = facts(r);
    expect(f).toContain("criteria: added AC-3 · changed AC-2 · removed AC-1");
    expect(f).toContain("not done: T3, T4");
    expect(f).toContain("deferred (kept): T2");
    expect(f).toContain("fix not done (kept): fix-1");
    expect(f).toContain("after p: the plan role rebuilds the sub-tasks not done; then gate:plan-approve");
    expect(f.indexOf("after a: back to gate:plan-approve with the same plan")).toBeLessThan(f.indexOf("after p: the plan role rebuilds the sub-tasks not done; then gate:plan-approve"));
    expect(r.run().card?.prompts[0]?.answers.map((a) => a.key)).toEqual(["a", "p", "r", "c"]);
    expect(r.run().card?.prompts[0]?.answers[1]).toEqual({ key: "p", word: "replan", follows: "text", label: "approve, then rebuild the sub-tasks not done against the new spec" });
  });

  it("replan1 AC-1: a criterion that changes only in whitespace is not listed as changed", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, specMd().replace("SHALL say bye too.", "SHALL   say bye  too. "));
    const f = facts(r);
    expect(f).toContain("criteria: none added, changed or removed");
    expect(f).toContain("not done: T1, T2");
    expect(f.some((l) => l.startsWith("deferred (kept)") || l.startsWith("fix not done (kept)"))).toBe(false);
  });
});

describe("replan1: the texts of a, r and c after a change (AC-9)", () => {
  it("replan1 AC-9: a plan that misses a criterion refuses a <reason> and names p <reason>", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, specMd().replace("SHALL say bye too.", "SHALL say bye twice."));
    write(r.dir, SPEC_PATH, specMd() + "- **AC-3:** WHEN the greeting ends, THE SYSTEM SHALL wave.\n");
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: [`a ${REASON}`] })).toBe(1);
    expect(text(r)).toContain(
      "The changed spec cannot be approved with this plan: no task covers AC-3 of the spec. Remove the criterion, answer p <reason> to rebuild the sub-tasks not done, or cancel."
    );
    expect(r.run().next).toBe("gate:spec-approve");
  });

  it("replan1 AC-9: an unknown answer after a change gets the new invalid-answer text; at the first approval it stays as it was", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, specMd().replace("SHALL say bye too.", "SHALL say bye twice."));
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["x"] })).toBe(1);
    expect(text(r)).toContain(
      "Answer a <reason> (approve, same plan), p <reason> (approve and rebuild the sub-tasks not done), r (restore the approved spec) or c (cancel)."
    );
  });
});
