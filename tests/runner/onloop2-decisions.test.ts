/** onloop2 AC-3, AC-11, AC-12: the story report says what was decided and asked, and how to take the story back. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { QUESTION_PREFIX } from "../../src/journal/journal.js";
import type { RunView, StoryRun } from "../../src/runner/story-next.js";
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
const E1 = "r-20261217-100003";
const F1 = "r-20261217-100004";
const E2 = "r-20261217-100005";

const run = (id: string, kind: StoryRun["kind"], n?: string): StoryRun => (n === undefined ? { id, kind } : { id, kind, task: n });

const reportPath = (dir: string): string => join(dir, WF, `story-${PLAN_ID}.report.md`);

/** The lines of one part of the report, between its heading and the next one. */
function part(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const rest = lines.slice(lines.indexOf(`## ${heading}`) + 1);
  const to = rest.findIndex((l) => l.startsWith("## "));
  return (to === -1 ? rest : rest.slice(0, to)).filter((l) => l !== "");
}

const head = (text: string): string[] => text.split("\n").slice(0, text.split("\n").findIndex((l) => l.startsWith("## "))).filter((l) => l !== "");

function writeJournal(dir: string, id: string, lines: object[]): void {
  mkdirSync(join(dir, WF, id), { recursive: true });
  writeFileSync(join(dir, WF, id, "journal.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}

const step = (warnings: string[] = [], over: object = {}): object => ({ type: "step", role: "implementer", seconds: 60, cost: 1, calls: 1, commit: null, warnings, ...over });
const stopOf = (over: object = {}): object => ({ type: "answer", kind: "stop", name: "old-test", reason: "a.test.ts changed", questions: [], warnings: [], ...over });
const yesLine = (decisions: unknown, over: object = {}): object => ({ type: "yes", run: T1, by: "operator", decisions, ...over });

/** The report of a story whose state is made by hand; views of runs that are not named are `none`. */
function reportFor(dir: string, runs: StoryRun[], views: Record<string, RunView> = {}, over: Partial<StoryState> = {}): string {
  const prepared = prepareStory(dir, PLAN_ID, null, undefined);
  if (!prepared.ok) throw new Error(prepared.reasons.join("; "));
  const st: StoryState = { version: 1, plan: PLAN_ID, branch: "feat/x", began: git(dir, "rev-parse", "HEAD"), byHand: [], runs, ...over };
  expect(reportLine({ dir, plan: prepared.plan, st, views, result: "story done" })).toMatch(/^report: /);
  return readFileSync(reportPath(dir), "utf8");
}

const notesOf = (text: string): string[] => part(text, "Questions and review notes");

describe("onloop2 AC-3, AC-12: the review notes and the questions", () => {
  it("onloop2 AC-12: a note that the last step line of its step does not repeat is a review note of an earlier attempt, once", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step(["review low: a"], { step: "write", attempt: 1 }), step([], { step: "write", attempt: 2 }), step([], { step: "write", attempt: 2 })]);
    expect(notesOf(reportFor(dir, [run(T1, "task", "1")]))).toEqual([`- review note of an earlier attempt, ${T1}: \`review low: a\``]);
  });

  it("onloop2 AC-12: a note of attempts 1 and 3 and not of 2 is a review note", async () => {
    const dir = await storyRepo();
    const n = "review low: a";
    writeJournal(dir, T1, [step([n], { step: "write", attempt: 1 }), step([], { step: "write", attempt: 2 }), step([n], { step: "write", attempt: 3 })]);
    expect(notesOf(reportFor(dir, [run(T1, "task", "1")]))).toEqual([`- review note, ${T1}: \`${n}\``]);
  });

  it("onloop2 AC-12: a text gone from one step and in the last step line of another step is a review note", async () => {
    const dir = await storyRepo();
    const n = "review low: a";
    writeJournal(dir, T1, [step([n], { step: "write" }), step([n], { step: "review" }), step([], { step: "write" })]);
    expect(notesOf(reportFor(dir, [run(T1, "task", "1")]))).toEqual([`- review note, ${T1}: \`${n}\``]);
  });

  it("onloop2 AC-12: step lines with no field step count as one step", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step(["review low: a"]), step(["review low: b"])]);
    expect(notesOf(reportFor(dir, [run(T1, "task", "1")]))).toEqual([`- review note of an earlier attempt, ${T1}: \`review low: a\``, `- review note, ${T1}: \`review low: b\``]);
  });

  it("onloop2 AC-12: the review notes come from the step lines, not from the last answer line", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step(["review low: a"], { step: "write" }), step([], { step: "write" }), { type: "answer", kind: "done", warnings: ["review low: a"] }]);
    expect(notesOf(reportFor(dir, [run(T1, "task", "1")]))).toEqual([`- review note of an earlier attempt, ${T1}: \`review low: a\``]);
  });

  it("onloop2 AC-3: an accepted plan run with two open questions gives two lines question accepted with the run, and open: none", async () => {
    const dir = await storyRepo();
    writeJournal(dir, PLAN_ID, [step(), { type: "answer", kind: "done", questions: ["which one?", "why?"], warnings: [] }]);
    const text = reportFor(dir, []);
    expect(notesOf(text)).toEqual([`- question accepted with the run, ${PLAN_ID}: \`which one?\``, `- question accepted with the run, ${PLAN_ID}: \`why?\``]);
    expect(head(text)).toContain("- open: none");
  });

  it("onloop2 AC-3: a run with a missing mark and a run with a mark that cannot be read keep open question and count", async () => {
    const dir = await storyRepo();
    const T2 = "r-20261217-100002";
    writeJournal(dir, T1, [step([`${QUESTION_PREFIX}which key?`])]);
    writeJournal(dir, T2, [step([`${QUESTION_PREFIX}which door?`])]);
    mkdirSync(join(dir, ".agents/accepted"), { recursive: true });
    writeFileSync(join(dir, ".agents/accepted", `${T2}.json`), "{ not json");
    const text = reportFor(dir, [run(T1, "task", "1"), run(T2, "task", "2")]);
    expect(notesOf(text)).toEqual([`- open question, ${T1}: \`which key?\``, `- open question, ${T2}: \`which door?\``]);
    expect(head(text)).toContain("- open: 2 questions");
    expect(part(text, "Warnings and what is not proven").filter((l) => l.includes(".agents/accepted/r-20261217-1000"))).toEqual([]);
  });
});

