/** Brief 20, part 1, items 2, 3 and 4: the checks of a resume, the files changed by hand, the lock and the folder. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runFolder } from "../../src/journal/run-folder.js";
import { git, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { folderBytes, journalLines, launch, resume, RID, stateFileOf } from "./resume-fixtures.js";

afterEach(cleanProjects);

/** The writer answers BLOCKED with a question: the run stops with `blocked` at the first step. */
const blocked: Play = () => ({ kind: "blocked", reason: "no key", questions: ["which key?"] });

async function stoppedBlocked(): Promise<string> {
  const dir = repo();
  const { answer } = await launch(dir, { implementer: [blocked] });
  expect(answer.kind).toBe("stop");
  return dir;
}

const lockOf = (dir: string): string => join(dir, ".claude/tmp/runs/lock");

/** A refused resume: exit 1, no role call, no lock left, and the run folder is byte for byte as it was. */
async function refused(dir: string, options: Parameters<typeof resume>[2] = {}, more: Parameters<typeof resume>[3] = {}) {
  const folder = join(".claude/tmp/workflow-runs", more.id ?? RID);
  const before = existsSync(join(dir, folder)) ? folderBytes(dir, folder) : null;
  const r = await resume(dir, { implementer: [writes(dir)] }, options, more);
  expect(r.code).toBe(1);
  expect(r.text).toContain("refused");
  expect(r.calls).toHaveLength(0);
  expect(existsSync(join(dir, folder)) ? folderBytes(dir, folder) : null).toEqual(before);
  expect(existsSync(lockOf(dir))).toBe(false);
  return r.text;
}

/** A project with an old test that the writer changes: the run stops with `old-test`. */
async function stoppedOldTest(): Promise<string> {
  const dir = repo();
  put(dir, "a.test.js", "t\n");
  git(dir, "add", "-A", "-f");
  git(dir, "commit", "-q", "-m", "test: a");
  const oldTest: Play = () => {
    put(dir, "a.test.js", "changed\n");
    return { kind: "ok" };
  };
  const { answer } = await launch(dir, { implementer: [oldTest] });
  expect(answer.kind === "stop" && answer.name).toBe("old-test");
  return dir;
}

describe("item 2: the checks of a resume, all before anything is written", () => {
  it("item 2: an unknown id is refused, and it says what to do", async () => {
    const dir = await stoppedBlocked();
    const text = await refused(dir, {}, { id: "r-20261216-999999" });
    expect(text).toContain("r-20261216-999999");
    expect(text).toContain("unknown");
    expect(existsSync(runFolder(dir, "r-20261216-999999"))).toBe(false);
  });

  it("item 2: a word that is not a run id is refused", async () => {
    const dir = await stoppedBlocked();
    expect(await refused(dir, {}, { id: "../etc" })).toContain("run id");
  });

  it("item 2: a done run is refused", async () => {
    const dir = repo();
    await launch(dir, { implementer: [writes(dir)] });
    expect(await refused(dir)).toContain("done");
  });

  it("item 2: another HEAD is refused, and the text says which commit the run waits for", async () => {
    const dir = await stoppedBlocked();
    const was = git(dir, "rev-parse", "HEAD");
    git(dir, "commit", "-q", "--allow-empty", "-m", "chore: moved");
    const text = await refused(dir);
    expect(text).toContain(was.slice(0, 7));
    expect(text).toContain("HEAD");
  });

  it("item 2: another branch is refused", async () => {
    const dir = await stoppedBlocked();
    git(dir, "checkout", "-q", "-b", "feat/other");
    const text = await refused(dir);
    expect(text).toContain("feat/x");
    expect(text).toContain("feat/other");
  });

  it("item 2: a switchboard that no longer passes the checks of a start is refused (the start checks are reused)", async () => {
    const dir = await stoppedBlocked();
    put(dir, ".agents/switchboard/workflows.json", "{ not json");
    expect(await refused(dir)).toContain("workflows.json");
  });

  it("item 2: a workflow that has gone is refused with the text of a start", async () => {
    const dir = await stoppedBlocked();
    put(dir, ".agents/switchboard/workflows.json", JSON.stringify({ other: { steps: [{ step: "code", role: "implementer" }] } }));
    expect(await refused(dir)).toContain('no workflow "task"');
  });

  it("item 2: a tree that is not clean is not a refusal here (it is the point of a resume)", async () => {
    const dir = await stoppedBlocked();
    put(dir, "by-hand.txt", "x\n");
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
  });

  it("item 2: --allow-test on a stop that is not old-test is refused", async () => {
    const dir = await stoppedBlocked();
    expect(await refused(dir, { allowTest: ["a.test.js"] })).toContain("old-test");
  });

  it("item 2: --allow-test needs a path that is a test file and exists at the base", async () => {
    const dir = await stoppedOldTest();
    expect(await refused(dir, { allowTest: ["old.txt"] })).toContain("old.txt");
    expect(await refused(dir, { allowTest: ["new.test.js"] })).toContain("new.test.js");
    expect(await refused(dir, { allowTest: ["../a.test.js"] })).toContain("../a.test.js");
  });

  it("item 2: --accept-norm on a stop that is not norms is refused, and so is an empty reason", async () => {
    const dir = await stoppedBlocked();
    expect(await refused(dir, { acceptNorm: "the file is right" })).toContain("norms");
    expect(await refused(dir, { acceptNorm: "   " })).toContain("reason");
  });

  it("item 2: --allow-test inside Claude Code is refused; the folder stays as it was", async () => {
    const dir = await stoppedOldTest();
    const inside = { io: { human: { CLAUDECODE: "1" } } };
    expect(await refused(dir, { allowTest: ["a.test.js"] }, inside)).toContain("terminal");
  });

  it("item 2: --accept-norm inside Claude Code is refused", async () => {
    const dir = await stoppedBlocked();
    const inside = { io: { human: { CLAUDECODE: "1" } } };
    expect(await refused(dir, { acceptNorm: "x" }, inside)).toContain("terminal");
  });

  it("item 2: a plain resume inside Claude Code is allowed", async () => {
    const dir = await stoppedBlocked();
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { human: { CLAUDECODE: "1" } } });
    expect(r.code).toBe(0);
  });
});

