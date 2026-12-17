/** Brief 20, part 1, items 5 to 8: where a resume goes on, the attempts, what the roles see, old tests, accept. */
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeRules } from "../../src/line/roles/write-rules.js";
import { taskCycleLocked } from "../../src/line/task-cycle/lock.js";
import { commits, git, pipelines, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { fakeDeps, journalOf, launch, resume, RID, stateFileOf, stateOf } from "./resume-fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const blocked: Play = () => ({ kind: "blocked", reason: "no key", questions: ["which key?"] });
const bad = (dir: string): Play[] => [writes(dir, "bad\n"), writes(dir, "bad\n")];
const trail = (dir: string): string[] => stateOf(dir).records.map((r: Json) => `${r.step}#${r.attempt} ${r.outcome}`);
const RED = { kind: "red", reason: "critical: the sum is wrong" } as const;

/** Old test files, committed on the base branch. */
function withOldTests(dir: string, names: string[]): void {
  for (const n of names) put(dir, n, "test\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "test: old tests");
}

describe("item 5: where the run goes on", () => {
  it("item 5: with no option it runs the step that stopped: the writer is not called again", async () => {
    const dir = repo();
    const first = await launch(dir, { implementer: bad(dir) });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("attempts-used");
    // The human fixes the work by hand.
    put(dir, "work.txt", "good\n");
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
    expect(trail(dir).slice(-3)).toEqual(["checks#2 ok", "review#2 ok", "commit#2 ok"]);
  });

  it("item 5: with --comment it goes to the onRed step of the step that stopped", async () => {
    const dir = repo();
    await launch(dir, { implementer: bad(dir) });
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "use the other file" });
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.name)).toEqual(["implementer", "code-reviewer"]);
  });

  it("item 5: with --comment and a step that has no onRed, it goes to the nearest writer at or before it", async () => {
    const steps = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"] }, { step: "commit" }];
    const dir = repo({ pipelines: pipelines(steps) });
    const first = await launch(dir, { implementer: [writes(dir, "bad\n")] });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("blocked");
    expect(stateOf(dir)).toMatchObject({ at: 1, step: "checks" });
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "write good" });
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.name)).toEqual(["implementer"]);
  });
});

describe("item 6: the attempts", () => {
  it("item 6: the number goes on, and a comment gives as many new attempts as the pipeline has", async () => {
    const dir = repo();
    await launch(dir, { implementer: bad(dir) });
    const r = await resume(dir, { implementer: bad(dir) }, { comment: "try again" });
    expect(r.code).toBe(3);
    expect(trail(dir)).toEqual([
      "code#1 ok", "checks#1 red", "code#2 ok", "checks#2 red",
      "code#3 ok", "checks#3 red", "code#4 ok", "checks#4 red",
    ]);
    expect(r.text).toContain("stop: attempts-used");
    expect(r.text).toContain("all 4 attempts are used");
  });

  it("item 6: without a comment the limit stays: one more red check is the stop again, and no writer is called", async () => {
    const dir = repo();
    await launch(dir, { implementer: bad(dir) });
    const r = await resume(dir, { implementer: [writes(dir, "bad\n")] });
    expect(r.code).toBe(3);
    expect(r.calls).toHaveLength(0);
    expect(trail(dir).slice(-2)).toEqual(["checks#2 red", "checks#2 red"]);
  });

  it("item 6: the journal stays readable: the attempt numbers of the lines never repeat after a comment", async () => {
    const dir = repo();
    await launch(dir, { implementer: bad(dir) });
    await resume(dir, { implementer: [writes(dir)] }, { comment: "go" });
    const steps = trail(dir);
    expect(steps).toEqual(["code#1 ok", "checks#1 red", "code#2 ok", "checks#2 red", "code#3 ok", "checks#3 ok", "review#3 ok", "commit#3 ok"]);
  });
});

