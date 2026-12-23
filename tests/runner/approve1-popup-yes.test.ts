/** approve1, task 2: `accept` and `resume` take `--popup`, and the mark and the journal say how the yes came. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { statsCommand } from "../../src/commands/stats.js";
import { gateCheck } from "../../src/guards/acceptance-mark.js";
import type { CallInfo, RoleAnswer } from "../../src/runner/types.js";
import { put, repo, workflows, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { commitFile, gatedRepo, handJournal, ID } from "./gate-fixtures.js";
import { BROKEN_LINES, commitFiles, fakeHealth, forge, refusedResume } from "./resume-more-fixtures.js";
import { folderBytes, journalLines, journalOf, launch, resume, RID, stateOf } from "./resume-fixtures.js";

const scratch: string[] = [];
afterEach(() => {
  cleanProjects();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

const POPUP = { CLAUDECODE: "1" };
const markFile = (dir: string, id = ID): string => join(dir, ".agents", "accepted", `${id}.json`);

/** A gated repo with a done run `ID` that made one commit. */
function doneRun(): string {
  const dir = gatedRepo();
  handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
  return dir;
}

async function accept(dir: string, env: Record<string, string>, io: { popup?: boolean; yes?: boolean; tty?: boolean; ask?: (q: string) => Promise<string> }) {
  const lines: string[] = [];
  const code = await acceptCommand(ID, { projectDir: dir, out: (l) => lines.push(l), env, ...io });
  return { code, text: lines.join("\n") };
}

const markOf = (dir: string): Json => JSON.parse(readFileSync(markFile(dir), "utf8")) as Json;

describe("approve1 AC-3: accept --popup", () => {
  it("approve1 AC-3: a popup accept in the operator chat writes the mark with by popup, asks nothing, and needs no terminal", async () => {
    const dir = doneRun();
    const asked: string[] = [];
    const r = await accept(dir, POPUP, { popup: true, tty: false, ask: (q) => (asked.push(q), Promise.resolve("yes")) });
    expect(r.code).toBe(0);
    expect(asked).toEqual([]);
    const mark = markOf(dir);
    expect(mark["by"]).toBe("popup");
    // `by` comes after `time`.
    const keys = Object.keys(mark);
    expect(keys.indexOf("by")).toBe(keys.indexOf("time") + 1);
  });

  it("approve1 AC-3: Type yes: and --yes each write the mark with by terminal", async () => {
    const typed = doneRun();
    expect((await accept(typed, {}, { tty: true, ask: () => Promise.resolve("yes") })).code).toBe(0);
    expect(markOf(typed)["by"]).toBe("terminal");
    const flag = doneRun();
    expect((await accept(flag, {}, { yes: true, tty: false })).code).toBe(0);
    expect(markOf(flag)["by"]).toBe("terminal");
  });

  it("approve1 AC-3: a mark with no by is still read by a gated start", async () => {
    const dir = doneRun();
    await accept(dir, {}, { yes: true });
    const { by: _by, ...old } = markOf(dir);
    put(dir, `.agents/accepted/${ID}.json`, JSON.stringify(old));
    expect(gateCheck(dir, "plan", ["spec"], { run: ID })).toMatchObject({ mark: { run: ID } });
  });
});

const info = (costUsd: number): CallInfo => ({ model: "opus", effort: null, turns: 1, calls: 1, costUsd, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: [] });
const said = (costUsd: number): RoleAnswer => ({ kind: "ok", call: info(costUsd) });
const review = (costUsd: number): Play => () => said(costUsd);
const STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "review", role: "code-reviewer" }, { step: "review2", role: "code-reviewer" }, { step: "commit" }];

/** A run that stopped at its money limit, with an old test committed; the stop is named `old-test`, so `--allow-test` is allowed with `--more-usd`. */
async function stoppedTwice(): Promise<string> {
  const dir = repo({ workflows: workflows(STEPS, { limitUsd: 0.01 }) });
  commitFiles(dir, { "a.test.js": "t\n" });
  const code: Play = () => {
    put(dir, "work.txt", "good\n");
    return { ...said(0.5), commit: { type: "feat", subject: "add the work" } };
  };
  const first = await launch(dir, { implementer: [code] });
  expect(first.answer).toMatchObject({ kind: "stop", name: "cost-limit" });
  const state = stateOf(dir);
  forge(dir, { stop: { ...(state["stop"] as Json), name: "old-test" } });
  return dir;
}