describe("item 2: a rule file that differs from the start of the run", () => {
  const changeRule = (dir: string): void => put(dir, ".claude/rules/new-rule.md", "a role wrote this\n");

  it("item 2: a human at a terminal types yes, and the run goes on; the file is named", async () => {
    const dir = await stoppedBlocked();
    changeRule(dir);
    const asked: string[] = [];
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(r.code).toBe(0);
    expect(r.text).toContain(".claude/rules/new-rule.md");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Type yes:");
  });

  it("item 2: another answer refuses, and the run folder stays as it was", async () => {
    const dir = await stoppedBlocked();
    changeRule(dir);
    const before = folderBytes(dir, ".claude/tmp/workflow-runs");
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: () => Promise.resolve("no") } });
    expect(r.code).toBe(1);
    expect(r.calls).toHaveLength(0);
    expect(folderBytes(dir, ".claude/tmp/workflow-runs")).toEqual(before);
  });

  it("item 2: without a terminal it refuses and names the file", async () => {
    const dir = await stoppedBlocked();
    changeRule(dir);
    const text = await refused(dir, {}, { io: { tty: false } });
    expect(text).toContain(".claude/rules/new-rule.md");
    expect(text).toContain("terminal");
  });

  it("item 2: inside Claude Code it refuses, also with a terminal", async () => {
    const dir = await stoppedBlocked();
    changeRule(dir);
    const text = await refused(dir, {}, { io: { human: { CLAUDECODE: "1" } } });
    expect(text).toContain(".claude/rules/new-rule.md");
  });

  it("item 2: a rule file that a role changed is what the stop was about: the stop names it, and the resume asks", async () => {
    const dir = repo();
    const changes: Play = () => {
      put(dir, ".claude/rules/by-role.md", "x\n");
      return { kind: "ok" };
    };
    const { answer } = await launch(dir, { implementer: [changes] });
    expect(answer.kind === "stop" && answer.reason).toContain("by-role.md");
    const asked: string[] = [];
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(asked).toHaveLength(1);
    expect(r.text).toContain("by-role.md");
    expect(r.code).toBe(0);
  });
});

describe("item 3: files changed by hand since the stop", () => {
  it("item 3: they are no refusal, the warning names them, and they are in the commit of the task", async () => {
    const dir = await stoppedBlocked();
    put(dir, "by-hand.txt", "fixed\n");
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
    expect(r.text).toMatch(/warning: .*by-hand\.txt/);
    expect(r.text).toContain("by hand");
    expect(git(dir, "show", "--name-only", "--format=", "HEAD")).toContain("by-hand.txt");
  });

  it("item 3: no file changed by hand, no such warning", async () => {
    const dir = await stoppedBlocked();
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.text).not.toContain("by hand");
  });
});

describe("item 4: the lock and the folder", () => {
  it("item 4: the run keeps its id, its folder and its journal; the lines of the second part are appended", async () => {
    const dir = await stoppedBlocked();
    const before = journalLines(dir);
    const first = readFileSync(join(runFolder(dir, RID), "journal.jsonl"), "utf8");
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
    const text = readFileSync(join(runFolder(dir, RID), "journal.jsonl"), "utf8");
    expect(text.startsWith(first)).toBe(true);
    const after = journalLines(dir);
    expect(after.length).toBeGreaterThan(before.length);
    expect(after.filter((l) => l.type === "answer").map((l) => l.kind)).toEqual(["stop", "done"]);
    expect(JSON.parse(readFileSync(join(runFolder(dir, RID), "run.json"), "utf8"))).toMatchObject({ id: RID, status: "ended" });
  });

  it("item 4: the lock is taken for the resume and released at its end", async () => {
    const dir = await stoppedBlocked();
    let during = false;
    const play: Play = (call) => {
      during = existsSync(lockOf(dir));
      return writes(dir)(call);
    };
    await resume(dir, { implementer: [play] });
    expect(during).toBe(true);
    expect(existsSync(lockOf(dir))).toBe(false);
  });

  it("item 4: a live run holds the lock: the resume is refused and the folder is not touched", async () => {
    const dir = await stoppedBlocked();
    put(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: "r-20261216-150000", pid: process.pid }));
    put(dir, ".claude/tmp/workflow-runs/r-20261216-150000/run.json", JSON.stringify({ id: "r-20261216-150000", branch: "feat/x", status: "running" }));
    const folder = ".claude/tmp/workflow-runs";
    const before = folderBytes(dir, folder);
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(1);
    expect(r.text).toContain("working");
    expect(folderBytes(dir, folder)).toEqual(before);
    expect(readFileSync(lockOf(dir), "utf8")).toContain("r-20261216-150000");
  });

  it("item 4: a run can stop and be resumed a second time, and the state follows", async () => {
    const dir = repo();
    await launch(dir, { implementer: [blocked] });
    const second = await resume(dir, { implementer: [blocked] });
    expect(second.code).toBe(3);
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
    expect(JSON.parse(readFileSync(stateFileOf(dir), "utf8"))).toMatchObject({ status: "done" });
  });
});
