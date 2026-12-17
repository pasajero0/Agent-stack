/** story1 AC-24 to AC-28: the end run is red, a fix run mends it, a human answers it, or it stops for another reason. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, doneWith, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, commandsOf, resumeRun, runIds, runState, saveState, stateOf, story, storyRepo, task, writesFile } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const END = reviewWith();
const RED = reviewWith({ findings: [{ severity: "critical", text: "the sum is wrong" }] });
const kinds = (dir: string): string[] => stateOf(dir).runs.map((r: { kind: string }) => r.kind);
/** What the fix run writes: its own file, and `work.txt` good, so the tests are green. */
const FIX: Json = { ...doneWith({ commit: { type: "fix", subject: "mend the sum" } }), writes: { "fix.txt": "x\n", "work.txt": "good\n" } };
/** A task whose `work.txt` says bad: the full tests of the end are red. */
const bad = (n: number): Json => ({ ...writesFile(n), writes: { [`t${n}.txt`]: "good\n", ...(n === 1 ? { "work.txt": "bad\n" } : {}) } });

describe("story1 AC-24: a red end run, a fix run, a new end run", () => {
  it("story1 AC-24: a red review starts a fix run whose text holds what was found, with no verify and without the commands of atEnd, then a new end run", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), RED, FIX, reviewWith(), END]);
    expect(r.code).toBe(0);
    expect(kinds(dir)).toEqual(["task", "task", "end", "fix", "end"]);
    const fix = runState(dir, runIds(dir)[3]!);
    expect(fix.workflow).toBe("task");
    expect(fix.task.verify).toBe("");
    expect(fix.leaveOut).toEqual(["test"]);
    expect(fix.task.text).toContain("the sum is wrong");
    expect(fix.task.text).toContain(`The end run ${runIds(dir)[2]} found this:`);
    expect(r.text).toContain("runs: 5 (1 fix run)");
  });

  it("story1 AC-24: a red command of gates.json is the verify of the fix run", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [bad(1), reviewWith(), bad(2), reviewWith(), END, FIX, reviewWith(), END]);
    expect(r.code).toBe(0);
    expect(kinds(dir)).toEqual(["task", "task", "end", "fix", "end"]);
    const fix = runState(dir, runIds(dir)[3]!);
    expect(fix.task.verify).toBe("sh good.sh");
    expect(commandsOf(dir, runIds(dir)[3]!)).toEqual(["task-verify"]);
    expect(commandsOf(dir, runIds(dir)[4]!)).toEqual(["test"]);
  });

  it("story1 AC-24: a fix run that stops ends the story with exit 3; the next call prints its resume command, and starts nothing", async () => {
    const dir = await storyRepo();
    const stop = doneWith({ status: "BLOCKED", report: "no idea", needsHumanDecision: [] });
    const first = await story(dir, [...task(1), ...task(2), RED, stop]);
    expect(first.code).toBe(3);
    expect(kinds(dir)).toEqual(["task", "task", "end", "fix"]);
    const fixId = runIds(dir)[3]!;
    const again = await story(dir, [END]);
    expect(again.code).toBe(3);
    expect(again.text).toContain(`next: agent-stack resume ${fixId}`);
    expect(again.text).toContain(`--from end`);
    expect(again.log).toHaveLength(0);
  });
});