const yesLines = (dir: string): Json[] => journalLines(dir).filter((l) => l["type"] === "yes");
const names = (dir: string): string[] => Object.keys(folderBytes(dir, ".agents")).sort();
const TWO = { allowTest: ["a.test.js"], moreUsd: "0.50" };

describe("approve1 AC-4: resume --popup writes the decisions and one yes line", () => {
  it("approve1 AC-4: a popup resume with --allow-test and --more-usd writes the files of a terminal resume and one yes line", async () => {
    const popup = await stoppedTwice();
    const asked: string[] = [];
    const r = await resume(popup, { "code-reviewer": [review(0.01)] }, { ...TWO, popup: true }, { io: { human: POPUP, tty: false, ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(r.text).not.toContain("refused");
    expect(asked).toEqual([]);
    const terminal = await stoppedTwice();
    await resume(terminal, { "code-reviewer": [review(0.01)] }, TWO);
    expect(names(popup)).toEqual(names(terminal));
    const lines = yesLines(popup);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ type: "yes", run: RID, by: "popup", decisions: [{ allowTest: ["a.test.js"] }, { moreUsd: 0.5 }] });
    expect(yesLines(terminal)[0]).toMatchObject({ by: "terminal" });
  });

  it("approve1 AC-4: a terminal resume with --accept-norm writes the yes line with by terminal", async () => {
    const dir = repo({ workflows: workflows([{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"] }, { step: "commit" }]) });
    fakeHealth(dir, BROKEN_LINES);
    expect((await launch(dir, { implementer: [writes(dir)] })).answer.kind).toBe("stop");
    const r = await resume(dir, {}, { acceptNorm: " one table " });
    expect(r.code).toBe(0);
    expect(yesLines(dir)).toMatchObject([{ type: "yes", by: "terminal", decisions: [{ acceptNorm: "one table" }] }]);
    const money = await stoppedTwice();
    await resume(money, { "code-reviewer": [review(0.01)] }, { moreUsd: "0.50" });
    expect(yesLines(money)).toMatchObject([{ by: "terminal", decisions: [{ moreUsd: 0.5 }] }]);
  });

  it("approve1 AC-4: a resume with no decision writes no yes line, and stats prints no skipped line for a yes line", async () => {
    const dir = repo();
    await launch(dir, { implementer: [() => ({ kind: "blocked", reason: "no key", questions: [] })] });
    await resume(dir, { implementer: [writes(dir)] }, {});
    expect(yesLines(dir)).toEqual([]);
    const money = await stoppedTwice();
    await resume(money, { "code-reviewer": [review(0.01)] }, { ...TWO, popup: true }, { io: { human: POPUP, tty: false } });
    expect(yesLines(money)).toHaveLength(1);
    const out: string[] = [];
    await statsCommand({}, { projectDir: money, out: (l) => out.push(l) });
    expect(out.join("\n")).not.toContain("skipped line");
  });
});

const FORGED = `.agents/accepted/${RID}.tests.json`;
const forgePermission = (dir: string): Play => () => {
  put(dir, FORGED, JSON.stringify({ version: 1, run: RID, paths: ["a.test.js"], time: "now" }));
  return { kind: "ok" };
};
const CLAUDE_ONLY = { human: POPUP, tty: false };

describe("approve1 AC-6: --rule-file is the yes to the changed rule files", () => {
  it("approve1 AC-6: a wrong --rule-file set is refused with the exact command, and nothing changes", async () => {
    const dir = repo();
    await launch(dir, { implementer: [forgePermission(dir)] });
    const text = await refusedResume(dir, { popup: true, ruleFile: ["other.md"] }, { io: CLAUDE_ONLY });
    expect(text).toContain(`the changed rule files are not the --rule-file paths; run: agent-stack resume ${RID} --rule-file ${FORGED} --popup`);
  });

  it("approve1 AC-6: changed rule files and no --rule-file are refused with the exact command", async () => {
    const dir = repo();
    await launch(dir, { implementer: [forgePermission(dir)] });
    const text = await refusedResume(dir, { popup: true }, { io: CLAUDE_ONLY });
    expect(text).toContain(`run: agent-stack resume ${RID} --rule-file ${FORGED} --popup`);
  });

  it("approve1 AC-6: the exact set goes on with no question, and the yes line holds the rule files", async () => {
    const dir = repo();
    await launch(dir, { implementer: [forgePermission(dir)] });
    const r = await resume(dir, { implementer: [writes(dir)] }, { popup: true, ruleFile: [FORGED] }, { io: { ...CLAUDE_ONLY, ask: () => Promise.reject(new Error("asked")) } });
    expect(r.code).toBe(0);
    expect(yesLines(dir)).toMatchObject([{ by: "popup", decisions: [{ ruleFiles: [FORGED] }] }]);
  });

  it("approve1 AC-6: a --rule-file when no rule file changed is refused, with no --rule-file in the command", async () => {
    const dir = repo();
    await launch(dir, { implementer: [() => ({ kind: "blocked", reason: "no key", questions: [] })] });
    const text = await refusedResume(dir, { popup: true, ruleFile: ["x.md"] }, { io: CLAUDE_ONLY });
    expect(text).toContain(`run: agent-stack resume ${RID} --popup`);
  });
});

describe("approve1 AC-11: the refusals of --popup", () => {
  /** A temp folder that the test removes. */
  const folder = (): string => {
    const d = mkdtempSync(join(tmpdir(), "approve1-"));
    scratch.push(d);
    return d;
  };

  it.each([
    ["AGENT_STACK_RUN", { CLAUDECODE: "1", AGENT_STACK_RUN: "r-1" }],
    ["AGENT_STACK_OWNER", { CLAUDECODE: "1", AGENT_STACK_OWNER: "t" }],
  ])("approve1 AC-11: a popup accept with %s set gets the old line, with no --popup in it", async (_name, env) => {
    const dir = doneRun();
    const r = await accept(dir, env, { popup: true, tty: false });
    expect(r.code).toBe(1);
    expect(r.text).toContain("open a new terminal of your own and run:");
    expect(r.text).not.toContain("--popup");
    expect(existsSync(markFile(dir))).toBe(false);
  });

  it("approve1 AC-11: a popup accept without CLAUDECODE is refused, and no mark is written", async () => {
    const dir = doneRun();
    const r = await accept(dir, {}, { popup: true, tty: true });
    expect(r.code).toBe(1);
    expect(r.text).toContain("--popup is for the operator chat of Claude Code");
    expect(existsSync(markFile(dir))).toBe(false);
  });

  it("approve1 AC-11: a popup resume with a run variable, or without CLAUDECODE, writes nothing", async () => {
    const dir = await stoppedTwice();
    const before = folderBytes(dir, ".claude/tmp/workflow-runs");
    const agents = names(dir);
    const run = await refusedResume(dir, TWO_POPUP, { io: { human: { CLAUDECODE: "1", AGENT_STACK_RUN: "r-1" }, tty: false } });
    expect(run).not.toContain("--popup");
    const none = await refusedResume(dir, TWO_POPUP, { io: { human: {}, tty: true } });
    expect(none).toContain("--popup is for the operator chat of Claude Code");
    const bare = await refusedResume(dir, { popup: true }, { io: { human: {}, tty: true } });
    expect(bare).toContain("--popup is for the operator chat of Claude Code");
    expect(folderBytes(dir, ".claude/tmp/workflow-runs")).toEqual(before);
    expect(names(dir)).toEqual(agents);
    expect(readFileSync(journalOf(dir), "utf8")).not.toContain('"type":"yes"');
  });

  it("approve1 AC-11: --rule-file without --popup is refused first, even for a run that does not exist", async () => {
    const dir = folder();
    const r = await resume(dir, {}, { ruleFile: ["a.md"] }, { id: "r-20260101-000000", io: { human: POPUP, tty: false } });
    expect(r.code).toBe(1);
    expect(r.text).toContain("--rule-file goes only with --popup; in your own terminal, run the resume without --rule-file and answer yes to the changed rule files");
    expect(r.text).not.toContain("unknown");
    expect(existsSync(join(dir, ".agents"))).toBe(false);
  });
});

const TWO_POPUP = { ...TWO, popup: true };
