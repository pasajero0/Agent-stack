/** Fix round of brief 20: a hand change needs the checks again, a killed role keeps the write rules, a hidden commit is found. */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { commits, git, pipelines, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { journalLines, journalOf, launch, resume, RID, stateOf } from "./resume-fixtures.js";
import { BROKEN_LINES, commitFiles, fakeHealth, forge, lockOf, until } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

const stopReview: Play = () => ({ kind: "blocked", reason: "look again", questions: [] });
const steps = (dir: string): string[] => stateOf(dir).records.map((r: Json) => `${r.step}#${r.attempt} ${r.outcome}`);
const deadLock = (dir: string): void => put(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RID, pid: 2 ** 22 + 12345 }));

/** A run that wrote good work, passed the checks, and stopped at the review. */
async function stoppedAtReview(): Promise<string> {
  const dir = repo();
  const { answer } = await launch(dir, { implementer: [writes(dir)], "code-reviewer": [stopReview] });
  expect(answer.kind === "stop" && answer.name).toBe("blocked");
  return dir;
}

describe("C2: a hand change that is not documentation needs the checks again", () => {
  it("the run goes on at the step after the nearest writer: the checks run again, the writer is not called", async () => {
    const dir = await stoppedAtReview();
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(steps(dir)).toEqual(["code#1 ok", "checks#1 ok", "review#1 blocked", "checks#1 ok", "review#1 ok", "commit#1 ok"]);
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
  });

  it("the reviewer is told only of the checks that saw this code", async () => {
    const dir = await stoppedAtReview();
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, {});
    const reviewer = r.calls.find((c) => c.name === "code-reviewer")!;
    expect(reviewer.ran).toHaveLength(2);
    expect(reviewer.afterWriter).toBe(true);
  });

  it("a change of documentation only needs no check: the run goes on at the step that stopped", async () => {
    const dir = await stoppedAtReview();
    put(dir, "NOTES.md", "a note\n");
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(steps(dir).filter((s) => s.startsWith("checks"))).toHaveLength(1);
  });

  it("no hand change, no new check", async () => {
    const dir = await stoppedAtReview();
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(steps(dir).filter((s) => s.startsWith("checks"))).toHaveLength(1);
  });

  it("with --comment it goes to the writer, as before", async () => {
    const dir = await stoppedAtReview();
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "do it again" });
    expect(r.calls.map((c) => c.name)).toEqual(["implementer", "code-reviewer"]);
  });

  it("with --accept-norm the checks run again too, then the norms step passes by the acceptance", async () => {
    const dir = repo({ pipelines: pipelines([{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"] }, { step: "norms", run: ["norms"] }, { step: "commit" }]) });
    fakeHealth(dir, BROKEN_LINES);
    expect((await launch(dir, { implementer: [writes(dir)] })).answer.kind === "stop").toBe(true);
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, {}, { acceptNorm: "one table" });
    expect(r.code).toBe(0);
    expect(steps(dir)).toEqual(["code#1 ok", "checks#1 ok", "norms#1 norms", "checks#1 ok", "norms#1 ok", "commit#1 ok"]);
  });
});

describe("W3: --accept-norm runs the norms step again, it does not jump over it", () => {
  it("a step that holds norms and another command runs both", async () => {
    const dir = repo({ pipelines: pipelines([{ step: "code", role: "implementer" }, { step: "gate", run: ["norms", "test"] }, { step: "commit" }]) });
    fakeHealth(dir, BROKEN_LINES);
    expect((await launch(dir, { implementer: [writes(dir)] })).answer.kind === "stop").toBe(true);
    const r = await resume(dir, {}, { acceptNorm: "one table" });
    expect(r.code).toBe(0);
    const gates = stateOf(dir).records.filter((x: Json) => x.step === "gate");
    expect(gates.map((g: Json) => g.outcome)).toEqual(["norms", "ok"]);
    expect(gates[1].commands.map((c: Json) => c.name)).toEqual(["norms", "test"]);
  });
});

describe("C3a: a stop that the program made after the call wins over a signal", () => {
  it("a writer that changed an old test and was then interrupted: the stop is old-test", async () => {
    const dir = repo();
    commitFiles(dir, { "a.test.js": "t\n" });
    const stop = new AbortController();
    const play: Play = () => (put(dir, "a.test.js", "changed\n"), stop.abort(), { kind: "aborted", reason: "interrupted" });
    const { answer } = await launch(dir, { implementer: [play] }, { signal: stop.signal });
    expect(answer.kind === "stop" && answer.name).toBe("old-test");
    expect(answer.kind === "stop" && answer.oldTests).toEqual(["a.test.js"]);
  });

  it("a reader that wrote a file and was then interrupted: the stop is blocked", async () => {
    const dir = repo();
    const stop = new AbortController();
    const play: Play = () => (put(dir, "by-reader.txt", "x\n"), stop.abort(), { kind: "aborted", reason: "interrupted" });
    const { answer } = await launch(dir, { implementer: [writes(dir)], "code-reviewer": [play] }, { signal: stop.signal });
    expect(answer.kind === "stop" && answer.name).toBe("blocked");
    expect(answer.kind === "stop" && answer.reason).toContain("by-reader.txt");
  });

  it("an interrupted call with no broken rule is still aborted", async () => {
    const dir = repo();
    const stop = new AbortController();
    const play: Play = (call) => (writes(dir)(call), stop.abort(), { kind: "aborted", reason: "interrupted" });
    expect((await launch(dir, { implementer: [play] }, { signal: stop.signal })).answer.kind).toBe("aborted");
  });
});

describe("C3b: a role that was killed in its step keeps the write rules", () => {
  const hang = new Promise<never>(() => undefined);

  it("an old test that the killed writer changed is a stop of the resume, and the writer is not called", async () => {
    const dir = repo();
    commitFiles(dir, { "a.test.js": "t\n" });
    // The cycle stays pending for ever, as a killed process would; it is left behind.
    void launch(dir, { implementer: [() => (put(dir, "a.test.js", "changed\n"), hang)] });
    await until(() => readFileSync(join(dir, "a.test.js"), "utf8") === "changed\n" && stateOf(dir).status === "running");
    deadLock(dir);
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(3);
    expect(r.text).toContain("stop: old-test");
    expect(r.text).toContain("a.test.js");
    expect(r.calls).toHaveLength(0);
    const again = await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["a.test.js"] });
    expect(again.code).toBe(0);
  });

  it("a file that the killed writer deleted is put back, and the writer runs again", async () => {
    const dir = repo();
    void launch(dir, { implementer: [() => (rmSync(join(dir, "old.txt")), hang)] });
    await until(() => stateOf(dir).status === "running" && git(dir, "status", "--porcelain", "--", "old.txt") !== "");
    deadLock(dir);
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
    expect(readFileSync(join(dir, "old.txt"), "utf8")).toBe("old\n");
    expect(r.calls.map((c) => c.name)).toContain("implementer");
  });
});

