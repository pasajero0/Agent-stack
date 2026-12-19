/** story1 AC-16 to AC-22, AC-31, AC-33: a story that stops, is killed, is told what a human did, and goes on. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";
import { storyCommand } from "../../src/commands/story.js";
import { commitFile } from "./gate-fixtures.js";
import { git, quiet } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, folders, resumeRun, runIds, runState, saveRunState, stateOf, story, storyRepo, task } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const blocked = doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] });
const END = reviewWith();
const LOCK = ".claude/tmp/workflow-runs/story.lock";

describe("story1 AC-17: a task that stopped, was answered by resume, and the story goes on", () => {
  it("story1 AC-17: the task of a done run is not run again; the story goes on with the next task and the end", async () => {
    const dir = await storyRepo();
    const first = await story(dir, [blocked]);
    expect(first.code).toBe(3);
    const id = runIds(dir)[0]!;
    const resumed = await resumeRun(dir, id, [...task(1)], { allowTest: [], comment: "use key A" });
    expect(resumed.code).toBe(0);
    const second = await story(dir, [...task(2), END]);
    expect(second.code).toBe(0);
    expect(second.log).toHaveLength(3);
    expect(runIds(dir)).toHaveLength(3);
    expect(runIds(dir)[0]).toBe(id);
    expect(second.log[0]!.prompt).toContain("Task 2: change number 2");
    expect(second.text).toContain("story done");
  });

  it("story1 AC-17: a done run that left out other commands than the story gives is named and not counted", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), blocked]);
    const id = runIds(dir)[0]!;
    saveRunState(dir, id, { ...runState(dir, id), leaveOut: ["lint"] });
    const r = await story(dir, []);
    expect(r.code).toBe(1);
    expect(r.text).toContain(`task 1 (run ${id}) is not counted`);
    expect(r.text).toContain("it left out lint");
    expect(r.text).toContain("--from");
    expect(r.log).toHaveLength(0);
  });

  it("story1 AC-17: an end run with another review base is named and a new end run takes its place", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const end = runIds(dir)[2]!;
    saveRunState(dir, end, { ...runState(dir, end), reviewBase: git(dir, "rev-parse", "HEAD") });
    const r = await story(dir, [END]);
    expect(r.code).toBe(0);
    expect(r.text).toContain(`the end run (run ${end}) is not counted`);
    expect(runIds(dir)).toHaveLength(4);
  });
});

describe("story1 AC-18: a run that left no state", () => {
  it("story1 AC-18: a task refused for a file that is not committed counts as not started: clean again, the next call starts it with a new run", async () => {
    const dir = await storyRepo();
    writeFileSync(join(dir, "dirty.txt"), "x\n");
    const first = await story(dir, [...task(1)]);
    expect(first.code).toBe(1);
    const lost = runIds(dir)[0]!;
    expect(folders(dir)).not.toContain(lost);
    rmSync(join(dir, "dirty.txt"));
    const second = await story(dir, [...task(1), ...task(2), END]);
    expect(second.code).toBe(0);
    expect(runIds(dir)).toHaveLength(4);
    expect(runIds(dir)).toContain(lost);
    expect(folders(dir)).not.toContain(lost);
  });
});

describe("story1 AC-19: a stop that nobody went on with", () => {
  it("story1 AC-19: a task that stopped and nobody went on with: nothing starts, the resume command and the way of AC-21 are printed, exit 3", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const id = runIds(dir)[0]!;
    const r = await story(dir, [...task(1)]);
    expect(r.code).toBe(3);
    expect(r.log).toHaveLength(0);
    expect(r.text).toContain(`next: agent-stack resume ${id}`);
    expect(r.text).toContain(`agent-stack story ${PLAN_ID} --from 1`);
    expect(r.text).toContain(`agent-stack story ${PLAN_ID} --from 2`);
    expect(runIds(dir)).toEqual([id]);
  });

  it("story1 AC-19: a run that a kill left (the state says running, no process holds it) counts as a stop", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const id = runIds(dir)[0]!;
    saveRunState(dir, id, { ...runState(dir, id), status: "running", stop: null });
    const r = await story(dir, []);
    expect(r.code).toBe(3);
    expect(r.text).toContain(`next: agent-stack resume ${id}`);
  });

  it("story1 AC-19: a run at work in another process is refused, with the pid", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const id = runIds(dir)[0]!;
    saveRunState(dir, id, { ...runState(dir, id), status: "running", stop: null });
    mkdirSync(join(dir, ".claude/tmp/runs"), { recursive: true });
    writeFileSync(join(dir, ".claude/tmp/runs/lock"), JSON.stringify({ id, pid: process.pid }));
    const r = await story(dir, []);
    expect(r.code).toBe(1);
    expect(r.text).toContain(`pid ${process.pid}`);
    expect(r.log).toHaveLength(0);
  });
});

describe("story1 AC-20 and AC-21: a commit that is gone, and what a human did by hand", () => {
  it("story1 AC-20: the commit of a done task is not in the history: nothing starts, the task and the commit are named, exit 1", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const lost = git(dir, "rev-parse", "--short", "HEAD");
    git(dir, "reset", "-q", "--hard", "HEAD~1");
    const r = await story(dir, [...task(2)]);
    expect(r.code).toBe(1);
    expect(r.log).toHaveLength(0);
    expect(r.text).toContain("task 2");
    expect(r.text).toContain(lost);
    expect(r.text).toContain(`agent-stack story ${PLAN_ID} --from 2`);
  });

  it("story1 AC-21: after the commit was undone, --from 2 runs task 2 again and a new end run follows; task 1 stays done", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    git(dir, "reset", "-q", "--hard", "HEAD~1");
    const r = await story(dir, [...task(2), END], { from: "2" });
    expect(r.code).toBe(0);
    expect(r.log).toHaveLength(3);
    expect(stateOf(dir).byHand).toEqual([]);
    expect(runIds(dir)).toHaveLength(4);
    expect(r.text).toContain("story done");
  });

  it("story1 AC-21: --from end with no story state counts all tasks as done by hand and starts the end run, which names them", async () => {
    const dir = await storyRepo();
    // The tasks were done by hand: the work that the full tests of the end need is in the repository.
    commitFile(dir, "work.txt", "good\n");
    const r = await story(dir, [END], { from: "end" });
    expect(r.code).toBe(0);
    expect(r.text).toContain("warning: task 1 is done by hand");
    expect(r.text).toContain("warning: task 2 is done by hand");
    expect(stateOf(dir).byHand).toEqual(["1", "2"]);
    expect(runState(dir, runIds(dir)[0]!).task.text).toContain("- Task 1: change number 1: done by a human, by hand");
    const later = await story(dir, []);
    expect(later.text).toContain("the story is already done");
    expect(later.text).toContain("warning: task 2 is done by hand");
  });

  it("story1 AC-21: --from 2 counts task 1 as done by hand, in this call and in the next; the run of task 1 is not started", async () => {
    const dir = await storyRepo();
    const first = await story(dir, [blocked], { from: "2" });
    expect(first.code).toBe(3);
    expect(stateOf(dir).byHand).toEqual(["1"]);
    expect(first.log[0]!.prompt).toContain("Task 2: change number 2");
    expect(stateOf(dir).runs.map((x: { task?: string }) => x.task)).toEqual(["2"]);
    const later = await story(dir, []);
    expect(later.text).toContain("warning: task 1 is done by hand");
  });

  it("story1 AC-21: a number that is not a task is refused, and the state is not touched", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const bytes = readFileSync(join(dir, ".claude/tmp/workflow-runs", `story-${PLAN_ID}.json`), "utf8");
    const r = await story(dir, [], { from: "9" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("the plan has no task 9");
    expect(readFileSync(join(dir, ".claude/tmp/workflow-runs", `story-${PLAN_ID}.json`), "utf8")).toBe(bytes);
  });
});

describe("story1 AC-22: the branch of the story", () => {
  it("story1 AC-22: on another branch than the story began on, the command is refused", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    git(dir, "checkout", "-q", "-b", "feat/other");
    const r = await story(dir, [...task(1)]);
    expect(r.code).toBe(1);
    expect(r.text).toContain("began on the branch feat/x");
    expect(r.log).toHaveLength(0);
  });
});

describe("story1 AC-31: the state is written before each run starts", () => {
  it("story1 AC-31: the state has the id of the run while the run is at work, and it is written by a rename", async () => {
    const dir = await storyRepo();
    const seen: string[][] = [];
    const f = fake([...task(1), ...task(2), END]);
    const out = (line: string): void => {
      if (line.startsWith("step code#1")) seen.push(runIds(dir));
    };
    await storyCommand(PLAN_ID, {}, { projectDir: dir, out, env: f.env, machine: quiet(), now: () => new Date(2026, 11, 17, 12, 0, 0) });
    // At the first step line of a task, the run of that task is already in the state.
    expect(seen.map((x) => x.length)).toEqual([1, 2]);
    expect(folders(dir).filter((x) => x.endsWith(".tmp"))).toEqual([]);
  });

  it("story1 AC-31: a kill between two writes loses no run: the state names a run that has no folder, and the next call finds it", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const state = stateOf(dir);
    state.runs.push({ id: "r-20261217-120005", kind: "task", task: "2" });
    writeFileSync(join(dir, ".claude/tmp/workflow-runs", `story-${PLAN_ID}.json`), JSON.stringify(state, null, 2));
    expect(folders(dir)).not.toContain("r-20261217-120005");
    const r = await story(dir, []);
    // The last run of the story left no state: it counts as not started; the stopped task 1 before it is the one that waits.
    expect(r.code).toBe(3);
    expect(r.text).toContain(runIds(dir)[0]!);
  });
});

describe("story1 AC-33: one story command at a time", () => {
  it("story1 AC-33: a live pid in the lock refuses the call with the pid, and nothing is written", async () => {
    const dir = await storyRepo();
    writeFileSync(join(dir, LOCK), JSON.stringify({ pid: process.pid, plan: PLAN_ID }));
    const r = await story(dir, [...task(1)]);
    expect(r.code).toBe(1);
    expect(r.text).toContain(`pid ${process.pid}`);
    expect(r.log).toHaveLength(0);
    expect(existsSync(join(dir, ".claude/tmp/workflow-runs", `story-${PLAN_ID}.json`))).toBe(false);
    expect(JSON.parse(readFileSync(join(dir, LOCK), "utf8")).pid).toBe(process.pid);
  });

  it("story1 AC-33: the lock of a dead pid, or one that cannot be read, is taken over, and it is freed at the end", async () => {
    const dir = await storyRepo();
    const gone = spawnSync("node", ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
    writeFileSync(join(dir, LOCK), JSON.stringify({ pid: Number(gone), plan: PLAN_ID }));
    expect((await story(dir, [blocked])).code).toBe(3);
    expect(existsSync(join(dir, LOCK))).toBe(false);
    writeFileSync(join(dir, LOCK), "not json");
    expect((await story(dir, [])).code).toBe(3);
    expect(existsSync(join(dir, LOCK))).toBe(false);
  });

  it("story1 AC-33: the lock is held between two runs", async () => {
    const dir = await storyRepo();
    const held: boolean[] = [];
    const f = fake([...task(1), ...task(2), END]);
    const out = (line: string): void => void held.push(existsSync(join(dir, LOCK)) && line !== "");
    await storyCommand(PLAN_ID, {}, { projectDir: dir, out, env: f.env, machine: quiet(), now: () => new Date(2026, 11, 17, 12, 0, 0) });
    expect(held.length).toBeGreaterThan(8);
    expect(held.every(Boolean)).toBe(true);
    expect(existsSync(join(dir, LOCK))).toBe(false);
  });
});

describe("story1 AC-32: a story state that cannot be used", () => {
  it("story1 AC-32: a state that cannot be read is refused and not overwritten; the refusal names the file and says --from", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const file = join(dir, ".claude/tmp/workflow-runs", `story-${PLAN_ID}.json`);
    writeFileSync(file, "{ not json");
    const r = await story(dir, [...task(1)]);
    expect(r.code).toBe(1);
    expect(r.text).toContain(`story-${PLAN_ID}.json`);
    expect(r.text).toContain("move it away");
    expect(r.text).toContain("--from");
    expect(readFileSync(file, "utf8")).toBe("{ not json");
    expect(r.log).toHaveLength(0);
  });

  it("story1 AC-32: the state of another plan run is refused too", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const file = join(dir, ".claude/tmp/workflow-runs", `story-${PLAN_ID}.json`);
    writeFileSync(file, JSON.stringify({ ...stateOf(dir), plan: "r-20261217-090001" }));
    const r = await story(dir, []);
    expect(r.code).toBe(1);
    expect(r.text).toContain("is not the state of the story");
    expect(JSON.parse(readFileSync(file, "utf8")).plan).toBe("r-20261217-090001");
  });
});
