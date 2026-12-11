/**
 * replan1: gate:plan-approve after a replan — the title, the done and deferred lines, no route and no green-on-base
 * check for them, and the replan patch. Spec: docs/specs/replan1/SPEC.md, "gate:plan-approve after a replan", AC-5.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import type { CycleRecord } from "../../src/run/core/types/types.js";
import { impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { clarify, patchRun, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, twoTasksDone, TWO_TASKS, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line and a wave, as the human asked";
const LIVE = process.pid;

const THREE_TASKS: PlanSubtask[] = [...TWO_TASKS, { id: "T3", ac: ["AC-2"], desc: "make the bye wave", verify: "test -f wave.txt" }];
const T4: PlanSubtask = { id: "T4", ac: ["AC-2", "AC-3"], desc: "say bye in one line and wave", verify: "test -f wave.txt" };

const changedSpec = (): string =>
  specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line.") + "- **AC-3:** WHEN the greeting ends, THE SYSTEM SHALL wave.\n";

const DEFERRED = { reason: "needs the key", limitReason: "attempts" as const, at: "2026-12-04T00:00:00.000Z", patch: null };
const deferT2 = (t: CycleRecord): CycleRecord => (t.id === "T2" ? { ...t, commit: null, deferred: DEFERRED } : t);
const emptyT1 = (t: CycleRecord): CycleRecord => (t.id === "T1" ? { ...t, commit: "empty" } : t);

/** Spec flow branch; T1 and T2 commit, T3 is blocked, the spec changes, and `p <reason>` replans to gate:plan-approve. */
async function toCard(records: (t: CycleRecord) => CycleRecord, work?: string): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan({ tasks: THREE_TASKS }), ...twoTasksDone(), impl({ status: "BLOCKED", report: "the wave is unclear" }), plan({ tasks: [T4] })]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: ["a", "a"], pid: LIVE }) }), text(r)).toBe(3);
  write(r.dir, SPEC_PATH, changedSpec());
  expect(await resumeRun({ ...r.opts({ gate: ["r"], pid: LIVE }) }), text(r)).toBe(3);
  patchRun(r, { tasks: r.run().tasks.map(records) });
  if (work !== undefined) write(r.dir, work, "work in progress\n");
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:plan-approve");
  return r;
}

describe("replan1: gate:plan-approve after a replan (AC-5)", () => {
  it("replan1 AC-5: the title counts the new and the done sub-tasks", async () => {
    const r = await toCard(deferT2);
    expect(text(r)).toContain("Plan B1: replan · 1 new, 1 done");
  });

  it("replan1 AC-5: a done sub-task is one line with its sha7, a deferred one says kept, with no route", async () => {
    const r = await toCard(deferT2);
    const sha = r.run().tasks.find((t) => t.id === "T1")?.commit ?? "";
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    const out = text(r);
    expect(out).toContain(`T1 done (${sha.slice(0, 7)})`);
    expect(out).toContain("T2 deferred (kept)");
    expect(out).not.toMatch(/T[12]  S ·/);
    expect(out).toMatch(/T4  S ·.*->/);
  });

  it("replan1 AC-5: an empty commit shows as (empty)", async () => {
    const r = await toCard((t) => emptyT1(deferT2(t)));
    expect(text(r)).toContain("T1 done (empty)");
  });

  it("replan1 AC-5: the green-on-base check runs only for the new sub-tasks", async () => {
    // T1's verify is green on the tree (hello.txt is there); as a done sub-task it must not be marked a plan defect.
    const r = await toCard(deferT2);
    // The driver says each check it starts: only the new T4 is checked on the base tree, not the done T1 or the deferred T2.
    expect(text(r)).toContain("verify --dry T4");
    expect(text(r)).not.toContain("verify --dry T1");
    expect(text(r)).not.toContain("verify --dry T2");
    expect(text(r)).not.toContain("plan defect");
    expect(text(r)).toContain("verify: test -f wave.txt");
    expect(text(r)).not.toContain("verify: test -f hello.txt");
  });

  it("replan1 AC-5: the card names the replan patch when there is one", async () => {
    const r = await toCard(deferT2, "wip.txt");
    const patch = r.run().replan?.patch ?? null;
    expect(patch).toMatch(/^\.claude\/tmp\/runs\/[^/]+\/replan-1-T3\.patch$/);
    expect(text(r)).toContain(`work of T3 saved in ${patch}`);
  });

  it("replan2 AC-2: the card line of the replan patch ends in the run folder path", async () => {
    const r = await toCard(deferT2, "wip.txt");
    const line = text(r).split(/\r?\n/).find((l) => l.includes("work of T3 saved in"));
    expect(line?.trimEnd().endsWith(`.claude/tmp/runs/${r.run().id}/replan-1-T3.patch`), line).toBe(true);
  });

  it("replan2 AC-5: a 0.6.x run file with an old-name replan.patch loads, and the card names it as written", async () => {
    const r = await toCard(deferT2, "wip.txt");
    const marker = r.run().replan;
    if (!marker) throw new Error("no replan marker");
    const old = ".claude/tmp/B1/replan-1-T3.patch";
    patchRun(r, { replan: { ...marker, patch: old } });
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ pid: LIVE }) }), text(r)).toBe(3);
    expect(r.run().replan?.patch).toBe(old);
    expect(text(r)).toContain(`work of T3 saved in ${old}`);
  });

  it("replan1 AC-5: with no patch the card does not name one", async () => {
    const r = await toCard(deferT2);
    expect(r.run().replan?.patch).toBeNull();
    expect(text(r)).not.toContain("saved in");
  });
});
