/** onloop1, task 2: `accept` and `resume` find out whose yes it is (the list `run.operatorAnswers`) and write it down. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { startCommand } from "../../src/commands/start.js";
import { operatorCovers, type Decides } from "../../src/guards/operator-yes.js";
import type { CallInfo, RoleAnswer } from "../../src/runner/types.js";
import { put, quiet, repo, workflows, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { commitFile, gatedRepo, handJournal, ID, ID2, runLine } from "./gate-fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";
import { commitFiles, forge, refusedResume } from "./resume-more-fixtures.js";
import { folderBytes, journalLines, journalOf, launch, resume, RID, stateOf } from "./resume-fixtures.js";
import { PLAN_ID, story, storyRepo } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const OPERATOR = { CLAUDECODE: "1" };
const A4 = (got: string): string => `gates.json run.operatorAnswers may hold only accept, allow-test and accept-norm; got ${got}. Money and a changed rule file always wait for a human. Fix .claude/gates.json.`;

interface Case {
  name: string;
  list?: unknown[];
  command: string;
  guaranteed: boolean;
  covered: boolean;
}

/** What the words of a table command decide: the program reads these from its options, the test reads them from the text. */
function decides(command: string, guaranteed: boolean): Decides {
  const words = command.split(" ");
  if (words[0] === "accept") return { accept: { guaranteed } };
  const after = (flag: string): string[] => words.flatMap((w, i) => (w === flag && words[i + 1] !== undefined ? [words[i + 1] ?? ""] : []));
  const ruleFile = after("--rule-file");
  return { resume: { allowTest: after("--allow-test"), acceptNorm: after("--accept-norm")[0], moreUsd: after("--more-usd")[0], ruleFile } };
}

const table = JSON.parse(readFileSync(new URL("../fixtures/onloop1-covered.json", import.meta.url), "utf8")) as Case[];

/** The list of `run.operatorAnswers` of the project, as the Owner would write it. */
function setList(dir: string, list: unknown): void {
  const file = join(dir, ".claude/gates.json");
  const gates = JSON.parse(readFileSync(file, "utf8")) as Json;
  writeFileSync(file, JSON.stringify({ ...gates, run: { ...(gates["run"] as Json), operatorAnswers: list } }, null, 2));
}

describe("onloop1 AC-3: the rule of a covered command", () => {
  it.each(table.map((c) => [c.name, c] as const))("onloop1 AC-3: table case: %s", (_name, c) => {
    expect(operatorCovers(c.list as string[] | undefined, decides(c.command, c.guaranteed))).toBe(c.covered);
  });
});

const markFile = (dir: string, id = ID): string => join(dir, ".agents", "accepted", `${id}.json`);
const markOf = (dir: string): Json => JSON.parse(readFileSync(markFile(dir), "utf8")) as Json;

/** A gated repo with a done run `ID` that made one commit, and the list of the settings. */
function doneRun(list?: unknown): string {
  const dir = gatedRepo();
  handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
  if (list !== undefined) setList(dir, list);
  return dir;
}

async function accept(dir: string, env: Record<string, string>, io: { popup?: boolean; yes?: boolean } = { popup: true }) {
  const lines: string[] = [];
  const asked: string[] = [];
  const code = await acceptCommand(ID, { projectDir: dir, out: (l) => lines.push(l), env, tty: false, ask: (q) => (asked.push(q), Promise.resolve("yes")), ...io });
  return { code, text: lines.join("\n"), asked };
}

describe("onloop1 AC-3: accept --popup", () => {
  it("onloop1 AC-3: a covered accept writes by operator, asks nothing, and a gated run after it is told so", async () => {
    const dir = doneRun(["accept"]);
    const r = await accept(dir, OPERATOR);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([]);
    expect(markOf(dir)["by"]).toBe("operator");
    const next = await runLine(dir, "plan", ID2, { after: ID });
    expect(next.calls[0]?.task.text).toContain("accepted by the operator");
  });

  it("onloop1 AC-3: a mark by a human that is already there does not change", async () => {
    const dir = doneRun(["accept"]);
    expect((await accept(dir, {}, { yes: true })).code).toBe(0);
    const before = readFileSync(markFile(dir), "utf8");
    const r = await accept(dir, OPERATOR);
    expect(r.code).toBe(0);
    expect(r.text).toContain("already accepted");
    expect(readFileSync(markFile(dir), "utf8")).toBe(before);
    expect(markOf(dir)["by"]).toBe("terminal");
  });

  it("onloop1 AC-3: a run with no guarantees is a popup yes, not the operator's", async () => {
    const dir = doneRun(["accept"]);
    const file = join(dir, ".claude/tmp/workflow-runs", ID, "journal.jsonl");
    const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);
    writeFileSync(file, lines.map((l) => JSON.stringify(l["type"] === "answer" ? { ...l, guaranteed: false } : l)).join("\n") + "\n");
    expect((await accept(dir, OPERATOR)).code).toBe(0);
    expect(markOf(dir)["by"]).toBe("popup");
  });

  it("onloop1 AC-3: a list without accept, or no list, writes popup", async () => {
    const other = doneRun(["allow-test"]);
    expect((await accept(other, OPERATOR)).code).toBe(0);
    expect(markOf(other)["by"]).toBe("popup");
    const none = doneRun();
    expect((await accept(none, OPERATOR)).code).toBe(0);
    expect(markOf(none)["by"]).toBe("popup");
  });

  it("onloop1 AC-3: a human at a terminal still writes terminal, also with the list", async () => {
    const dir = doneRun(["accept"]);
    expect((await accept(dir, {}, { yes: true })).code).toBe(0);
    expect(markOf(dir)["by"]).toBe("terminal");
  });
});

