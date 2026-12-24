/** onloop2, task 3: the records of an answer keep each author and each reason (--accept-norm, --allow-test with --comment, the accepted line). */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { currentBranch } from "../../src/adapters/git/git.js";
import { acceptedLine, readMark } from "../../src/guards/acceptance-mark.js";
import { addAccepted, readAccepted } from "../../src/guards/accepted-norms.js";
import { readAllowed } from "../../src/guards/allowed-tests.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import { prepareStory } from "../../src/runner/story-plan.js";
import { reportLine } from "../../src/runner/story-report.js";
import type { StoryRun } from "../../src/runner/story-next.js";
import type { StoryState } from "../../src/runner/story-state.js";
import { git, put, repo, workflows, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { commitFile, gatedRepo, handJournal, ID } from "./gate-fixtures.js";
import { BROKEN_LINES, commitFiles, fakeHealth, refusedResume } from "./resume-more-fixtures.js";
import { fakeDeps, folderBytes, journalLines, journalOf, launch, resume, RID, stateFileOf, stateOf } from "./resume-fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo, valueAfter } from "./role-fixtures.js";
import { PLAN_ID, storyRepo } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const CHAT = { CLAUDECODE: "1" };
const NORMS = ".agents/accepted/norms.json";
const WF = ".claude/tmp/workflow-runs";
const T1 = "r-20261217-100001";
const STEPS = [{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"] }, { step: "commit" }];
const TWO_LINES = [...BROKEN_LINES.slice(0, 3), "  maxDepth           9    limit 5      BROKEN", "SLO broken: maxFileLines maxDepth — fix the code"];

const yesLines = (dir: string): Json[] => journalLines(dir).filter((l) => l["type"] === "yes");
const entriesOf = (dir: string) => {
  const read = readAccepted(dir);
  if ("why" in read) throw new Error(read.why);
  return read.entries;
};

/** A run that stopped with `norms`. `before` is written to norms.json before the run starts. */
async function normsStop(lines: string[], before: { name: string; file?: string; value: number }[] = [], list?: string[]): Promise<string> {
  const dir = repo({ workflows: workflows(STEPS) });
  fakeHealth(dir, lines);
  if (list !== undefined) setList(dir, list);
  if (before.length > 0) addAccepted(dir, before, { branch: currentBranch(dir) ?? "", run: "r-old", reason: "old reason", by: "operator" });
  const { answer } = await launch(dir, { implementer: [writes(dir)] });
  expect(answer.kind === "stop" && answer.name).toBe("norms");
  return dir;
}

/** The list of `run.operatorAnswers`, written into the rule file before a run starts. */
function setList(dir: string, list: unknown): void {
  const file = join(dir, ".claude/gates.json");
  const gates = JSON.parse(readFileSync(file, "utf8")) as { run?: object };
  gates.run = Object.assign({}, gates.run, { operatorAnswers: list });
  writeFileSync(file, JSON.stringify(gates));
}

describe("onloop2 AC-4: --accept-norm writes only what is not accepted yet", () => {
  it("onloop2 AC-4: a second --accept-norm keeps the older entry word for word, writes only the new measure, and the yes line holds norms", async () => {
    const dir = await normsStop(TWO_LINES, [{ name: "maxFileLines", file: "src/big.ts", value: 450 }]);
    const older = entriesOf(dir);
    const r = await resume(dir, {}, { acceptNorm: "one table" });
    expect(r.code).toBe(0);
    const now = entriesOf(dir);
    expect(now).toHaveLength(2);
    expect(now[0]).toEqual(older[0]);
    expect(now[0]).toMatchObject({ by: "operator", run: "r-old", reason: "old reason" });
    expect(now[1]).toMatchObject({ name: "maxDepth", value: 9, run: RID, reason: "one table" });
    expect(now[1]?.by).toBeUndefined();
    expect(yesLines(dir)).toMatchObject([{ decisions: [{ acceptNorm: "one table", norms: ["maxDepth is 9"] }] }]);
  });

  it("onloop2 AC-4: a value that grew over its accepted value gets a new entry with the new value", async () => {
    const dir = await normsStop(BROKEN_LINES, [{ name: "maxFileLines", file: "src/big.ts", value: 400 }]);
    const r = await resume(dir, {}, { acceptNorm: "one table" });
    expect(r.code).toBe(0);
    expect(entriesOf(dir)).toMatchObject([{ name: "maxFileLines", file: "src/big.ts", value: 450, run: RID, reason: "one table" }]);
    expect(yesLines(dir)).toMatchObject([{ decisions: [{ acceptNorm: "one table", norms: ["maxFileLines src/big.ts is 450"] }] }]);
  });
});

describe("onloop2 AC-13: nothing is left to accept", () => {
  it("onloop2 AC-13: each measure accepted already is refused with exit 1, and nothing is written", async () => {
    const dir = await normsStop(BROKEN_LINES);
    addAccepted(dir, [{ name: "maxFileLines", file: "src/big.ts", value: 450 }], { branch: currentBranch(dir) ?? "", run: "r-old", reason: "old reason" });
    const norms = readFileSync(join(dir, NORMS), "utf8");
    const journal = readFileSync(journalOf(dir), "utf8");
    const state = readFileSync(stateFileOf(dir), "utf8");
    const text = await refusedResume(dir, { acceptNorm: "again" });
    expect(text).toContain(`every broken norm is accepted already on this branch; go on with agent-stack resume ${RID}, with no --accept-norm`);
    expect(readFileSync(join(dir, NORMS), "utf8")).toBe(norms);
    expect(readFileSync(journalOf(dir), "utf8")).toBe(journal);
    expect(readFileSync(stateFileOf(dir), "utf8")).toBe(state);
  });

  it("onloop2 AC-13: the report shows the norms of the yes line under the accepted norm, each with the author of the yes line, and reads no norms.json", async () => {
    const dir = await storyRepo();
    writeFileSync(join(dir, NORMS), "{ not json");
    const norms = ["maxFileLines src/big.ts is 450", "maxDepth is 9"];
    writeJournal(dir, T1, [stopOf(), { type: "yes", run: T1, by: "operator", decisions: [{ acceptNorm: "one table", norms }] }]);
    const text = reportFor(dir, [{ id: T1, kind: "task", task: "1" }]);
    expect(text).toContain("  - operator accepted a broken norm: `one table`");
    expect(text).toContain("    - entry of norms.json: `maxFileLines src/big.ts is 450`, by operator");
    expect(text).toContain("    - entry of norms.json: `maxDepth is 9`, by operator");
    expect(text).not.toContain("the accepted norms file");
  });

  it("onloop2 AC-13: a yes line with no norms (version 0.7.3) is read by the run and the reason", async () => {
    const dir = await storyRepo();
    const entry = { name: "maxFileLines", file: "src/big.ts", value: 450, branch: "feat/x", run: T1, reason: "one table", time: "2026-12-17T10:00:00.000Z", by: "operator" };
    writeFileSync(join(dir, NORMS), JSON.stringify({ version: 1, accepted: [entry, { ...entry, name: "other", reason: "else" }, { ...entry, name: "third", run: "r-x" }] }));
    writeJournal(dir, T1, [stopOf(), { type: "yes", run: T1, by: "human", decisions: [{ acceptNorm: "one table" }] }]);
    const text = reportFor(dir, [{ id: T1, kind: "task", task: "1" }]);
    expect(text).toContain("    - entry of norms.json: `maxFileLines src/big.ts is 450`, by operator");
    expect(text).not.toContain("other is");
    expect(text).not.toContain("third is");
  });
});

/** A report of a story whose state is made by hand. */
function reportFor(dir: string, runs: StoryRun[]): string {
  const prepared = prepareStory(dir, PLAN_ID, null, undefined);
  if (!prepared.ok) throw new Error(prepared.reasons.join("; "));
  const began = git(dir, "rev-parse", "HEAD");
  const st: StoryState = { version: 1, plan: PLAN_ID, branch: "feat/x", began, byHand: [], runs };
  const said = reportLine({ dir, plan: prepared.plan, st, views: {}, result: "story done" });
  expect(said.startsWith("report: ")).toBe(true);
  return readFileSync(join(dir, WF, `story-${PLAN_ID}.report.md`), "utf8");
}

function writeJournal(dir: string, id: string, lines: object[]): void {
  const folder = join(dir, WF, id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "journal.jsonl"), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
}

const stopOf = (): object => ({ type: "answer", kind: "stop", name: "norms", reason: "src/big.ts is 450", questions: [], warnings: [] });

describe("onloop2 AC-5 and AC-14: the attempt of --allow-test with --comment", () => {
  const OLD = "a.test.js";
  const changing = { ...doneWith(), writes: { [OLD]: "changed\n", "work.txt": "good\n" } };
  const red = reviewWith({ findings: [{ severity: "critical", text: "the sum is wrong" }] });
  const jobOf = (dir: string) => ({ projectDir: dir, workflow: "task", task: { id: RID, text: "Write the work file", verify: "grep -q good work.txt" }, journal: journalOf(dir), stateFile: stateFileOf(dir) });

  async function stopped(responses: unknown[]): Promise<string> {
    const dir = roleRepo();
    commitFiles(dir, { [OLD]: "t\n" });
    const answer = await runWorkflowLocked(jobOf(dir), fakeDeps(dir, fake(responses).env));
    expect(answer.kind === "stop" && answer.name).toBe("old-test");
    return dir;
  }

  const maxAttempt = (dir: string): number => Math.max(...(stateOf(dir).records as Json[]).map((r) => r.attempt as number));

  it("onloop2 AC-5: a stop at attempt 1 with --allow-test and --comment calls the writer with the model of its role, and a red review gives one more attempt", async () => {
    const dir = await stopped([changing]);
    const reason = stateOf(dir).stop.reason as string;
    const g = fake([changing, red, doneWith(), reviewWith()]);
    const r = await resume(dir, {}, { allowTest: [OLD], comment: "the old test is wrong now" }, { io: { env: g.env, deps: undefined } });
    expect(r.code).toBe(0);
    const log = g.log();
    expect(valueAfter(log[0]!.argv, "--model")).toBe("sonnet");
    expect(valueAfter(log[2]!.argv, "--model")).toBe("opus");
    expect(maxAttempt(dir)).toBe(2);
    expect(log[0]!.prompt).toContain("A human answered after a stop: the old test is wrong now");
    expect(log[0]!.prompt).toContain(reason);
  });

  it("onloop2 AC-14: the cap counts the attempt of the stop: a second red review is the stop, with no third attempt", async () => {
    const dir = await stopped([changing]);
    const g = fake([changing, red, doneWith(), red, doneWith(), reviewWith()]);
    const r = await resume(dir, {}, { allowTest: [OLD], comment: "the old test is wrong now" }, { io: { env: g.env, deps: undefined } });
    expect(r.code).toBe(3);
    expect(r.text).toContain("stop: attempts-used");
    expect(g.log()).toHaveLength(4);
  });

  it("onloop2 AC-14: a stop at attempt 2 stays at attempt 2", async () => {
    const dir = await stopped([doneWith(), red, changing]);
    expect(maxAttempt(dir)).toBe(2);
    const g = fake([changing, reviewWith()]);
    const r = await resume(dir, {}, { allowTest: [OLD], comment: "the old test is wrong now" }, { io: { env: g.env, deps: undefined } });
    expect(r.code).toBe(0);
    expect(valueAfter(g.log()[0]!.argv, "--model")).toBe("opus");
    expect(maxAttempt(dir)).toBe(2);
  });

  it("onloop2 AC-5: a comment with no --allow-test raises the attempt as today, for an old-test stop and for another stop", async () => {
    const dir = await stopped([changing]);
    const g = fake([doneWith(), reviewWith()]);
    await resume(dir, {}, { comment: "try again" }, { io: { env: g.env, deps: undefined } });
    expect(valueAfter(g.log()[0]!.argv, "--model")).toBe("opus");
    const other = roleRepo();
    const blocked = doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] });
    expect((await runWorkflowLocked(jobOf(other), fakeDeps(other, fake([blocked]).env))).kind).toBe("stop");
    const h = fake([doneWith(), reviewWith()]);
    expect((await resume(other, {}, { comment: "the key is K1" }, { io: { env: h.env, deps: undefined } })).code).toBe(0);
    expect(valueAfter(h.log()[0]!.argv, "--model")).toBe("opus");
  });

  it("onloop2 AC-5: a refused --allow-test writes nothing and the attempt does not change", async () => {
    const dir = repo();
    const blocked: Play = () => ({ kind: "blocked", reason: "no key", questions: ["which key?"] });
    await launch(dir, { implementer: [blocked] });
    const before = folderBytes(dir, ".agents");
    const text = await refusedResume(dir, { allowTest: [OLD], comment: "why" });
    expect(text).toContain("--allow-test needs a run that stopped with old-test");
    expect(folderBytes(dir, ".agents")).toEqual(before);
    expect(stateOf(dir).attempt).toBe(1);
  });
});