describe("item 7: what the roles see", () => {
  it("item 7: the comment is at the end of the task text for the writer and the reviewer; the reason of the stop is the feedback of the writer", async () => {
    const dir = repo();
    await launch(dir, { implementer: bad(dir) });
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "use the other key" });
    expect(r.code).toBe(0);
    const line = "A human answered after a stop: use the other key";
    const writer = r.calls.find((c) => c.name === "implementer")!;
    const reader = r.calls.find((c) => c.name === "code-reviewer")!;
    expect(writer.task.text.endsWith(line)).toBe(true);
    expect(reader.task.text.endsWith(line)).toBe(true);
    expect(writer.feedback).toContain("all 2 attempts are used");
  });

  it("item 7: two answers of a human are both there, in order", async () => {
    const dir = repo();
    await launch(dir, { implementer: [blocked] });
    await resume(dir, { implementer: [blocked] }, { comment: "first answer" });
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "second answer" });
    const text = r.calls[0]!.task.text;
    expect(text.indexOf("first answer")).toBeGreaterThan(0);
    expect(text.indexOf("second answer")).toBeGreaterThan(text.indexOf("first answer"));
  });

  it("item 7: the real prompts of the writer and the reviewer carry the comment, and the writer the reason", async () => {
    const dir = roleRepo();
    const f = fake([doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] })]);
    const job = { projectDir: dir, pipeline: "task-cycle", task: { id: RID, text: "Write the work file", verify: "grep -q good work.txt" }, journal: journalOf(dir), stateFile: stateFileOf(dir) };
    expect((await taskCycleLocked(job, fakeDeps(dir, f.env))).kind).toBe("stop");
    const g = fake([doneWith(), reviewWith()]);
    const r = await resume(dir, {}, { comment: "the key is in the vault" }, { io: { env: g.env, deps: undefined } });
    expect(r.code).toBe(0);
    const [writer, reviewer] = g.log();
    expect(writer!.prompt).toContain("A human answered after a stop: the key is in the vault");
    expect(writer!.prompt).toContain("no key");
    expect(reviewer!.prompt).toContain("A human answered after a stop: the key is in the vault");
  });

  it("item 7: the write rules name the allowed old tests as the one exception, and are unchanged for a task with none", () => {
    const plain = writeRules(["code", "new-tests"], ["*.test.*"], true).join("\n");
    expect(plain).toContain("Never change, move or delete an old test file; write new tests into a new file.");
    const allowed = writeRules(["code", "new-tests"], ["*.test.*"], true, ["a.test.js", "b.test.js"]).join("\n");
    expect(allowed).toContain("a.test.js");
    expect(allowed).toContain("b.test.js");
    expect(allowed).not.toContain("Never change, move or delete an old test file;");
    expect(allowed).toMatch(/never delete/i);
  });
});

describe("item 8: the rule of old tests", () => {
  /** A writer that changes the given old tests, then writes the work. */
  const changing = (dir: string, ...names: string[]): Play => (call) => {
    for (const n of names) put(dir, n, "changed\n");
    return writes(dir)(call);
  };

  it("item 8: a role changed an old test: the stop old-test, then --allow-test: done, with the warning", async () => {
    const dir = repo();
    withOldTests(dir, ["a.test.js"]);
    const first = await launch(dir, { implementer: [changing(dir, "a.test.js")] });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("old-test");
    const r = await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["a.test.js"] });
    expect(r.code).toBe(0);
    expect(r.text).toContain("warning: old test files changed with the permission of a human: a.test.js");
    expect(r.calls[0]!.task.text).toContain("A human allowed this task to change these old test files: a.test.js");
  });

  it("item 8: a TEST_CONFLICT answer, then --allow-test: the writer may change the test now", async () => {
    const dir = repo();
    withOldTests(dir, ["a.test.js"]);
    const conflict: Play = () => ({ kind: "old-test", reason: "a.test.js says the sum is 3" });
    const first = await launch(dir, { implementer: [conflict] });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("old-test");
    const r = await resume(dir, { implementer: [changing(dir, "a.test.js")] }, { allowTest: ["a.test.js"] });
    expect(r.code).toBe(0);
    expect(r.text).toContain("old test files changed with the permission of a human: a.test.js");
  });

  it("item 8: the role then changes a second old test: the stop again, and it names the second", async () => {
    const dir = repo();
    withOldTests(dir, ["a.test.js", "b.test.js"]);
    await launch(dir, { implementer: [changing(dir, "a.test.js")] });
    const r = await resume(dir, { implementer: [changing(dir, "a.test.js", "b.test.js")] }, { allowTest: ["a.test.js"] });
    expect(r.code).toBe(3);
    expect(r.text).toContain("stop: old-test");
    expect(r.text).toContain("b.test.js");
    expect(r.text).not.toMatch(/changed old test file a\.test\.js/);
  });

  it("item 8: an allowed test that is deleted still stops: the permission is to change, not to delete", async () => {
    const dir = repo();
    withOldTests(dir, ["a.test.js"]);
    await launch(dir, { implementer: [changing(dir, "a.test.js")] });
    const deleting: Play = (call) => {
      rmSync(join(dir, "a.test.js"));
      return writes(dir)(call);
    };
    const r = await resume(dir, { implementer: [deleting] }, { allowTest: ["a.test.js"] });
    expect(r.code).toBe(3);
    expect(r.text).toContain("stop: old-test");
    expect(r.text).toContain("deleted old test file");
  });

  it("item 8: a second --allow-test adds to the first: both stay allowed", async () => {
    const dir = repo();
    withOldTests(dir, ["a.test.js", "b.test.js"]);
    await launch(dir, { implementer: [changing(dir, "a.test.js")] });
    const second = await resume(dir, { implementer: [changing(dir, "a.test.js", "b.test.js")] }, { allowTest: ["a.test.js"] });
    expect(second.code).toBe(3);
    const r = await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["b.test.js"] });
    expect(r.code).toBe(0);
    expect(r.calls[0]!.task.text).toContain("a.test.js, b.test.js");
  });
});

