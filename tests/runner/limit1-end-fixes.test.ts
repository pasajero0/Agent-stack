/** limit1, the fixes of the end review: the one rule of an unknown cost, an unreadable journal in a story, the order of the decisions of resume. */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CallInfo, RoleAnswer } from "../../src/runner/types.js";
import { git, put, repo, workflows, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { launch, resume, RID } from "./resume-fixtures.js";
import { cleanFakes, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, runIds, story, storyRepo, task, writesFile } from "./story-fixtures.js";

// The temp folders are made by `repo` and `storyRepo` (`mkdtempSync(join(tmpdir(), ...))`) and removed here.
afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const END = reviewWith();
const costing = (answer: Json, costUsd: number): Json => ({ ...answer, costUsd });

const limit = (dir: string, limitUsd: number): void =>
  put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task", fixes: 1, limitUsd }));

/** Task 1 done at a cost of $1.00 (two calls of $0.50) under a story limit of $1.00: the story stopped before task 2. */
async function spentOne(): Promise<string> {
  const dir = await storyRepo();
  limit(dir, 1);
  const first = await story(dir, [costing(writesFile(1), 0.5), costing(reviewWith(), 0.5)]);
  expect(first.code).toBe(3);
  expect(runIds(dir)).toHaveLength(1);
  return dir;
}

const journalRel = (id: string): string => `.claude/tmp/workflow-runs/${id}/journal.jsonl`;

describe("limit1 story money: an unknown cost of a run with no workflow limit", () => {
  it("limit1 AC-12: counts as the highest known cost of the story (answer A8)", async () => {
    const dir = await spentOne();
    const [id] = runIds(dir);
    // A killed call of the run: a role step with no cost. The workflow `task` of the story has no limitUsd.
    appendFileSync(join(dir, journalRel(id ?? "")), `${JSON.stringify({ type: "step", step: "code", role: "implementer", cost: null, calls: null })}\n`);
    limit(dir, 1.5);
    const again = await story(dir, [...task(2), END]);
    expect(again.code).toBe(3);
    expect(again.log).toHaveLength(0);
    expect(again.lines.at(-2)).toBe("story stop: the story spent at least $1.50 of its limit $1.50 (computed price, not a bill); no run was started");
  });
});

describe("limit1 story money: a journal that is there but cannot be read (answer A3)", () => {
  it("limit1 AC-14: gives a story stop that names the file, and no run starts", async () => {
    const dir = await spentOne();
    const [id] = runIds(dir);
    const rel = journalRel(id ?? "");
    // A folder in the place of the journal: reading it fails with EISDIR on macOS and Linux.
    rmSync(join(dir, rel));
    mkdirSync(join(dir, rel));
    limit(dir, 5);
    const again = await story(dir, [...task(2), END]);
    expect(again.code).toBe(3);
    expect(again.log).toHaveLength(0);
    expect(runIds(dir)).toEqual([id]);
    const stop = again.lines.find((l) => l.startsWith("story stop:")) ?? "";
    expect(stop).toContain(`story stop: the journal ${rel} cannot be read (`);
    expect(stop).toContain("no run was started");
    expect(again.lines.at(-1)).toBe(`next: repair the file ${rel}, then: agent-stack story ${PLAN_ID}`);
  });
});

const info = (costUsd: number): CallInfo => ({
  model: "opus", effort: null, turns: 1, calls: 1, costUsd, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: [],
});
const MONEY_FILE = `.agents/accepted/${RID}.usd.json`;
const entries = (dir: string): number[] => (JSON.parse(readFileSync(join(dir, MONEY_FILE), "utf8")) as { added: { usd: number }[] }).added.map((e) => e.usd);

describe("limit1 resume: the added money is the last decision that resume writes", () => {
  it("limit1 AC-6: a failed write of --allow-test leaves no money entry, and the second try adds the money once", async () => {
    const dir = repo({ workflows: workflows(undefined, { limitUsd: 0.01 }) });
    put(dir, "a.test.js", "test\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "test: old tests");
    // The writer says TEST_CONFLICT after a call of $0.50: the run stops with old-test, and $0.50 of its $0.01 is spent.
    const conflict: Play = () => ({ kind: "old-test", reason: "a.test.js says the sum is 3", call: info(0.5) });
    const first = await launch(dir, { implementer: [conflict] });
    expect(first.answer).toMatchObject({ kind: "stop", name: "old-test" });

    // A folder in the place of the temp file of the permission file: the write of --allow-test fails (EISDIR).
    const blocker = join(dir, `.agents/accepted/${RID}.tests.json.${process.pid}.tmp`);
    mkdirSync(blocker, { recursive: true });
    const options = { allowTest: ["a.test.js"], moreUsd: "0.50" };
    const failed = await resume(dir, {}, options);
    expect(failed.code).toBe(1);
    expect(failed.calls).toEqual([]);
    expect(existsSync(join(dir, MONEY_FILE))).toBe(false);

    rmSync(blocker, { recursive: true });
    const work: Play = () => {
      put(dir, "work.txt", "good\n");
      return { kind: "ok", commit: { type: "feat", subject: "add the work" }, call: info(0) } satisfies RoleAnswer;
    };
    const again = await resume(dir, { implementer: [work], "code-reviewer": [() => ({ kind: "ok", call: info(0) })] }, options);
    expect(again.code).not.toBe(1);
    expect(again.calls.map((c) => c.name)[0]).toBe("implementer");
    expect(entries(dir)).toEqual([0.5]);
  });
});
