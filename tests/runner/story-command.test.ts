/** story1 AC-14 to AC-16, AC-23, AC-28 to AC-30, AC-34, AC-36: a story of two tasks goes to the end run, and says how it ended. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";
import { git } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { doneWith, cleanFakes, reviewWith } from "./role-fixtures.js";
import { PLAN_PATH, SPEC_PATH, commandsOf, folders, runIds, runState, stateOf, story, storyRepo, subjects, task } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const GREEN_END = [reviewWith()];

describe("story1 AC-14: the tasks run one after the other", () => {
  it("story1 AC-14: two tasks and the end run are three runs with three ids, in one second, and the story is done", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    expect(r.code).toBe(0);
    const ids = runIds(dir);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual([...ids].sort());
    expect(stateOf(dir).runs.map((x: { kind: string }) => x.kind)).toEqual(["task", "task", "end"]);
    expect(folders(dir).filter((f) => f.startsWith("r-"))).toEqual(expect.arrayContaining(ids));
    expect(subjects(dir).slice(0, 2)).toEqual(["feat(task): change 2", "feat(task): change 1"]);
    expect(r.text).toContain("story done");
    expect(r.text).toContain("tasks: 2");
    expect(r.text).toContain("runs: 3 (0 fix runs)");
  });

  it("story1 AC-14: the text of a task run starts with the task, then names the plan, the spec, the one task, the criteria and the text", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    const first = r.log[0]!.prompt;
    expect(first).toContain("Task 1: change number 1");
    expect(first).toContain(`Plan: ${PLAN_PATH}`);
    expect(first).toContain(`Spec: ${SPEC_PATH}`);
    expect(first).toContain("Do exactly this one task");
    expect(first).toContain("Criteria: AC-1");
    expect(first).toContain("Write the file t1.txt");
    expect(first).not.toContain("t2.txt");
    // The first line is the subject of the commit when no role gave one: the runs here gave one, so check the first line of the state.
    expect(runState(dir, runIds(dir)[0]!).task.text.split("\n")[0]).toBe("Task 1: change number 1");
    expect(runState(dir, runIds(dir)[1]!).task.verify).toBe("test -f t2.txt");
  });
});

describe("story1 AC-15: a task leaves out the commands of atEnd", () => {
  it("story1 AC-15: the tasks do not run test, and the end run does", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    const [t1, t2, end] = runIds(dir) as [string, string, string];
    expect(commandsOf(dir, t1)).toEqual(["task-verify"]);
    expect(commandsOf(dir, t2)).toEqual(["task-verify"]);
    expect(commandsOf(dir, end)).toEqual(["test"]);
    expect(runState(dir, t1).leaveOut).toEqual(["test"]);
    expect(runState(dir, end).leaveOut).toBeUndefined();
  });
});

describe("story1 AC-23: the end run", () => {
  it("story1 AC-23: it has the review base of the plan run, no verify, and a text that names the plan, the spec, the tasks with commits and what to look for", async () => {
    const dir = await storyRepo();
    const last = git(dir, "rev-list", "--max-count=1", "HEAD", "--", PLAN_PATH);
    await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    const end = runState(dir, runIds(dir)[2]!);
    expect(end.reviewBase).toBe(last);
    expect(end.task.verify).toBe("");
    expect(end.workflow).toBe("story-end");
    const text = end.task.text as string;
    expect(text).toContain(`Plan: ${PLAN_PATH}`);
    expect(text).toContain(`Spec: ${SPEC_PATH}`);
    for (const n of [1, 2]) {
      const made = runState(dir, runIds(dir)[n - 1]!).records.flatMap((x: { commit?: string }) => x.commit ?? []) as string[];
      expect(text).toContain(`- Task ${n}: change number ${n}: commits ${made[0]!.slice(0, 7)}`);
    }
    for (const word of ["criterion of the spec that is not met", "two tasks copied", "crash or in lost data", "another task made weak"]) expect(text).toContain(word);
    // A reader that only reads got the diff from the review base: the work of both tasks.
    expect(end.reviewBase).not.toBe(git(dir, "rev-parse", "HEAD"));
  });
});

describe("story1 AC-16: a stop of a task ends the story", () => {
  it("story1 AC-16: it prints the lines of start for the stop, then how to go on, exits with 3, and starts no later run", async () => {
    const dir = await storyRepo();
    const blocked = doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] });
    const r = await story(dir, [blocked]);
    expect(r.code).toBe(3);
    const id = runIds(dir)[0]!;
    expect(r.text).toContain("stop: blocked");
    expect(r.text).toContain("question: which key?");
    expect(r.text).toContain(`next: agent-stack resume ${id}`);
    expect(r.lines.at(-1)).toContain("next: agent-stack story r-20261217-090000");
    expect(runIds(dir)).toHaveLength(1);
    expect(r.log).toHaveLength(1);
  });

  it("story1 AC-16: a run that is refused ends the story with exit 1 and prints the reasons", async () => {
    const dir = await storyRepo();
    writeFileSync(join(dir, "dirty.txt"), "x\n");
    const r = await story(dir, [...task(1)]);
    expect(r.code).toBe(1);
    expect(r.text).toContain("refused:");
    expect(r.text).toContain("not clean");
    expect(r.log).toHaveLength(0);
  });
});

describe("story1 AC-28: the end of a story", () => {
  it("story1 AC-28: it prints the counts, the commits, the minutes and the cost of the runs, and exits with 0", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    expect(r.code).toBe(0);
    const made = [0, 1].flatMap((i) => runState(dir, runIds(dir)[i]!).records.flatMap((x: { commit?: string }) => x.commit ?? []) as string[]);
    expect(r.text).toContain(`commits: ${made.map((c) => c.slice(0, 7)).join(", ")}`);
    expect(r.text).toMatch(/minutes: \d+(\.\d)?\n/);
    // Five role calls at the cost of the fake: 2 writers, 2 readers, 1 end reader.
    expect(r.text).toContain("cost: $0.05");
  });

  it("story1 AC-28: a cost that is not known for a step is said as not known, never counted as 0", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    const file = join(dir, ".claude/tmp/workflow-runs", runIds(dir)[0]!, "journal.jsonl");
    const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    for (const l of lines) if (l.type === "step" && l.role !== null) l.cost = null;
    writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    const again = await story(dir, []);
    expect(again.text).toContain("cost: not known for some calls");
    expect(again.text).not.toContain("cost: $0.0");
  });

  it("story1 AC-28: stats counts each run of a story as a run, and the files of the story in the folder do not trip it", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    expect(folders(dir)).toEqual(expect.arrayContaining(["story-r-20261217-090000.json"]));
    const lines: string[] = [];
    const code = await statsCommand({}, { projectDir: dir, out: (l) => lines.push(l) });
    const text = lines.join("\n");
    expect(code).toBe(0);
    // The three runs of the story are counted as runs. The only line left out is the hand-made journal of the plan run (no time in it).
    expect(text).toContain("runs of the runner: 3");
    expect(text).toContain("story-end");
    expect(lines.filter((l) => l.startsWith("left out") || l.startsWith("skipped line")).every((l) => l.includes("r-20261217-090000"))).toBe(true);
  });
});

describe("story1 AC-29: the command that no step of the end runs", () => {
  it("story1 AC-29: the last lines name it as not run and say that the human pushes and CI decides", async () => {
    const dir = await storyRepo({ end: [{ step: "review", role: "code-reviewer" }] });
    const r = await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    expect(r.code).toBe(0);
    expect(r.lines.at(-1)).toContain("not run: test");
    expect(r.lines.at(-1)).toContain("CI decides");
  });

  it("story1 AC-29: with test in a step of the end, nothing is said", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    expect(r.text).not.toContain("not run:");
  });
});

describe("story1 AC-30: a story that is done", () => {
  it("story1 AC-30: it is not run again: the command says so, exits with 0 and calls no role", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    const before = runIds(dir);
    const r = await story(dir, []);
    expect(r.code).toBe(0);
    expect(r.text).toContain("the story is already done");
    expect(r.text).toContain("story done");
    expect(r.log).toHaveLength(0);
    expect(runIds(dir)).toEqual(before);
  });

  it("story1 AC-30: when HEAD is not the commit that the last end run saw, a new end run starts", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    writeFileSync(join(dir, "more.txt"), "more\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "docs: more");
    const r = await story(dir, [...GREEN_END]);
    expect(r.code).toBe(0);
    expect(runIds(dir)).toHaveLength(4);
    expect(stateOf(dir).runs.at(-1).kind).toBe("end");
    expect(r.text).not.toContain("already done");
  });
});

describe("story1 AC-34: the program does not push, accept or answer", () => {
  it("story1 AC-34: a story leaves the branch where it was, writes no mark and answers no stop", async () => {
    const dir = await storyRepo();
    const before = git(dir, "rev-parse", "--abbrev-ref", "HEAD");
    await story(dir, [...task(1), ...task(2), ...GREEN_END]);
    expect(git(dir, "rev-parse", "--abbrev-ref", "HEAD")).toBe(before);
    expect(git(dir, "remote")).toBe("");
    const marks = readFileSync(join(dir, ".agents/accepted", "r-20261217-090000.json"), "utf8");
    expect(JSON.parse(marks).run).toBe("r-20261217-090000");
    expect(git(dir, "status", "--porcelain")).toBe("");
  });
});

describe("story1 AC-36: a signal ends the run that works and starts no later one", () => {
  it("story1 AC-36: a signal in the first task ends it with exit 1, and the second task is not started", async () => {
    const dir = await storyRepo();
    const ctl = new AbortController();
    const r = await story(dir, [{ ...task(1)[0], sleepMs: 8000 }, ...task(2)], {}, { abortAtFirstCall: ctl });
    expect(r.code).toBe(1);
    expect(r.lines).toContain("aborted");
    expect(runIds(dir)).toHaveLength(1);
    expect(r.log).toHaveLength(1);
  });
});