describe("story1 AC-25: a red end run and no fix left", () => {
  it("story1 AC-25: after the fix the end run is red again: no second fix in this call; what was found is printed with the two ways", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), RED, FIX, reviewWith(), RED]);
    expect(r.code).toBe(3);
    expect(kinds(dir)).toEqual(["task", "task", "end", "fix", "end"]);
    const endId = runIds(dir)[4]!;
    expect(r.text).toContain("no fix run is left");
    expect(r.lines.some((l) => l.startsWith("found:") && l.includes("the sum is wrong"))).toBe(true);
    expect(r.text).toContain(`agent-stack resume ${endId} --comment`);
    expect(r.text).toContain(`mend it yourself, commit, then agent-stack story ${PLAN_ID}`);
  });

  it("story1 AC-25: with fixes 0 a red end run stops at once; a human commits, and the next call starts a new end run", async () => {
    const dir = await storyRepo({ fixes: 0 });
    const first = await story(dir, [...task(1), ...task(2), RED]);
    expect(first.code).toBe(3);
    expect(kinds(dir)).toEqual(["task", "task", "end"]);
    writeFileSync(join(dir, "mended.txt"), "x\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "fix: mend by hand");
    const second = await story(dir, [END]);
    expect(second.code).toBe(0);
    expect(kinds(dir)).toEqual(["task", "task", "end", "end"]);
    expect(second.text).toContain("story done");
  });

  it("story1 AC-25: a red command (no review) names only the first way: the human mends it, commits and calls again", async () => {
    const dir = await storyRepo({ fixes: 0 });
    const r = await story(dir, [bad(1), reviewWith(), bad(2), reviewWith(), END]);
    expect(r.code).toBe(3);
    expect(r.text).toContain("mend it yourself, commit");
    expect(r.text).not.toContain("--comment \"<your answer>\"");
  });

  it("story1 AC-25: a red review that a human answers with resume --comment: the end run is done, and the next call says the story is done", async () => {
    const dir = await storyRepo({ fixes: 0 });
    await story(dir, [...task(1), ...task(2), RED]);
    const endId = runIds(dir)[2]!;
    const resumed = await resumeRun(dir, endId, [END], { allowTest: [], comment: "the sum is right; see the spec" });
    expect(resumed.code).toBe(0);
    const r = await story(dir, []);
    expect(r.code).toBe(0);
    expect(r.text).toContain("story done");
    expect(r.log).toHaveLength(0);
    expect(runIds(dir)).toHaveLength(3);
  });
});

describe("story1 AC-26: which run follows", () => {
  it("story1 AC-26: a fix run with no state is followed by a new end run first (AC-18)", async () => {
    const dir = await storyRepo({ fixes: 0 });
    await story(dir, [...task(1), ...task(2), RED]);
    const state = stateOf(dir);
    state.runs.push({ id: "r-20261217-125959", kind: "fix" });
    saveState(dir, state);
    const r = await story(dir, [END]);
    expect(r.code).toBe(0);
    expect(kinds(dir)).toEqual(["task", "task", "end", "fix", "end"]);
  });
});

describe("story1 AC-27: an end run that stopped for another reason than red", () => {
  it("story1 AC-27: a role that fails ends the end run as a stop that is not red: no fix run follows, exit 3, the reason is printed", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), { exit: 2, stdout: "no" }]);
    expect(r.code).toBe(3);
    expect(kinds(dir)).toEqual(["task", "task", "end"]);
    expect(r.text).toContain("is not red, so no fix run follows");
    expect(r.text).toContain("reason:");
  });

  it("story1 AC-27: an end run that a signal aborted ends the story with exit 1", async () => {
    const dir = await storyRepo();
    const ctl = new AbortController();
    const r = await story(dir, [{ ...END, sleepMs: 8000 }], { from: "end" }, { abortAtFirstCall: ctl });
    expect(r.code).toBe(1);
    expect(r.lines).toContain("aborted");
    expect(kinds(dir)).toEqual(["end"]);
  });

  it("story1 AC-27: an end run that is refused ends the story with exit 1", async () => {
    const dir = await storyRepo();
    writeFileSync(join(dir, "dirty.txt"), "x\n");
    const r = await story(dir, [], { from: "end" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("refused:");
  });
});

describe("story1 AC-23: the end run is a run of its own", () => {
  it("story1 AC-23: the end run makes no commit and writes no file", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const head = git(dir, "rev-parse", "HEAD");
    const end = runState(dir, runIds(dir)[2]!);
    expect(end.records.flatMap((x: { commit?: string }) => x.commit ?? [])).toEqual([]);
    expect(end.lastCommit).toBe(head);
  });
});
