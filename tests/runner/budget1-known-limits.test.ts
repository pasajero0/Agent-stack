/** budget1 AC-8, AC-12: the story report ends with the known limits: the review notes and the questions accepted with the run. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { QUESTION_PREFIX } from "../../src/journal/journal.js";
import type { StoryRun } from "../../src/runner/story-next.js";
import { prepareStory } from "../../src/runner/story-plan.js";
import { reportLine } from "../../src/runner/story-report.js";
import type { StoryState } from "../../src/runner/story-state.js";
import { git } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes } from "./role-fixtures.js";
import { PLAN_ID, storyRepo } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const WF = ".claude/tmp/workflow-runs";
const T1 = "r-20261217-100001";
const T2 = "r-20261217-100002";

const run = (id: string, n: string): StoryRun => ({ id, kind: "task", task: n });

/** The lines of one part of the report, between its heading and the next one. */
function part(text: string, heading: string): string[] {
  const rest = text.split("\n");
  const from = rest.slice(rest.indexOf(`## ${heading}`) + 1);
  const to = from.findIndex((l) => l.startsWith("## "));
  return (to === -1 ? from : from.slice(0, to)).filter((l) => l !== "");
}

function writeJournal(dir: string, id: string, lines: object[]): void {
  mkdirSync(join(dir, WF, id), { recursive: true });
  writeFileSync(join(dir, WF, id, "journal.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}

const step = (warnings: string[] = [], over: object = {}): object => ({ type: "step", role: "implementer", seconds: 60, cost: 1, calls: 1, commit: null, warnings, ...over });

function reportFor(dir: string, runs: StoryRun[]): string {
  const prepared = prepareStory(dir, PLAN_ID, null, undefined);
  if (!prepared.ok) throw new Error(prepared.reasons.join("; "));
  const st: StoryState = { version: 1, plan: PLAN_ID, branch: "feat/x", began: git(dir, "rev-parse", "HEAD"), byHand: [], runs };
  expect(reportLine({ dir, plan: prepared.plan, st, views: {}, result: "story done" })).toMatch(/^report: /);
  return readFileSync(join(dir, WF, `story-${PLAN_ID}.report.md`), "utf8");
}

const headings = (text: string): string[] => text.split("\n").filter((l) => l.startsWith("## "));

describe("budget1 AC-8, AC-12: the known limits", () => {
  it("budget1 AC-8: the last section lists the review notes and the questions accepted with the run, each text once with all its run ids", async () => {
    const dir = await storyRepo();
    const n = "review low: a";
    writeJournal(dir, PLAN_ID, [step(), { type: "answer", kind: "done", questions: ["which one?"], warnings: [] }]);
    writeJournal(dir, T1, [step([n, `${QUESTION_PREFIX}which key?`, "review low: old"], { step: "write", attempt: 1 }), step([n, `${QUESTION_PREFIX}which key?`], { step: "write", attempt: 2 })]);
    writeJournal(dir, T2, [step([n], { step: "write" })]);
    const text = reportFor(dir, [run(T1, "1"), run(T2, "2")]);
    expect(headings(text).at(-1)).toBe("## Known limits");
    expect(part(text, "Known limits")).toEqual([`- question accepted with the run, ${PLAN_ID}: \`which one?\``, `- review note, ${T1}, ${T2}: \`${n}\``]);
    expect(part(text, "Questions and review notes")).toContain(`- open question, ${T1}: \`which key?\``);
    expect(part(text, "Questions and review notes")).toContain(`- review note of an earlier attempt, ${T1}: \`review low: old\``);
  });

  it("budget1 AC-12: a story with no such note says none under the known limits", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step([`${QUESTION_PREFIX}which key?`])]);
    const text = reportFor(dir, [run(T1, "1")]);
    expect(headings(text).at(-1)).toBe("## Known limits");
    expect(part(text, "Known limits")).toEqual(["- none"]);
  });
});