const info = (costUsd: number): CallInfo => ({ model: "opus", effort: null, turns: 1, calls: 1, costUsd, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: [] });
const said = (costUsd: number): RoleAnswer => ({ kind: "ok", call: info(costUsd) });
const STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "review", role: "code-reviewer" }, { step: "review2", role: "code-reviewer" }, { step: "commit" }];

/** A run that stopped at its money limit, with an old test committed; the stop is named `old-test`. */
async function stoppedRun(list?: unknown): Promise<string> {
  const dir = repo({ workflows: workflows(STEPS, { limitUsd: 0.01 }) });
  // The list is set before the run starts and is committed with the old test: gates.json is a rule file of the repo.
  if (list !== undefined) setList(dir, list);
  commitFiles(dir, { "a.test.js": "t\n" });
  const code: Play = () => {
    put(dir, "work.txt", "good\n");
    return { ...said(0.5), commit: { type: "feat", subject: "add the work" } };
  };
  await launch(dir, { implementer: [code] });
  forge(dir, { stop: { ...(stateOf(dir)["stop"] as Json), name: "old-test" } });
  return dir;
}

const yesLines = (dir: string): Json[] => journalLines(dir).filter((l) => l["type"] === "yes");
const review: Play = () => said(0.01);
const CLAUDE_ONLY = { human: OPERATOR, tty: false };
const ALLOW = { allowTest: ["a.test.js"], comment: "the old test is wrong now", popup: true };

describe("onloop1 AC-4: resume --popup", () => {
  it("onloop1 AC-4: a covered resume writes the yes line with by operator", async () => {
    const dir = await stoppedRun(["allow-test"]);
    await resume(dir, { "code-reviewer": [review] }, ALLOW, { io: CLAUDE_ONLY });
    expect(yesLines(dir)).toMatchObject([{ type: "yes", by: "operator", decisions: [{ allowTest: ["a.test.js"] }] }]);
  });

  it("onloop1 AC-4: a resume with a word that is missing in the list writes popup", async () => {
    const dir = await stoppedRun(["accept"]);
    await resume(dir, { "code-reviewer": [review] }, ALLOW, { io: CLAUDE_ONLY });
    expect(yesLines(dir)).toMatchObject([{ by: "popup" }]);
  });

  it("onloop1 AC-4: money with the covered decision is a popup yes", async () => {
    const dir = await stoppedRun(["allow-test"]);
    await resume(dir, { "code-reviewer": [review] }, { ...ALLOW, moreUsd: "0.50" }, { io: CLAUDE_ONLY });
    expect(yesLines(dir)).toMatchObject([{ by: "popup" }]);
  });

  it("onloop1 AC-4: a resume at a terminal writes terminal, also with the list", async () => {
    const dir = await stoppedRun(["allow-test"]);
    await resume(dir, { "code-reviewer": [review] }, { allowTest: ["a.test.js"] });
    expect(yesLines(dir)).toMatchObject([{ by: "terminal" }]);
  });
});

describe("onloop1 AC-12: --allow-test of the operator needs a comment", () => {
  const LINE = `--allow-test of the operator needs --comment "<why each old test must change>"`;

  it.each([
    ["no comment", undefined],
    ["a comment of spaces", "   "],
  ])("onloop1 AC-12: %s is refused, and nothing changes", async (_name, comment) => {
    const dir = await stoppedRun(["allow-test"]);
    const agents = folderBytes(dir, ".agents");
    const text = await refusedResume(dir, { allowTest: ["a.test.js"], popup: true, ...(comment === undefined ? {} : { comment }) }, { io: CLAUDE_ONLY });
    expect(text).toContain(LINE);
    expect(folderBytes(dir, ".agents")).toEqual(agents);
  });

  it("onloop1 AC-12: the line stands next to another refusal", async () => {
    const dir = await stoppedRun(["allow-test"]);
    const text = await refusedResume(dir, { allowTest: ["work.txt"], popup: true }, { io: CLAUDE_ONLY });
    expect(text).toContain(LINE);
    expect(text).toContain("work.txt");
  });

  it("onloop1 AC-12: a popup yes that the list does not cover needs no comment", async () => {
    const dir = await stoppedRun(["accept"]);
    const r = await resume(dir, { "code-reviewer": [review] }, { allowTest: ["a.test.js"], popup: true }, { io: CLAUDE_ONLY });
    expect(r.text).not.toContain(LINE);
  });
});