describe("W2: a kill between the commit and the state", () => {
  const STEPS = [{ step: "code", role: "implementer" }, { step: "commit" }, { step: "review", role: "code-reviewer" }];

  /** The state and the journal as they were when the kill came right after the commit. */
  async function killedAfterCommit(): Promise<{ dir: string; commit: string }> {
    const dir = repo({ pipelines: pipelines(STEPS) });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [stopReview] }, { task: { verify: "" } });
    const commit = git(dir, "rev-parse", "HEAD");
    const s = stateOf(dir);
    forge(dir, { lastCommit: git(dir, "rev-parse", "HEAD~1"), at: 1, step: "commit", status: "running", stop: null, records: s.records.slice(0, 1) });
    const kept = journalLines(dir).filter((l) => l.type === "step" && l.step === "code").map((l) => JSON.stringify(l));
    writeFileSync(journalOf(dir), kept.join("\n") + "\n");
    deadLock(dir);
    return { dir, commit };
  }

  it("the run goes on after the commit, makes no second commit, and says so", async () => {
    const { dir, commit } = await killedAfterCommit();
    const before = commits(dir);
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(commits(dir)).toBe(before);
    expect(r.text).toContain(`the commit ${commit.slice(0, 7)} was made before the state`);
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
  });

  it("the journal gets the commit, so that accept sees it", async () => {
    const { dir, commit } = await killedAfterCommit();
    await resume(dir, {});
    expect(journalLines(dir).filter((l) => l.type === "step" && l.commit === commit)).toHaveLength(1);
    const lines: string[] = [];
    expect(await acceptCommand(RID, { yes: true, projectDir: dir, env: {}, out: (l) => lines.push(l) })).toBe(0);
    expect(lines).toContain(`commit: ${commit}`);
  });

  it("the state is written right after the step, before the line goes to the screen", async () => {
    const dir = repo({ pipelines: pipelines(STEPS) });
    const seen: Json[] = [];
    const { taskCycleLocked } = await import("../../src/line/task-cycle/lock.js");
    const { quiet } = await import("./cycle-fixtures.js");
    const { defaultVerify } = await import("./cycle-fixtures.js");
    const { stateFileOf } = await import("./resume-fixtures.js");
    await taskCycleLocked(
      { projectDir: dir, pipeline: "task-cycle", task: { id: RID, text: "Write", verify: defaultVerify(dir, "task-cycle") }, journal: journalOf(dir), stateFile: stateFileOf(dir) },
      { ...quiet(), callRole: (call) => (call.name === "implementer" ? Promise.resolve(writes(dir)(call)) : Promise.resolve({ kind: "ok" as const })), onStep: (l) => l.step === "commit" && seen.push(stateOf(dir)) },
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ status: "running", at: 2, step: "review", lastCommit: git(dir, "rev-parse", "HEAD") });
    expect(seen[0]!.records.map((r: Json) => r.step)).toEqual(["code", "commit"]);
    expect(lockOf(dir)).toBeTruthy();
  });
});
