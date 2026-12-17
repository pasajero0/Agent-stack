/** Brief 20, part 1, items 1 and 9: the state file of a run, and what a resume keeps (the report of the writer, the call numbers). */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Role } from "../../src/line/switchboard/types.js";
import { taskCycleLocked } from "../../src/line/task-cycle/lock.js";
import { runFolder } from "../../src/line/task-cycle/run-folder.js";
import { git, put, repo, writes } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { fakeDeps, launch, resume, RID, stateFileOf, stateOf } from "./resume-fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

/** Two bad runs of the writer: the checks are red twice, and the run stops with `attempts-used` at `checks`. */
const bad = (dir: string) => ({ implementer: [writes(dir, "bad\n"), writes(dir, "bad\n")] });

describe("item 1: the state file", () => {
  it("item 1: it is there before the first step, and after each step it names the step that runs next", async () => {
    const dir = repo();
    const seen: Json[] = [];
    const peek = (play: ReturnType<typeof writes>) => (call: Parameters<typeof play>[0]) => {
      seen.push(stateOf(dir));
      return play(call);
    };
    await launch(dir, { implementer: [peek(writes(dir))], "code-reviewer": [peek(() => ({ kind: "ok" }))] });
    // The call of the writer is the first step; the call of the reviewer is the third.
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ at: 0, status: "running", branch: "feat/x", pipeline: "task-cycle", attempt: 1, guaranteed: true });
    expect(seen[1]).toMatchObject({ at: 2, status: "running" });
    expect(seen[1]!.records.map((r: Json) => `${r.step}#${r.attempt} ${r.outcome}`)).toEqual(["code#1 ok", "checks#1 ok"]);
  });

  it("item 1: it holds what a resume cannot read again", async () => {
    const dir = repo();
    const head = git(dir, "rev-parse", "HEAD");
    await launch(dir, bad(dir), { task: { text: "Write the work file", verify: "grep -q good work.txt" } });
    const s = stateOf(dir);
    expect(s).toMatchObject({
      id: RID,
      pipeline: "task-cycle",
      task: { text: "Write the work file", verify: "grep -q good work.txt" },
      base: head,
      lastCommit: head,
      branch: "feat/x",
      attempt: 2,
      guaranteed: true,
    });
    expect(s).not.toHaveProperty("allowedTests");
    expect(s.treeNow).toMatch(/^[0-9a-f]{40}/);
    expect(Object.keys(s.watched)).toContain(".claude/gates.json");
    for (const key of ["feedback", "commitText", "warnings", "lastReport", "switchboard"]) expect(s).toHaveProperty(key);
  });

  it("item 1: a stop is in it with the step that stopped, its name and its reason", async () => {
    const dir = repo();
    const { answer } = await launch(dir, bad(dir));
    expect(answer.kind).toBe("stop");
    const s = stateOf(dir);
    expect(s).toMatchObject({ status: "stopped", at: 1, step: "checks" });
    expect(s.stop).toMatchObject({ name: "attempts-used" });
    expect(s.stop.reason).toContain("all 2 attempts are used");
  });

  it("item 1: a done run says so", async () => {
    const dir = repo();
    await launch(dir, { implementer: [writes(dir)] });
    expect(stateOf(dir)).toMatchObject({ status: "done" });
  });

  it("item 1: no temp file stays beside it (it is written atomically)", async () => {
    const dir = repo();
    await launch(dir, { implementer: [writes(dir)] });
    expect(readdirSync(runFolder(dir, RID)).filter((n) => n.includes(".tmp"))).toEqual([]);
    expect(readdirSync(runFolder(dir, RID))).toContain("state.json");
  });

  it("item 1: a state that cannot be written is a warning, and the run goes on", async () => {
    const dir = repo();
    // The parent of the state file is a regular file, so no write can succeed.
    put(dir, ".claude/tmp/blocker", "x");
    const { answer } = await launch(dir, { implementer: [writes(dir)] }, { stateFile: join(dir, ".claude/tmp/blocker/state.json") });
    expect(answer.kind).toBe("done");
    if (answer.kind !== "done") throw new Error("not done");
    expect(answer.warnings.some((w) => w.startsWith("the state of the run could not be written"))).toBe(true);
  });

  it("item 1: a broken or a foreign state file is a refusal, and the file stays as it was", async () => {
    const dir = repo();
    await launch(dir, bad(dir));
    const file = stateFileOf(dir);
    const good = JSON.parse(readFileSync(file, "utf8")) as Json;
    const broken = ["{ not json", "[]", JSON.stringify({ ...good, at: "one" }), JSON.stringify({ ...good, records: "x" }), JSON.stringify({ ...good, id: "r-20200101-000000" })];
    for (const text of broken) {
      writeFileSync(file, text);
      const r = await resume(dir, {});
      expect(r.code).toBe(1);
      expect(r.text).toContain("refused");
      expect(r.text).toContain("state.json");
      expect(r.calls).toHaveLength(0);
      expect(readFileSync(file, "utf8")).toBe(text);
    }
  });
});

