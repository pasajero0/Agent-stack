/** onloop1 AC-6, AC-13: the story report says what was decided and asked: the stops with their answers, the questions, the review notes, and the commits of a run outside the story. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { QUESTION_PREFIX } from "../../src/journal/journal.js";
import { prepareStory } from "../../src/runner/story-plan.js";
import type { RunView, StoryRun } from "../../src/runner/story-next.js";
import { reportLine } from "../../src/runner/story-report.js";
import type { StoryState } from "../../src/runner/story-state.js";
import { git } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, doneWith, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, runIds, story, storyRepo, task } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const WF = ".claude/tmp/workflow-runs";
const SPEC = "r-20261217-080000";
const T1 = "r-20261217-100001";
const T2 = "r-20261217-100002";
const E1 = "r-20261217-100003";
const F1 = "r-20261217-100004";
const E2 = "r-20261217-100005";
const blocked = doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] });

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

const step = (warnings: string[] = []): object => ({ type: "step", role: "implementer", seconds: 60, cost: 1, calls: 1, commit: null, warnings });
const stopOf = (over: object = {}): object => ({ type: "answer", kind: "stop", name: "old-test", reason: "a.test.ts changed", questions: [], warnings: [], ...over });
const doneAnswer: object = { type: "answer", kind: "done", warnings: [] };
const comment = (by: string | undefined, text: string, over: object = {}): object => ({ type: "comment", run: T1, ...(by === undefined ? {} : { by }), text, ...over });
const yes = (by: string | undefined, decisions: object[], over: object = {}): object => ({ type: "yes", run: T1, ...(by === undefined ? {} : { by }), decisions, ...over });

/** The report of a story whose state is made by hand: the views of runs that are not named are `none`, so only the journals, the marks and git speak. */
function reportFor(dir: string, runs: StoryRun[], over: Partial<StoryState> = {}, views: Record<string, RunView> = {}): string {
  const prepared = prepareStory(dir, PLAN_ID, null, undefined);
  if (!prepared.ok) throw new Error(prepared.reasons.join("; "));
  const st: StoryState = { version: 1, plan: PLAN_ID, branch: "feat/x", began: git(dir, "rev-parse", "HEAD"), byHand: [], runs, ...over };
  const line = reportLine({ dir, plan: prepared.plan, st, views, result: "story done" });
  expect(line).toMatch(/^report: /);
  return readFileSync(reportPath(dir), "utf8");
}

