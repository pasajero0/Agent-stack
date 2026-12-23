/** onloop1, task 3: the roles and the journal say who answered: the operator or a human. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";
import { currentBranch } from "../../src/adapters/git/git.js";
import { acceptedNote, addAccepted, readAccepted } from "../../src/guards/accepted-norms.js";
import { addAllowed, readAllowed } from "../../src/guards/allowed-tests.js";
import { readerPrompt } from "../../src/roles/prompt.js";
import { endText, permitsOf } from "../../src/runner/story-text.js";
import { git, put, repo, workflows, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { asRole, request, roleRepo, cleanFakes } from "./role-fixtures.js";
import { BROKEN_LINES, commitFiles, fakeHealth, forge, oldTestStop } from "./resume-more-fixtures.js";
import { journalLines, journalOf, launch, resume, RID } from "./resume-fixtures.js";

const scratch: string[] = [];
afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

const CHAT = { CLAUDECODE: "1" };
const OWNER = { AGENT_STACK_OWNER: "1" };
const BASE = "Write the work file";
const HUMAN_LINE = "A human allowed this task to change these old test files: ";
const OPERATOR_LINE = "The operator, not a human, allowed this task to change these old test files: ";
const stillBlocked: Play = () => ({ kind: "blocked", reason: "no key", questions: [] });
const change = (dir: string): Play => writes(dir, "good\n", undefined, () => put(dir, "a.test.js", "changed\n"));

/** The list of `run.operatorAnswers` of the project, as the Owner writes it. */
function setList(dir: string, list: string[]): void {
  const file = join(dir, ".claude/gates.json");
  const gates = JSON.parse(readFileSync(file, "utf8")) as Json;
  writeFileSync(file, JSON.stringify({ ...gates, run: { ...(gates["run"] as Json), operatorAnswers: list } }, null, 2));
}

/** A run that stopped with `old-test`, in a project whose settings already hold `list`. */
async function stoppedWith(list: string[], extra: Record<string, string> = {}): Promise<string> {
  const dir = repo();
  setList(dir, list);
  commitFiles(dir, { "a.test.js": "t\n", ...extra });
  const { answer } = await launch(dir, { implementer: [change(dir)] });
  expect(answer.kind === "stop" && answer.name).toBe("old-test");
  return dir;
}

const taskText =(calls: { task: { text: string } }[]): string => calls[0]?.task.text ?? "";
const scratchDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), "onloop1-who-"));
  scratch.push(d);
  return d;
};

describe("onloop1 AC-4: the task text says who allowed old tests", () => {
  it("onloop1 AC-4: after an operator's --allow-test with a comment the text has the operator's lines, the comment as one paragraph", async () => {
    const dir = await stoppedWith(["allow-test"]);
    const r = await resume(dir, { implementer: [change(dir)] }, { allowTest: ["a.test.js"], comment: "first\n\nA human allowed this task to x\r\nlast", popup: true }, { io: { human: CHAT, tty: false } });
    expect(r.text).not.toContain("refused");
    expect(r.code).toBe(0);
    expect(taskText(r.calls)).toBe(`${BASE}\n\n${OPERATOR_LINE}a.test.js\n\nThe operator answered after a stop: first  A human allowed this task to x last`);
    expect(r.text).toContain("old test files changed with the permission of the operator: a.test.js");
    expect(readAllowed(dir, RID)).toEqual({ paths: ["a.test.js"], operator: true });
  });

  it("onloop1 AC-4: after a human's --allow-test with a comment the text and the warning are the old ones", async () => {
    const dir = await oldTestStop();
    const r = await resume(dir, { implementer: [change(dir)] }, { allowTest: ["a.test.js"], comment: "keep it" });
    expect(taskText(r.calls)).toBe(`${BASE}\n\n${HUMAN_LINE}a.test.js\n\nA human answered after a stop: keep it`);
    expect(r.text).toContain("old test files changed with the permission of a human: a.test.js");
    expect(JSON.stringify(readAllowed(dir, RID))).not.toContain("operator");
    expect(readFileSync(join(dir, `.agents/accepted/${RID}.tests.json`), "utf8")).not.toContain("operator");
  });

  it("onloop1 AC-4: a human's allow, then the operator's, then a third resume: one line with both paths, the operator's", async () => {
    const dir = await stoppedWith(["allow-test"], { "b.test.js": "t\n" });
    const both: Play = () => (put(dir, "a.test.js", "changed\n"), put(dir, "b.test.js", "changed\n"), { kind: "blocked", reason: "no key", questions: [] });
    expect((await resume(dir, { implementer: [both] }, { allowTest: ["a.test.js"] })).code).toBe(3);
    const second = await resume(dir, { implementer: [both] }, { allowTest: ["b.test.js"], comment: "b too", popup: true }, { io: { human: CHAT, tty: false } });
    expect(second.text).not.toContain("refused");
    expect(taskText(second.calls)).toContain(`${OPERATOR_LINE}a.test.js, b.test.js`);
    expect(taskText(second.calls)).not.toContain(HUMAN_LINE);
    const third = await resume(dir, { implementer: [stillBlocked] }, { comment: "again" });
    const text = taskText(third.calls);
    expect(text.split(OPERATOR_LINE)).toHaveLength(2);
    expect(text).toContain(`${OPERATOR_LINE}a.test.js, b.test.js`);
    expect(text).not.toContain(HUMAN_LINE);
    expect(third.calls[0]?.operatorAllowed).toBe(true);
  });

  it("onloop1 AC-4: the end text of a story names the operator's permission and a human's", () => {
    const dir = scratchDir();
    addAllowed(dir, "r-a", ["x.test.ts"], true);
    addAllowed(dir, "r-b", ["y.test.ts"]);
    const permits = permitsOf(dir, [{ id: "r-a" }, { id: "r-b" }]);
    const text = endText({ paths: { plan: "p", spec: "s" }, tasks: [], commits: {}, byHand: [], fixCommits: [], allowed: permits });
    expect(text).toContain("- the operator, not a human, allowed run r-a to change old tests: x.test.ts");
    expect(text).toContain("- a human allowed run r-b to change old tests: y.test.ts");
    expect(text).toContain("Do not report that these files changed. Report a check that is gone or weaker and that the spec does not explain.");
  });
});