describe("onloop2 AC-3: To undo", () => {
  it("onloop2 AC-3: the command ends with the short sha of HEAD, and the first commit line is that commit", async () => {
    const dir = await storyRepo();
    const began = git(dir, "rev-parse", "HEAD");
    git(dir, "commit", "--allow-empty", "-q", "-m", "feat: one");
    git(dir, "commit", "--allow-empty", "-q", "-m", "feat: two");
    const tip = git(dir, "rev-parse", "HEAD");
    const undo = part(reportFor(dir, [run(T1, "task", "1")], {}, { began }), "To undo");
    expect(undo[0]).toBe(`- the whole story: \`git revert --no-edit ${began.slice(0, 7)}..${tip.slice(0, 7)}\``);
    expect(undo[1]?.startsWith(`- ${tip.slice(0, 7)} \`feat: two\``)).toBe(true);
    expect(undo[2]?.startsWith("- ")).toBe(true);
    expect(undo[2]).toContain("`feat: one`");
  });

  it("onloop2 AC-3: the reasons for no command keep ..HEAD", async () => {
    const dir = await storyRepo();
    const began = git(dir, "rev-parse", "HEAD");
    git(dir, "checkout", "-q", "-b", "other");
    git(dir, "commit", "--allow-empty", "-q", "-m", "on other");
    git(dir, "checkout", "-q", "feat/x");
    git(dir, "commit", "--allow-empty", "-q", "-m", "on feat");
    git(dir, "merge", "-q", "--no-ff", "-m", "merge other", "other");
    const undo = part(reportFor(dir, [run(T1, "task", "1")], {}, { began }), "To undo");
    expect(undo[0]).toBe(`- no command for the whole story: the range ${began.slice(0, 7)}..HEAD has a merge commit`);
  });
});