describe("onloop1 AC-6: the decisions and the questions", () => {
  it("onloop1 AC-6: the five headings stand in the order of the Contract, and an empty part says none", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), reviewWith()]);
    const text = readFileSync(reportPath(dir), "utf8");
    expect(text.split("\n").filter((l) => l.startsWith("## "))).toEqual(["## Done, point by point", "## Decisions", "## Questions and review notes", "## Warnings and what is not proven", "## To undo", "## Known limits"]);
    expect(part(text, "Questions and review notes")).toEqual(["- none"]);
    expect(head(text)).toContain("- open: none");
    expect(part(text, "Decisions")).toEqual([`- ${PLAN_ID} (plan), accepted: human`]);
  });

  it("onloop1 AC-6: an open question and an open stop are told and counted in the head", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [blocked]);
    expect(r.code).toBe(3);
    const id = runIds(dir)[0]!;
    const text = readFileSync(reportPath(dir), "utf8");
    expect(head(text)).toContain("- open: 1 question, 1 stop");
    const stop = part(text, "Decisions").find((l) => l.startsWith(`- ${id} (task 1), stop`)) ?? "";
    expect(stop.startsWith(`- ${id} (task 1), stop \`blocked\`: `)).toBe(true);
    expect(stop.endsWith("; open")).toBe(true);
    expect(part(text, "Questions and review notes")).toEqual([`- open question, ${id}: \`which key?\``]);
  });

  it("onloop1 AC-6: a stop with a review note, answered with a comment: the note and the answer are there", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [
      step(["review critical: the sum is wrong"]),
      stopOf({ warnings: ["review critical: the sum is wrong"] }),
      comment("operator", "the sum changes on purpose"),
      yes("operator", [{ allowTest: ["a.test.ts", "b.test.ts"] }]),
    ]);
    const text = reportFor(dir, [run(T1, "task", "1")]);
    const decisions = part(text, "Decisions");
    const at = decisions.indexOf(`- ${T1} (task 1), stop \`old-test\`: \`a.test.ts changed\``);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(decisions.slice(at + 1, at + 3)).toEqual(["  - operator answered: `the sum changes on purpose`", "  - operator allowed old tests: `a.test.ts`, `b.test.ts`"]);
    expect(part(text, "Questions and review notes")).toEqual([`- review note, ${T1}: \`review critical: the sum is wrong\``]);
    expect(head(text)).toContain("- open: none");
  });

  it("onloop1 AC-6: a plain resume with no comment says went on with no recorded answer", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step(), stopOf(), step(), doneAnswer]);
    const decisions = part(reportFor(dir, [run(T1, "task", "1")]), "Decisions");
    expect(decisions).toContain(`- ${T1} (task 1), stop \`old-test\`: \`a.test.ts changed\`; went on with no recorded answer`);
  });

  it("onloop1 AC-6: a resume with a comment that was killed before its answer line: the question is answered", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step([`${QUESTION_PREFIX}which key?`]), stopOf({ questions: ["which key?"], warnings: [`${QUESTION_PREFIX}which key?`] }), comment("human", "use key A")]);
    const text = reportFor(dir, [run(T1, "task", "1")]);
    expect(part(text, "Questions and review notes")).toEqual([`- answered question, ${T1}: \`which key?\``]);
    const decisions = part(text, "Decisions");
    expect(decisions).toContain("  - answered from outside Claude Code: `use key A`");
    expect(head(text)).toContain("- open: none");
  });

  it("onloop1 AC-6: a killed run that asked a question in a step line and has no answer line: the question is open", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step([`${QUESTION_PREFIX}which key?`])]);
    const text = reportFor(dir, [run(T1, "task", "1")]);
    expect(part(text, "Questions and review notes")).toEqual([`- open question, ${T1}: \`which key?\``]);
    expect(head(text)).toContain("- open: 1 question");
    expect(head(text).join("\n")).not.toContain("stop");
  });

  it("onloop1 AC-6: a decision given to a killed run and to an aborted run stands under its own word", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step(), comment("operator", "go on"), step()]);
    writeJournal(dir, T2, [step(), { type: "answer", kind: "aborted", warnings: [] }, yes("operator", [{ moreUsd: 2 }])]);
    const decisions = part(reportFor(dir, [run(T1, "task", "1"), run(T2, "task", "2")]), "Decisions");
    const at = decisions.indexOf(`- ${T1} (task 1), ended with no answer line`);
    expect(decisions.slice(at, at + 2)).toEqual([`- ${T1} (task 1), ended with no answer line`, "  - operator answered: `go on`"]);
    const other = decisions.indexOf(`- ${T2} (task 2), aborted`);
    expect(decisions.slice(other, other + 2)).toEqual([`- ${T2} (task 2), aborted`, "  - operator added money: $2.00"]);
  });

  it("onloop1 AC-6: a stopped end run, then a commit by hand and a new end run: the stop is not open; the red end run and the fix run after it", async () => {
    const dir = await storyRepo();
    writeJournal(dir, E1, [step(), stopOf({ name: "review", reason: "the sum is wrong" })]);
    writeJournal(dir, F1, [step(), stopOf({ name: "blocked", reason: "cannot fix" })]);
    writeJournal(dir, E2, [step(), stopOf({ name: "review", reason: "again" })]);
    const open: RunView = { kind: "open" };
    const decisions = part(reportFor(dir, [run(T1, "task", "1"), run(E1, "end"), run(F1, "fix"), run(E2, "end")], {}, { [E1]: open, [F1]: open, [E2]: open }), "Decisions");
    expect(decisions).toContain(`- ${E1} (the end run), stop \`review\`: \`the sum is wrong\`; the fix run ${F1} followed`);
    expect(decisions).toContain(`- ${F1} (the fix run), stop \`blocked\`: \`cannot fix\`; the end run ${E2} followed`);
    expect(decisions).toContain(`- ${E2} (the end run), stop \`review\`: \`again\`; open`);
  });

  it("onloop1 AC-6: a stop of a run that --from forgot says forgotten by --from, and is not open", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step(), stopOf()]);
    const text = reportFor(dir, [run(T2, "task", "1")], { forgotten: [run(T1, "task", "1")] });
    expect(part(text, "Decisions")).toContain(`- ${T1} (task 1), stop \`old-test\`: \`a.test.ts changed\`; forgotten by --from`);
    expect(head(text)).toContain("- open: none");
  });

  it("onloop1 AC-6: a decision of a human and then of the operator in one run, each with its author; a line with no by is a human's", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [
      step(),
      stopOf(),
      comment(undefined, "first"),
      yes("popup", [{ allowTest: ["a.test.ts"] }]),
      step(),
      stopOf({ name: "attempts-used", reason: "three tries" }),
      comment("operator", "second"),
      yes("operator", [{ ruleFiles: ["gates.json"] }]),
      yes(undefined, [{ moreUsd: 3.5 }]),
    ]);
    const decisions = part(reportFor(dir, [run(T1, "task", "1")]), "Decisions");
    const first = decisions.indexOf(`- ${T1} (task 1), stop \`old-test\`: \`a.test.ts changed\``);
    expect(decisions.slice(first + 1, first + 3)).toEqual(["  - answered from outside Claude Code: `first`", "  - human allowed old tests: `a.test.ts`"]);
    const second = decisions.indexOf(`- ${T1} (task 1), stop \`attempts-used\`: \`three tries\``);
    expect(decisions.slice(second + 1, second + 4)).toEqual(["  - operator answered: `second`", "  - operator changed rule files: `gates.json`", "  - human added money: $3.50"]);
  });

  it("onloop1 AC-6: an accepted norm shows its reason and its entries of norms.json, each with its author", async () => {
    const dir = await storyRepo();
    mkdirSync(join(dir, ".agents/accepted"), { recursive: true });
    const entry = { name: "maxFileLines", file: "src/big.ts", value: 450, branch: "feat/x", run: T1, reason: "one table", time: "2026-12-17T10:00:00.000Z", by: "operator" };
    writeFileSync(join(dir, ".agents/accepted/norms.json"), JSON.stringify({ version: 1, accepted: [entry, { ...entry, name: "maxLines", file: undefined, value: 9, reason: "other" }] }));
    writeJournal(dir, T1, [step(), stopOf({ name: "norms", reason: "src/big.ts is 450" }), yes("operator", [{ acceptNorm: "one table" }])]);
    const decisions = part(reportFor(dir, [run(T1, "task", "1")]), "Decisions");
    const at = decisions.indexOf("  - operator accepted a broken norm: `one table`");
    expect(at).toBeGreaterThan(0);
    expect(decisions[at + 1]).toBe("    - entry of norms.json: `maxFileLines src/big.ts is 450`, by operator");
    expect(decisions.join("\n")).not.toContain("other");
  });

  it("onloop1 AC-6: an unknown by never fails the report: it is told under the warnings with its file", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [step(), stopOf(), comment("robot", "x"), yes(undefined, [{ moreUsd: 1 }], { by: 5 })]);
    const marks = join(dir, ".agents/accepted", `${PLAN_ID}.json`);
    const mark = JSON.parse(readFileSync(marks, "utf8")) as object;
    writeFileSync(marks, JSON.stringify({ ...mark, by: "robot" }));
    const text = reportFor(dir, [run(T1, "task", "1")]);
    const warn = part(text, "Warnings and what is not proven");
    expect(warn).toContain(`- ${T1}: a comment line of ${WF}/${T1}/journal.jsonl has the unknown author "robot"`);
    expect(warn).toContain(`- ${T1}: a yes line of ${WF}/${T1}/journal.jsonl has the unknown author 5`);
    expect(warn).toContain(`- ${PLAN_ID}: its mark .agents/accepted/${PLAN_ID}.json has the unknown author "robot"`);
    expect(part(text, "Decisions")).toContain("  - unknown author answered: `x`");
  });

  it("onloop1 AC-6: a comment with a line break, ## Decisions, <!-- and backticks stays one code span", async () => {
    const dir = await storyRepo();
    const said = "a\nb ## Decisions <!-- `x` ``y``";
    writeJournal(dir, T1, [step(), stopOf(), comment("operator", said)]);
    const text = reportFor(dir, [run(T1, "task", "1")]);
    expect(part(text, "Decisions")).toContain("  - operator answered: ``` a b ## Decisions <!-- `x` ``y`` ```");
    expect(text.split("\n").filter((l) => l === "## Decisions")).toHaveLength(1);
  });

  it("onloop1 AC-6: the decisions come in the order of time, and the marks of the spec run and the plan run are told", async () => {
    const dir = await storyRepo();
    writeJournal(dir, PLAN_ID, [{ type: "answer", workflow: "plan", kind: "done", after: SPEC, warnings: [] }]);
    writeJournal(dir, SPEC, [step(), doneAnswer]);
    const sha = git(dir, "rev-parse", "HEAD");
    writeFileSync(join(dir, ".agents/accepted", `${SPEC}.json`), JSON.stringify({ run: SPEC, workflow: "spec", commits: [sha], files: [], time: "2020-01-01T00:00:00.000Z", by: "operator" }));
    writeJournal(dir, T1, [step(), stopOf({ time: "2030-01-01T00:00:00.000Z" })]);
    writeJournal(dir, T2, [step(), stopOf({ name: "blocked", reason: "earlier", time: "2029-01-01T00:00:00.000Z" })]);
    const decisions = part(reportFor(dir, [run(T1, "task", "1"), run(T2, "task", "2")]), "Decisions");
    expect(decisions.map((l) => l.split(",")[0])).toEqual([`- ${SPEC} (spec)`, `- ${PLAN_ID} (plan)`, `- ${T2} (task 2)`, `- ${T1} (task 1)`]);
    expect(decisions[0]).toBe(`- ${SPEC} (spec), accepted: operator`);
    expect(decisions[1]).toBe(`- ${PLAN_ID} (plan), accepted: human`);
  });
});