describe("the stops of the brief, each with an answer of a human", () => {
  it("attempts-used, then --comment: the writer gets the comment and the reason, the reviewer sees the comment: done", async () => {
    const dir = repo();
    const first = await launch(dir, { "code-reviewer": [() => RED, () => RED], implementer: [writes(dir), writes(dir)] });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("attempts-used");
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "the sum is right, ignore that finding" });
    expect(r.code).toBe(0);
    const writer = r.calls.find((c) => c.name === "implementer")!;
    expect(writer.feedback).toContain("the sum is wrong");
    expect(writer.task.text).toContain("ignore that finding");
    expect(r.calls.find((c) => c.name === "code-reviewer")!.task.text).toContain("ignore that finding");
  });

  it("blocked with a question, then --comment: done", async () => {
    const dir = repo();
    await launch(dir, { implementer: [blocked] });
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "the key is K1" });
    expect(r.code).toBe(0);
    expect(git(dir, "log", "-1", "--format=%s")).toContain("add the work");
  });

  it("aborted by a signal, then a resume: done, with one commit of the work", async () => {
    const dir = repo();
    const stop = new AbortController();
    const aborting: Play = (call) => {
      writes(dir)(call);
      stop.abort();
      return { kind: "aborted", reason: "interrupted" };
    };
    const first = await launch(dir, { implementer: [aborting] }, { signal: stop.signal });
    expect(first.answer.kind).toBe("aborted");
    expect(stateOf(dir)).toMatchObject({ status: "aborted" });
    const before = commits(dir);
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(commits(dir)).toBe(before + 1);
  });

  it("a process killed in a step, then a resume: done, and the work is committed once", async () => {
    const dir = repo();
    const hang = new Promise<never>(() => undefined);
    // The cycle stays pending for ever, as a killed process would; it is left behind.
    void launch(dir, { implementer: [writes(dir)], "code-reviewer": [() => hang] });
    const at = (): number => {
      try {
        return stateOf(dir).at as number;
      } catch {
        return -1;
      }
    };
    for (let i = 0; i < 400 && at() !== 2; i++) await new Promise((ok) => setTimeout(ok, 25));
    expect(stateOf(dir)).toMatchObject({ status: "running", at: 2 });
    // The dead process leaves its lock behind, with a pid that no process has.
    put(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RID, pid: 2 ** 22 + 12345 }));
    const before = commits(dir);
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(commits(dir)).toBe(before + 1);
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
  });

  it("guarantee: a run that lost its guarantees does not get them back by a resume", async () => {
    const dir = repo();
    const settings = join(dir, ".claude/settings.json");
    const good = readFileSync(settings, "utf8");
    put(dir, ".claude/settings.json", "{}");
    const first = await launch(dir, { implementer: [blocked] });
    expect(first.answer.kind === "stop" && first.answer.guaranteed).toBe(false);
    put(dir, ".claude/settings.json", good);
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
    expect(r.text).toContain("NO GUARANTEES");
    expect(stateOf(dir).guaranteed).toBe(false);
  });
});