describe("onloop2 AC-10: the accepted line shows a name with a line break", () => {
  it("onloop2 AC-10: the text has the name with shown, and the mark keeps the raw name", () => {
    const dir = gatedRepo();
    const sha = commitFile(dir, "docs.md", "a\n");
    const name = "a\nb.md";
    put(dir, `.agents/accepted/${ID}.json`, JSON.stringify({ run: ID, workflow: "spec", commits: [sha], files: [name, "ok.md"], time: "2026-12-17T10:00:00.000Z" }));
    const read = readMark(dir, ID);
    if ("why" in read) throw new Error(read.why);
    expect(read.mark.files).toEqual([name, "ok.md"]);
    const line = acceptedLine(read.mark);
    expect(line).toContain("a\\x0ab.md, ok.md.");
    expect(line).not.toContain("\n");
  });
});

describe("onloop2: the records of onloop1 stay", () => {
  const change = (dir: string): Play => writes(dir, "good\n", undefined, () => put(dir, "a.test.js", "changed\n"));
  const both = (dir: string): Play => () => (put(dir, "a.test.js", "changed\n"), put(dir, "b.test.js", "changed\n"), { kind: "blocked", reason: "no key", questions: [] });
  const popup = { human: CHAT, tty: false };

  async function oldStop(list: string[], extra: Record<string, string> = {}): Promise<string> {
    const dir = repo();
    setList(dir, list);
    commitFiles(dir, { "a.test.js": "t\n", ...extra });
    expect((await launch(dir, { implementer: [change(dir)] })).answer.kind).toBe("stop");
    return dir;
  }

  it("onloop2: a covered resume with --accept-norm gives the warning of the operator", async () => {
    const dir = await normsStop(BROKEN_LINES, [], ["accept-norm"]);
    const r = await resume(dir, {}, { acceptNorm: "one table", popup: true }, { io: popup });
    expect(r.code).toBe(0);
    expect(r.text).toContain("the operator accepted a broken norm: maxFileLines src/big.ts is 450: one table");
    expect(yesLines(dir)).toMatchObject([{ by: "operator" }]);
  });

  it("onloop2: the permission file keeps operator true when a human allows one more file after the operator", async () => {
    const dir = await oldStop(["allow-test"], { "b.test.js": "t\n" });
    const first = await resume(dir, { implementer: [both(dir)] }, { allowTest: ["a.test.js"], comment: "a is wrong", popup: true }, { io: popup });
    expect(first.code).toBe(3);
    const second = await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["b.test.js"] });
    expect(second.code).toBe(0);
    const file = JSON.parse(readFileSync(join(dir, `.agents/accepted/${RID}.tests.json`), "utf8")) as Json;
    expect(file["operator"]).toBe(true);
    expect(readAllowed(dir, RID)).toEqual({ paths: ["a.test.js", "b.test.js"], operator: true });
  });

  it("onloop2: a popup resume that the list does not cover writes no operator key and no by, and the yes line says popup", async () => {
    const dir = await oldStop(["accept"]);
    await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["a.test.js"], popup: true }, { io: popup });
    expect(readFileSync(join(dir, `.agents/accepted/${RID}.tests.json`), "utf8")).not.toContain("operator");
    expect(yesLines(dir)).toMatchObject([{ by: "popup" }]);
    const other = await normsStop(BROKEN_LINES, [], ["accept"]);
    await resume(other, {}, { acceptNorm: "one table", popup: true }, { io: popup });
    const entries = entriesOf(other);
    expect(entries).toHaveLength(1);
    expect(Object.keys(entries[0] ?? {})).not.toContain("by");
    expect(yesLines(other)).toMatchObject([{ by: "popup", decisions: [{ acceptNorm: "one table" }] }]);
  });

  it("onloop2: accept --popup with a bad list and AGENT_STACK_RUN set gets the refusal of the caller", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
    setList(dir, "bad");
    const lines: string[] = [];
    const code = await acceptCommand(ID, { projectDir: dir, out: (l) => lines.push(l), env: { ...CHAT, AGENT_STACK_RUN: "r-1" }, tty: false, ask: () => Promise.resolve("yes"), popup: true });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("AGENT_STACK_RUN is set here");
    expect(existsSync(join(dir, `.agents/accepted/${ID}.json`))).toBe(false);
  });
});