describe("onloop1 AC-13: what cannot be read in the decisions is told", () => {
  it("onloop1 AC-13: a mark and a norms file that cannot be read are told, and the rest of the report stays", async () => {
    const dir = await storyRepo();
    writeJournal(dir, PLAN_ID, [{ type: "answer", workflow: "plan", kind: "done", after: SPEC, warnings: [] }]);
    writeJournal(dir, SPEC, [step(), doneAnswer]);
    writeFileSync(join(dir, ".agents/accepted", `${SPEC}.json`), "{ not json");
    writeFileSync(join(dir, ".agents/accepted/norms.json"), "{ not json");
    writeJournal(dir, T1, [step(), stopOf(), yes("operator", [{ acceptNorm: "why" }])]);
    const text = reportFor(dir, [run(T1, "task", "1")]);
    const warn = part(text, "Warnings and what is not proven");
    expect(warn.some((l) => l.startsWith(`- ${SPEC}: the mark .agents/accepted/${SPEC}.json cannot be read`))).toBe(true);
    expect(warn.some((l) => l.includes("the accepted norms file") && l.includes("cannot be read"))).toBe(true);
    expect(part(text, "Decisions")).toContain("  - operator accepted a broken norm: `why`");
    expect(part(text, "To undo").length).toBeGreaterThan(0);
  });
});