describe("onloop2 AC-11: the stop that a later run closes", () => {
  const stopped = (dir: string): void => {
    writeJournal(dir, E1, [step(), stopOf({ name: "review", reason: "the sum is wrong" })]);
    writeJournal(dir, F1, [step(), stopOf({ name: "blocked", reason: "cannot fix" })]);
    writeJournal(dir, E2, [step(), stopOf({ name: "review", reason: "again" })]);
  };

  it("onloop2 AC-11: end (stopped), fix (no state), end (started): the second end run closes the stop", async () => {
    const dir = await storyRepo();
    stopped(dir);
    const text = reportFor(dir, [run(E1, "end"), run(F1, "fix"), run(E2, "end")], { [E1]: { kind: "open" }, [E2]: { kind: "open" } });
    expect(part(text, "Decisions")).toContain(`- ${E1} (the end run), stop \`review\`: \`the sum is wrong\`; the end run ${E2} followed`);
  });

  it("onloop2 AC-11: an end run that follows a stopped end run closes its stop; a view broken counts as started", async () => {
    const dir = await storyRepo();
    stopped(dir);
    const text = reportFor(dir, [run(E1, "end"), run(E2, "end")], { [E1]: { kind: "open" }, [E2]: { kind: "broken", why: "bad state" } });
    const decisions = part(text, "Decisions");
    expect(decisions).toContain(`- ${E1} (the end run), stop \`review\`: \`the sum is wrong\`; the end run ${E2} followed`);
    expect(decisions).toContain(`- ${E2} (the end run), stop \`review\`: \`again\`; open`);
  });

  it("onloop2 AC-11: a stop with no later run that has a state is open and counts", async () => {
    const dir = await storyRepo();
    stopped(dir);
    const text = reportFor(dir, [run(E1, "end"), run(F1, "fix")], { [E1]: { kind: "open" } });
    expect(part(text, "Decisions")).toContain(`- ${E1} (the end run), stop \`review\`: \`the sum is wrong\`; open`);
    expect(head(text)).toContain("- open: 2 stops");
  });
});

describe("onloop2 AC-11: a decision that cannot be read", () => {
  const warning = `- ${T1}: a yes line of ${WF}/${T1}/journal.jsonl has a decision that cannot be read`;

  const reportOf = async (decisions: unknown, over: object = {}): Promise<string> => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step(), stopOf(), yesLine(decisions, over)]);
    return reportFor(dir, [run(T1, "task", "1")]);
  };

  const under = (text: string): string[] => {
    const decisions = part(text, "Decisions");
    return decisions.slice(decisions.findIndex((l) => l.startsWith(`- ${T1} (task 1), stop`)) + 1);
  };

  it("onloop2 AC-11: decisions that is not a list gives the line, no open stop, and the warning", async () => {
    const text = await reportOf("allow it");
    expect(under(text)).toEqual(["  - operator answered, and the decision cannot be read"]);
    expect(head(text)).toContain("- open: none");
    expect(part(text, "Warnings and what is not proven")).toContain(warning);
  });

  it("onloop2 AC-11: an element that is not an object comes after the decisions that can be read", async () => {
    const text = await reportOf([{ allowTest: ["a.test.ts"] }, "x"], { by: undefined });
    expect(under(text)).toEqual(["  - human allowed old tests: `a.test.ts`", "  - human answered, and the decision cannot be read"]);
    expect(head(text)).toContain("- open: none");
    expect(part(text, "Warnings and what is not proven")).toContain(warning);
  });

  it("onloop2 AC-11: an object of no good key gives the line", async () => {
    const text = await reportOf([{ moreUsd: 2 }, { allowTest: "a.test.ts", other: 1 }]);
    expect(under(text)).toEqual(["  - operator added money: $2.00", "  - operator answered, and the decision cannot be read"]);
    expect(part(text, "Warnings and what is not proven")).toContain(warning);
  });

  it("onloop2 AC-11: an empty list and an object with one good key say nothing new", async () => {
    const empty = await reportOf([]);
    expect(under(empty)).toEqual([]);
    expect(part(empty, "Warnings and what is not proven")).not.toContain(warning);
    const one = await reportOf([{ moreUsd: 1, junk: true }]);
    expect(under(one)).toEqual(["  - operator added money: $1.00"]);
    expect(part(one, "Warnings and what is not proven")).not.toContain(warning);
  });
});