describe("onloop1 AC-11: a bad list is refused", () => {
  it("onloop1 AC-11: resume --popup refuses a string, writes nothing", async () => {
    const dir = await stoppedRun();
    setList(dir, "accept");
    const text = await refusedResume(dir, ALLOW, { io: CLAUDE_ONLY });
    expect(text).toContain(A4(`"accept"`));
  });

  it("onloop1 AC-11: accept --popup refuses a list with more-usd, also for a run that is accepted", async () => {
    const dir = doneRun(["accept", "more-usd"]);
    const r = await accept(dir, OPERATOR);
    expect(r.code).toBe(1);
    expect(r.text).toContain(A4(`["accept","more-usd"]`));
    expect(existsSync(markFile(dir))).toBe(false);
    setList(dir, ["accept"]);
    expect((await accept(dir, OPERATOR)).code).toBe(0);
    setList(dir, { accept: true });
    const again = await accept(dir, OPERATOR);
    expect(again.code).toBe(1);
    expect(again.text).toContain(A4(`{"accept":true}`));
  });

  it("onloop1 AC-11: start refuses a bad list and writes no run", async () => {
    const dir = roleRepo();
    setList(dir, "yes");
    const f = fake([doneWith(), reviewWith()]);
    const lines: string[] = [];
    const code = await startCommand("task", "x", { verify: "" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain(A4(`"yes"`));
    expect(existsSync(join(dir, ".claude/tmp/workflow-runs"))).toBe(false);
  });

  it("onloop1 AC-11: story refuses a bad list and writes nothing", async () => {
    const dir = await storyRepo();
    setList(dir, [1]);
    const before = folderBytes(dir, ".claude/tmp");
    const r = await story(dir, []);
    expect(r.code).toBe(1);
    expect(r.text).toContain(A4("[1]"));
    expect(folderBytes(dir, ".claude/tmp")).toEqual(before);
    expect(PLAN_ID).toMatch(/^r-/);
  });
});

describe("onloop1 AC-9: the callers that are no operator chat", () => {
  const RUN = { CLAUDECODE: "1", AGENT_STACK_RUN: "r-1" };

  it("onloop1 AC-9: accept --popup with AGENT_STACK_RUN set is refused with a full list, and no mark is written", async () => {
    const dir = doneRun(["accept", "allow-test", "accept-norm"]);
    const r = await accept(dir, RUN);
    expect(r.code).toBe(1);
    expect(r.text).toContain("AGENT_STACK_RUN is set here");
    expect(existsSync(markFile(dir))).toBe(false);
  });

  it("onloop1 AC-9: resume --popup with AGENT_STACK_RUN set is refused with a full list, and nothing is written", async () => {
    const dir = await stoppedRun(["accept", "allow-test", "accept-norm"]);
    const files = [journalOf(dir), join(dir, ".agents/accepted", `${RID}.tests.json`), join(dir, ".agents/accepted/norms.json")];
    const read = (): (string | null)[] => files.map((f) => (existsSync(f) ? readFileSync(f, "utf8") : null));
    const before = read();
    const text = await refusedResume(dir, ALLOW, { io: { human: RUN, tty: false } });
    expect(text).toContain("AGENT_STACK_RUN is set here");
    expect(read()).toEqual(before);
  });
});

describe("onloop1 AC-10: the old refusals stay", () => {
  it("onloop1 AC-10: accept --popup without CLAUDECODE is refused with the list", async () => {
    const dir = doneRun(["accept"]);
    const r = await accept(dir, {});
    expect(r.code).toBe(1);
    expect(r.text).toContain("--popup is for the operator chat of Claude Code");
    expect(existsSync(markFile(dir))).toBe(false);
  });

  it("onloop1 AC-10: a plain accept at a terminal with no list reads no settings", async () => {
    const dir = doneRun();
    setList(dir, "broken");
    expect((await accept(dir, {}, { yes: true })).code).toBe(0);
    expect(markOf(dir)["by"]).toBe("terminal");
  });
});

describe("onloop1 AC-15: old files read as before", () => {
  it("onloop1 AC-15: a mark with by popup or terminal is still a mark, and no list changes the text of a human's accept", async () => {
    const dir = doneRun();
    expect((await accept(dir, OPERATOR)).code).toBe(0);
    const next = await runLine(dir, "plan", ID2, { after: ID });
    expect(next.calls[0]?.task.text).toContain("accepted by a human");
    expect(next.calls[0]?.task.text).not.toContain("the operator");
    expect(writes).toBeTypeOf("function");
  });
});
