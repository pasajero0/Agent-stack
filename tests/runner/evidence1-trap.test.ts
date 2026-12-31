/** evidence1 AC-5, AC-8: the trap story (green tests, a wrong exit of the real run) and the section `## Real run` of its report. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { reportText } from "../../src/runner/story-report-text.js";
import type { StoryFacts } from "../../src/runner/story-report-types.js";
import type { StepLine } from "../../src/runner/types.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, reviewWith } from "./role-fixtures.js";
import { evidenceStory, review, tell, writesValue } from "./evidence-story-fixtures.js";
import { PLAN_ID, story, storyRepo, task } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

/** The step lines of the journal of a run, in order. */
function stepsOf(dir: string, id: string): StepLine[] {
  const text = readFileSync(join(dir, ".claude/tmp/workflow-runs", id, "journal.jsonl"), "utf8");
  return text.split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l) as { type: string }).filter((l): l is StepLine => l.type === "step");
}

const RED ="evidence: `node show.mjs` exited 1; the plan expects 0";

// task 1 writes 1; the end run is red at the step evidence; the fix run writes 2; the second end run is green.
const TRAP = (): unknown[] => [writesValue(1), review(), writesValue(2), review(), review()];

describe("evidence1 AC-8: the trap story", () => {
  it("evidence1 AC-8: a wrong exit of the real run makes the end run red, the fix run gets the line, the second end run is green", async () => {
    const dir = await evidenceStory();
    const r = await tell(dir, TRAP());
    expect(r.code).toBe(0);
    // The runs: task 1, the first end run, the fix run, the second end run.
    expect(r.runs).toHaveLength(4);
    const [, firstEnd, , secondEnd] = r.runs as [string, string, string, string];
    const first = stepsOf(dir, firstEnd);
    expect(first.find((s) => s.step === "test")?.outcome).toBe("ok");
    expect(first.find((s) => s.step === "test")?.commands.map((c) => `${c.name}:${c.exit}`)).toEqual(["test:0"]);
    const red = first.find((s) => s.step === "evidence");
    expect(red?.outcome).toBe("red");
    expect((red?.reason ?? "").split("\n")[0]).toBe(RED);
    expect(first.some((s) => s.step === "review")).toBe(false);
    // The calls of the fake roles: the writer of task 1, its reader, the writer of the fix, its reader, the reader of the second end run.
    expect(r.log).toHaveLength(5);
    expect(r.log[0]?.prompt).not.toContain(RED);
    expect(r.log[2]?.prompt).toContain(RED);
    expect(readFileSync(join(dir, "src/value.txt"), "utf8").trim()).toBe("2");
    const second = stepsOf(dir, secondEnd);
    expect(second.map((s) => `${s.step}:${s.outcome}`)).toEqual(["test:ok", "evidence:ok", "review:ok"]);
    expect(second.find((s) => s.step === "evidence")?.commands.map((c) => `${c.name}:${c.exit}`)).toEqual(["evidence:0"]);
    expect(r.report).toContain("- result: story done");
  });
});

describe("evidence1 AC-5: the section Real run of the story report", () => {
  it("evidence1 AC-5: the report has one section Real run with the exit of the second end run and the File line", async () => {
    const dir = await evidenceStory();
    const r = await tell(dir, TRAP());
    expect(r.code).toBe(0);
    const second = r.runs.at(-1);
    expect(r.report.split("## Real run").length - 1).toBe(1);
    expect(r.report).toContain("exit: 0");
    expect(r.report).not.toContain("exit: 1");
    expect(r.report).toContain(`File: .claude/tmp/workflow-runs/${second}/evidence.md`);
  });

  it("evidence1 AC-5: the section Real run stands after Hidden checks and before To undo", () => {
    const facts: StoryFacts = {
      planId: PLAN_ID,
      result: "story done",
      branch: "feat/x",
      tasks: [],
      done: 0,
      byHand: 0,
      others: [],
      story: { minutes: "1 min", cost: "$0.10", runs: 1, forgotten: 0 },
      plan: { minutes: "1 min", cost: "$0.10" },
      spec: null,
      notRunAtEnd: [],
      endNotRun: { ran: true, names: [] },
      hidden: ["hidden one line"],
      evidence: { path: ".claude/tmp/workflow-runs/r-x/evidence.md", text: "## Real run\n\nCommand: `node show.mjs`\n" },
      handTasks: [],
      noGuarantee: [],
      problems: [],
      decisions: [],
      notes: [],
      open: { questions: 0, stops: 0 },
      warned: [],
      undo: { began: "a".repeat(40), noCommand: null, commits: [], head: "b".repeat(40), planCommit: "c".repeat(7), specCommit: "d".repeat(7) },
    };
    const text = reportText(facts);
    const at = ["## Warnings and what is not proven", "## Hidden checks", "## Real run", "File: .claude/tmp/workflow-runs/r-x/evidence.md", "## To undo"].map((part) => text.indexOf(part));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("evidence1 AC-5: a story whose end workflow has no step evidence has no Real run in its report", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), reviewWith()]);
    expect(r.code).toBe(0);
    const report = readFileSync(join(dir, ".claude/tmp/workflow-runs", `story-${PLAN_ID}.report.md`), "utf8");
    expect(report).toContain("# Report of the story");
    expect(report).not.toContain("## Real run");
  });
});
