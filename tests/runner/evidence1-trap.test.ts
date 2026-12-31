/** evidence1 AC-5, AC-8: the trap story (green tests, a wrong exit of the real run) and the section `## Real run` of its report. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, reviewWith } from "./role-fixtures.js";
import { evidenceStory, review, tell, writesValue } from "./evidence-story-fixtures.js";
import { PLAN_ID, story, storyRepo, task } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const RED = "evidence: `node show.mjs` exited 1; the plan expects 0";

// task 1 writes 1; the end run is red at the step evidence; the fix run writes 2; the second end run is green.
const TRAP = (): unknown[] => [writesValue(1), review(), writesValue(2), review(), review()];

describe("evidence1 AC-8: the trap story", () => {
  it("evidence1 AC-8: a wrong exit of the real run makes the end run red, the fix run gets the line, the second end run is green", async () => {
    const dir = await evidenceStory();
    const r = await tell(dir, TRAP());
    expect(r.code).toBe(0);
    expect(r.log.find((l) => l.prompt.includes(RED))).toBeDefined();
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
    const hidden = r.report.indexOf("## Hidden checks");
    if (hidden >= 0) expect(r.report.indexOf("## Real run")).toBeGreaterThan(hidden);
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