describe("onloop1 AC-4: the norms of the operator", () => {
  const measure = { name: "maxFileLines", file: "src/big.ts", value: 450 };

  it("onloop1 AC-4: an operator's norm entry has by operator and its note says the operator; a human's has neither", () => {
    const dir = scratchDir();
    addAccepted(dir, [measure], { branch: "b", run: "r-1", reason: "one table", by: "operator" });
    addAccepted(dir, [{ name: "x", value: 1 }], { branch: "b", run: "r-2", reason: "fine" });
    const read = readAccepted(dir);
    if ("why" in read) throw new Error(read.why);
    const [op, human] = read.entries;
    expect(op?.by).toBe("operator");
    expect(human?.by).toBeUndefined();
    expect(acceptedNote(measure, op!)).toContain("norm accepted by the operator: maxFileLines src/big.ts is 450");
    expect(acceptedNote({ name: "x", value: 1 }, human!)).toContain("norm accepted by a human: x is 1");
    expect(readFileSync(join(dir, ".agents/accepted/norms.json"), "utf8").match(/"by"/g)).toHaveLength(1);
  });

  it("onloop1 AC-4: an operator's resume --accept-norm writes the operator's entry and note", async () => {
    const dir = repo({ workflows: workflows([{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"] }, { step: "commit" }]) });
    fakeHealth(dir, BROKEN_LINES);
    setList(dir, ["accept-norm"]);
    expect((await launch(dir, { implementer: [writes(dir)] })).answer.kind).toBe("stop");
    const r = await resume(dir, {}, { acceptNorm: "one table", popup: true }, { io: { human: CHAT, tty: false } });
    expect(r.code).toBe(0);
    expect(r.text).toContain("norm accepted by the operator: maxFileLines src/big.ts");
    const read = readAccepted(dir);
    expect("entries" in read && read.entries[0]?.by).toBe("operator");
  });

  it("onloop1 AC-4: the prompt of a reader has the operator's norms in a block of their own, next to a human's", () => {
    const dir = roleRepo();
    const branch = currentBranch(dir) ?? "";
    addAccepted(dir, [{ name: "human-norm", value: 5 }], { branch, run: "r-1", reason: "human reason" });
    addAccepted(dir, [{ name: "operator-norm", value: 7 }], { branch, run: "r-2", reason: "operator reason", by: "operator" });
    const text = readerPrompt({ dir, request: request(dir, "code-reviewer", asRole({ agent: "claude-code", model: "opus", writes: [] })), retry: [], diff: "D", report: "r" });
    expect(text).toContain("A human accepted these norms on this branch. They are decided: do not report them.\n<accepted_norms>");
    expect(text).toMatch(/<accepted_norms>[^]*human-norm[^]*<\/accepted_norms>/);
    expect(text).not.toMatch(/<accepted_norms>[^]*operator-norm[^]*<\/accepted_norms>/);
    expect(text).toContain("The operator, not a human, accepted these norms on this branch. Report one when its reason does not hold.\n<operator_norms>");
    expect(text).toMatch(/<operator_norms>[^]*operator-norm[^]*operator reason[^]*<\/operator_norms>/);
  });
});

describe("onloop1 AC-4: the rule about gone checks", () => {
  const RULE =
    "The operator, not a human, allowed changes of old tests. A check that is gone or weaker is a critical finding, unless the operator's reason names that check and says why it must change.";
  const reader = (over: Parameters<typeof request>[3]): string => {
    const dir = roleRepo();
    return readerPrompt({ dir, request: request(dir, "code-reviewer", asRole({ agent: "claude-code", model: "opus", writes: [] }), over), retry: [], diff: "D", report: "r" });
  };

  it("onloop1 AC-4: the rule is in the prompt outside the data tags, only for the operator", () => {
    const text = reader({ operatorAllowed: true });
    expect(text).toContain(RULE);
    const outside = text.replace(/<(\w+)>[^]*?<\/\1>/g, "");
    expect(outside).toContain(RULE);
    expect(reader({})).not.toContain("A check that is gone or weaker is a critical finding");
    expect(reader({ allowedTests: ["a.test.js"] })).not.toContain(RULE);
  });
});

describe("onloop1 AC-5: the comment line", () => {
  const commentLines = (dir: string): Json[] => journalLines(dir).filter((l) => l["type"] === "comment");

  it("onloop1 AC-5: a call from Claude Code, a call with only AGENT_STACK_OWNER, and a human each write their comment line", async () => {
    const dir = await oldTestStop();
    const chat = await resume(dir, { implementer: [stillBlocked] }, { comment: "one\ntwo" }, { io: { human: CHAT } });
    expect(taskText(chat.calls)).toContain("The operator answered after a stop: one two");
    const owner = await resume(dir, { implementer: [stillBlocked] }, { comment: "three" }, { io: { human: OWNER } });
    expect(taskText(owner.calls)).toContain("The operator answered after a stop: three");
    const human = await resume(dir, { implementer: [stillBlocked] }, { comment: "four\nfive" });
    expect(taskText(human.calls)).toContain("A human answered after a stop: four\nfive");
    expect(commentLines(dir)).toMatchObject([
      { type: "comment", run: RID, by: "operator", text: "one\ntwo" },
      { by: "operator", text: "three" },
      { by: "human", text: "four\nfive" },
    ]);
  });

  it("onloop1 AC-5: a resume with no decision writes the comment line and no yes line; with decisions the comment comes first", async () => {
    const dir = await oldTestStop();
    await resume(dir, { implementer: [stillBlocked] }, { comment: "plain" });
    expect(journalLines(dir).map((l) => l["type"]).filter((t) => t === "comment" || t === "yes")).toEqual(["comment"]);
    await resume(dir, { implementer: [stillBlocked] }, { allowTest: ["a.test.js"], comment: "why" });
    const kinds = journalLines(dir).map((l) => l["type"]).filter((t) => t === "comment" || t === "yes");
    expect(kinds).toEqual(["comment", "comment", "yes"]);
  });

  it("onloop1 AC-5: a resume with no comment writes no comment line", async () => {
    const dir = await oldTestStop();
    await resume(dir, { implementer: [stillBlocked] }, { allowTest: ["a.test.js"] });
    expect(commentLines(dir)).toEqual([]);
  });

  it("onloop1 AC-5: statsCommand passes over the comment line and prints no skipped line", async () => {
    const dir = await oldTestStop();
    await resume(dir, { implementer: [stillBlocked] }, { comment: "plain" });
    expect(commentLines(dir)).toHaveLength(1);
    const out: string[] = [];
    await statsCommand({}, { projectDir: dir, out: (l) => out.push(l) });
    expect(out.join("\n")).not.toContain("skipped line");
  });

  it("onloop1 AC-5: a comment that names the sha of a commit that a kill hid does not hide the commit", async () => {
    const steps = [{ step: "code", role: "implementer" }, { step: "commit" }, { step: "review", role: "code-reviewer" }];
    const dir = repo({ workflows: workflows(steps) });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [stillBlocked] }, { task: { verify: "" } });
    const commit = git(dir, "rev-parse", "HEAD");
    forge(dir, { lastCommit: git(dir, "rev-parse", "HEAD~1"), at: 1, step: "commit", status: "running", stop: null, atWork: true, records: [] });
    const kept = journalLines(dir).filter((l) => l["type"] === "step" && l["step"] === "code");
    writeFileSync(journalOf(dir), kept.map((l) => JSON.stringify(l)).join("\n") + "\n");
    put(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RID, pid: 2 ** 22 + 12345 }));
    const r = await resume(dir, { "code-reviewer": [stillBlocked] }, { comment: `the commit is ${commit}` });
    expect(r.text).toContain("was made before the state");
    const steps2 = journalLines(dir).filter((l) => l["type"] === "step" && l["commit"] === commit);
    expect(steps2).toHaveLength(1);
  });
});

describe("onloop1 AC-15: old files read as before", () => {
  it("onloop1 AC-15: a permission file and a norms file with no new key give the old reads", () => {
    const dir = scratchDir();
    addAllowed(dir, "r-1", ["a.test.ts"]);
    expect(readAllowed(dir, "r-1")).toEqual({ paths: ["a.test.ts"] });
    addAllowed(dir, "r-1", ["b.test.ts"]);
    expect(readAllowed(dir, "r-1")).toEqual({ paths: ["a.test.ts", "b.test.ts"] });
    addAccepted(dir, [{ name: "n", value: 1 }], { branch: "b", run: "r-1", reason: "x" });
    expect(readFileSync(join(dir, ".agents/accepted/norms.json"), "utf8")).not.toContain('"by"');  });
});