describe("onloop1 AC-6: the commits of To undo", () => {
  it("onloop1 AC-6: a commit with the trailer of a run outside the story is told so; a commit with no trailer or a bad one is by hand", async () => {
    const dir = await storyRepo();
    const commit = (file: string, ...message: string[]): string => {
      writeFileSync(join(dir, file), `${file}\n`);
      git(dir, "add", file);
      git(dir, "commit", "-q", ...message.flatMap((m) => ["-m", m]));
      return git(dir, "rev-parse", "--short=7", "HEAD");
    };
    const first = await story(dir, [...task(1), blocked]);
    expect(first.code).toBe(3);
    const outside = commit("one.txt", "fix: repair one", "Run: r-20261217-111111");
    const bare = commit("two.txt", "fix: repair two");
    const odd = commit("three.txt", "fix: repair three", "Run: not-a-run");
    const r = await story(dir, [...task(2), reviewWith()], { from: "2" });
    expect(r.code).toBe(0);
    const undo = part(readFileSync(reportPath(dir), "utf8"), "To undo");
    expect(undo).toContain(`- ${outside} \`fix: repair one\`: run r-20261217-111111, not of this story`);
    expect(undo).toContain(`- ${bare} \`fix: repair two\`: by hand`);
    expect(undo).toContain(`- ${odd} \`fix: repair three\`: by hand`);
  });
});