describe("item 9: the report of the last writer and the call numbers survive a resume", () => {
  const jobOf = (dir: string) => ({
    projectDir: dir,
    pipeline: "task-cycle",
    task: { id: RID, text: "Write the work file", verify: "grep -q good work.txt" },
    journal: join(runFolder(dir, RID), "journal.jsonl"),
    stateFile: stateFileOf(dir),
  });

  it("item 9: the state keeps the report of the last writer", async () => {
    const dir = roleRepo();
    const red = reviewWith({ findings: [{ severity: "critical", text: "wrong" }] });
    const f = fake([doneWith({ report: "first report" }), red, doneWith({ report: "second report" }), red]);
    const first = await taskCycleLocked(jobOf(dir), fakeDeps(dir, f.env));
    expect(first.kind).toBe("stop");
    expect(stateOf(dir).lastReport).toBe("second report");
  });

  it("item 9: after a resume the reviewer still reads the report of the writer of the first part", async () => {
    const dir = roleRepo();
    const red = reviewWith({ findings: [{ severity: "critical", text: "wrong" }] });
    const f = fake([doneWith({ report: "the report of part one" }), red, doneWith({ report: "again" }), red]);
    await taskCycleLocked(jobOf(dir), fakeDeps(dir, f.env));
    // The resume is stopped at the review: nothing writes, so the reviewer must get the report that the state kept.
    const g = fake([reviewWith()]);
    const r = await resume(dir, {}, {}, { io: { env: g.env, deps: undefined } });
    expect(r.code).toBe(0);
    const prompt = g.log().map((l) => l.prompt).join("\n");
    expect(prompt).toContain("again");
  });

  it("item 9: the roles number a new call from the highest record in calls/, not from 1", async () => {
    const dir = roleRepo();
    const calls = join(runFolder(dir, RID), "calls");
    mkdirSync(calls, { recursive: true });
    writeFileSync(join(calls, "7-implement.json"), "{}");
    const f = fake([doneWith()]);
    const roles = fakeDeps(dir, f.env);
    const task = { id: RID, text: "x", verify: "" };
    const role = { agent: "claude-code", model: "sonnet", effort: "medium", writes: ["code"] } as unknown as Role;
    await roles.callRole({ name: "implementer", step: "code", role, task, attempt: 1, feedback: null, base: git(dir, "rev-parse", "HEAD"), ran: [], afterWriter: false });
    expect(readdirSync(calls).sort()).toEqual(["7-implement.json", "8-implement.json"]);
  });

  it("item 9: a resumed run goes on with the call numbers: no file of calls/ is written over", async () => {
    const dir = roleRepo();
    const calls = join(runFolder(dir, RID), "calls");
    const badWork = { ...doneWith(), writes: { "work.txt": "bad\n" } };
    const f = fake([badWork, reviewWith(), badWork, reviewWith()]);
    const first = await taskCycleLocked(jobOf(dir), fakeDeps(dir, f.env));
    expect(first.kind).toBe("stop");
    const before = readdirSync(calls).sort();
    expect(before.length).toBeGreaterThan(0);
    const g = fake([doneWith(), reviewWith()]);
    const r = await resume(dir, {}, { comment: "go" }, { io: { env: g.env, deps: undefined } });
    expect(r.code).toBe(0);
    const after = readdirSync(calls).sort();
    // Every earlier file is still there, and the new calls have new numbers.
    expect(after.filter((n) => before.includes(n))).toEqual(before);
    expect(after.length).toBeGreaterThan(before.length);
  });
});
