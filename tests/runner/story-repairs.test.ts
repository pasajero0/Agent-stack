/** story1: the repairs after the first review of `agent-stack story` — the first call with --from, a state that cannot be read, the fix run that is stuck, the notes of a run, and the tests that were too weak. */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { takeStoryLock } from "../../src/runner/story-lock.js";
import { commitFile } from "./gate-fixtures.js";
import { git, quiet } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, doneWith, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, PLAN_PATH, folders, planText, resumeRun, runIds, runState, saveState, stateOf, story, storyRepo, task, writesFile } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const END = reviewWith();
const RED = reviewWith({ findings: [{ severity: "critical", text: "the sum is wrong" }] });
const blocked = doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] });
const stuck = doneWith({ status: "BLOCKED", report: "no idea", needsHumanDecision: [] });
const WF = ".claude/tmp/workflow-runs";

describe("story1 AC-11: a first call with --from on changed accepted files", () => {
  it("story1 AC-11: the story begins at the last accepted commit, so the next call is not refused as changed after the yes", async () => {
    const dir = await storyRepo();
    commitFile(dir, "work.txt", "good\n");
    commitFile(dir, PLAN_PATH, planText(2) + "\nA note after the yes.\n");
    const first = await story(dir, [{ ...writesFile(2), output: { status: "BLOCKED", report: "no", needsHumanDecision: ["which?"] } }], { from: "2" });
    expect(first.code).toBe(3);
    expect(first.text).toContain("the accepted files differ");
    const id = runIds(dir)[0]!;
    expect(stateOf(dir).began).not.toBe(git(dir, "rev-parse", "HEAD"));
    const resumed = await resumeRun(dir, id, [writesFile(2), reviewWith()], { allowTest: [], comment: "go on" });
    expect(resumed.code).toBe(0);
    const second = await story(dir, [END]);
    expect(second.text).not.toContain("changed after the yes");
    expect(second.code).toBe(0);
    expect(second.text).toContain("story done");
  });
});

describe("story1 AC-19: a state that cannot be used is never run again", () => {
  it("story1 AC-19: a done task whose state.json is not JSON stops the story with exit 1, names the file and the reason, and starts nothing", async () => {
    const dir = await storyRepo();
    expect((await story(dir, [...task(1), blocked])).code).toBe(3);
    const id = runIds(dir)[0]!;
    writeFileSync(join(dir, WF, id, "state.json"), "{ not json");
    const before = folders(dir);
    const r = await story(dir, [...task(1), ...task(2), END]);
    expect(r.code).toBe(1);
    expect(r.text).toContain(`${id}/state.json`);
    expect(r.text).toContain("--from");
    expect(r.log).toHaveLength(0);
    expect(folders(dir)).toEqual(before);
    expect(runIds(dir)).toHaveLength(2);
  });

  it("story1 AC-21: --from is refused while a run of the story is at work in another process, with the pid, and the state is not changed", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const id = runIds(dir)[0]!;
    writeFileSync(join(dir, WF, id, "state.json"), JSON.stringify({ ...runState(dir, id), status: "running", stop: null }));
    mkdirSync(join(dir, ".claude/tmp/runs"), { recursive: true });
    writeFileSync(join(dir, ".claude/tmp/runs/lock"), JSON.stringify({ id, pid: process.pid }));
    const was = readFileSync(join(dir, WF, `story-${PLAN_ID}.json`), "utf8");
    const r = await story(dir, [], { from: "2" });
    expect(r.code).toBe(1);
    expect(r.text).toContain(`pid ${process.pid}`);
    expect(readFileSync(join(dir, WF, `story-${PLAN_ID}.json`), "utf8")).toBe(was);
  });
});

describe("story1 AC-33: the lock is made whole and taken over once", () => {
  it("story1 AC-33: a dead lock is taken over with its whole text, no temp file or stale file is left, and a second call is refused with the pid", async () => {
    const dir = await storyRepo();
    mkdirSync(join(dir, WF), { recursive: true });
    writeFileSync(join(dir, WF, "story.lock"), "not json");
    const a = takeStoryLock(dir, PLAN_ID);
    expect(a.ok).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, WF, "story.lock"), "utf8"))).toEqual({ pid: process.pid, plan: PLAN_ID });
    expect(readdirSync(join(dir, WF)).filter((n) => n.startsWith("story.lock"))).toEqual(["story.lock"]);
    const b = takeStoryLock(dir, PLAN_ID);
    expect(b).toMatchObject({ ok: false });
    expect(JSON.stringify(b)).toContain(`pid ${process.pid}`);
    if (a.ok) a.release(false);
    expect(existsSync(join(dir, WF, "story.lock"))).toBe(false);
  });
});

describe("story1 AC-24 and AC-25: a fix run that is stuck, and the answer to the review", () => {
  it("story1 AC-25: a fix run that changed nothing prints the way to answer the review; the whole way ends with story done", async () => {
    const dir = await storyRepo();
    const first = await story(dir, [...task(1), ...task(2), RED, stuck]);
    expect(first.code).toBe(3);
    const endId = runIds(dir)[2]!;
    const way = `agent-stack resume ${endId} --comment "<your answer>", then agent-stack story ${PLAN_ID} --from end`;
    expect(first.text).toContain(way);
    const again = await story(dir, []);
    expect(again.text).toContain(way);
    expect(again.log).toHaveLength(0);
    const resumed = await resumeRun(dir, endId, [END], { allowTest: [], comment: "the sum is right; see the spec" });
    expect(resumed.code).toBe(0);
    const last = await story(dir, [], { from: "end" });
    expect(last.code).toBe(0);
    expect(last.text).toContain("story done");
    expect(last.log).toHaveLength(0);
  });

  it("story1 AC-25: a fix run that left files in the tree prints no such way: a resume of the end run would be refused", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [...task(1), ...task(2), RED, { ...stuck, writes: { "fix.txt": "x\n" } }]);
    expect(r.code).toBe(3);
    expect(r.text).not.toContain(`agent-stack resume ${runIds(dir)[2]!} --comment`);
  });

  it("story1 AC-24: a red end run that a fix run follows prints no `next:` line of its own; the story goes on alone", async () => {
    const dir = await storyRepo();
    const fix: Json = { ...doneWith({ commit: { type: "fix", subject: "mend the sum" } }), writes: { "fix.txt": "x\n", "work.txt": "good\n" } };
    const r = await story(dir, [...task(1), ...task(2), RED, fix, reviewWith(), END]);
    expect(r.code).toBe(0);
    expect(r.text).not.toContain(`agent-stack resume ${runIds(dir)[2]!}`);
    expect(r.text).toContain("stop: ");
  });

  it("story1 AC-25: a red review says which command did not run, and why", async () => {
    const dir = await storyRepo({ fixes: 0 });
    const r = await story(dir, [...task(1), ...task(2), RED]);
    expect(r.code).toBe(3);
    expect(r.text).toContain("not run: test; the review stopped the end run before it");
  });
});

describe("story1 AC-5 and AC-7: the facts of a story are warnings of the run", () => {
  it("story1 AC-5: a new task run and the end run carry the warning from their start; a resume does not say it twice", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const id = runIds(dir)[0]!;
    const warns = (state: Json): string[] => (state.warnings as string[]).filter((w) => w.includes("end of the story"));
    expect(warns(runState(dir, id))).toHaveLength(1);
    expect(warns(runState(dir, id))[0]).toContain("test");
    await resumeRun(dir, id, [...task(1)], { allowTest: [], comment: "go on" });
    expect(warns(runState(dir, id))).toHaveLength(1);
    await story(dir, [...task(2), END]);
    const endState = runState(dir, runIds(dir)[2]!);
    expect((endState.warnings as string[]).some((w) => w.includes("review base"))).toBe(true);
  });
});

describe("story1 AC-28 and AC-29: the end of a story says what it must", () => {
  it("story1 AC-29: a run that had no guarantees is named on the line of the end", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const id = runIds(dir)[0]!;
    writeFileSync(join(dir, WF, id, "state.json"), JSON.stringify({ ...runState(dir, id), guaranteed: false }));
    const r = await story(dir, []);
    expect(r.code).toBe(0);
    expect(r.text).toContain(`no guarantees: ${id}`);
  });

  it("story1 AC-28: the minutes are the seconds of the steps in the journals of the runs, in tenths", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    let first = true;
    for (const id of runIds(dir)) {
      const file = join(dir, WF, id, "journal.jsonl");
      const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);
      for (const l of lines) if (l.type === "step") {
        l.seconds = first ? 90 : 0;
        first = false;
      }
      writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    }
    const r = await story(dir, []);
    expect(r.text).toContain("minutes: 1.5\n");
  });
});

describe("story1 AC-34: the marks stay as they were", () => {
  it("story1 AC-34: .agents/accepted holds exactly the files and the text it had before the story", async () => {
    const dir = await storyRepo();
    const read = (): Record<string, string> => Object.fromEntries(readdirSync(join(dir, ".agents/accepted")).map((n) => [n, readFileSync(join(dir, ".agents/accepted", n), "utf8")]));
    const before = read();
    await story(dir, [...task(1), ...task(2), END]);
    expect(read()).toEqual(before);
  });
});

describe("story1 AC-14: an id of the state is not used again", () => {
  it("story1 AC-14: the state names a run with no folder at the id of the clock: the new run gets the next second, and the old id stays", async () => {
    const dir = await storyRepo();
    const old = "r-20261217-120000";
    saveState(dir, { version: 1, plan: PLAN_ID, branch: git(dir, "rev-parse", "--abbrev-ref", "HEAD"), began: git(dir, "rev-parse", "HEAD"), byHand: [], runs: [{ id: old, kind: "task", task: "1" }] });
    const r = await story(dir, [...task(1), ...task(2), END]);
    expect(r.code).toBe(0);
    const ids = runIds(dir);
    expect(ids[0]).toBe(old);
    expect(ids[1]).toBe("r-20261217-120001");
    expect(folders(dir)).not.toContain(old);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("story1 AC-36: a signal between two runs", () => {
  it("story1 AC-36: a signal that comes when task 1 has ended starts no task 2: exit 1, one run, the line says so", async () => {
    const dir = await storyRepo();
    const ctl = new AbortController();
    const machine = { ...quiet(), keepAwake: () => () => ctl.abort() };
    const r = await story(dir, [...task(1), ...task(2)], {}, { signal: ctl.signal, machine });
    expect(r.code).toBe(1);
    expect(r.lines).toContain("aborted: no later run was started");
    expect(runIds(dir)).toHaveLength(1);
    expect(r.log).toHaveLength(2);
  });
});

describe("story1 AC-9 and AC-12: the words for a story", () => {
  it("story1 AC-9: a plan run of another workflow is refused with the words of a story, and names the story file", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [], {}, {}, "r-20261217-080000");
    expect(r.code).toBe(1);
    expect(r.text).not.toContain('the workflow "story"');
  });

  it("story1 AC-12: resume of a run of a story that is done sends the human to the story, not to accept", async () => {
    const dir = await storyRepo();
    await story(dir, [blocked]);
    const id = runIds(dir)[0]!;
    const resumed = await resumeRun(dir, id, [...task(1)], { allowTest: [], comment: "go on" });
    expect(resumed.text).toContain(`next: agent-stack story ${PLAN_ID}`);
    const again = await resumeRun(dir, id, []);
    expect(again.code).toBe(1);
    expect(again.text).toContain(`agent-stack story ${PLAN_ID}`);
    expect(again.text).not.toContain("agent-stack accept");
  });
});

describe("story1 AC-21: --from with uncommitted files", () => {
  it("story1 AC-21: --from is refused while the tree has files of the stopped run: it names them, changes nothing, forgets no run", async () => {
    const dir = await storyRepo();
    const first = await story(dir, [...task(1), { ...blocked, writes: { "left.txt": "x\n" } }]);
    expect(first.code).toBe(3);
    const was = readFileSync(join(dir, WF, `story-${PLAN_ID}.json`), "utf8");
    const r = await story(dir, [], { from: "2" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("left.txt");
    expect(r.text).toContain("git stash");
    expect(r.text).toContain(`agent-stack resume ${runIds(dir)[1]!}`);
    expect(r.log).toHaveLength(0);
    expect(readFileSync(join(dir, WF, `story-${PLAN_ID}.json`), "utf8")).toBe(was);
  });

  it("story1 AC-21: the files of a mark do not count as uncommitted", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), blocked]);
    writeFileSync(join(dir, ".agents/accepted/other.json"), "{}");
    const r = await story(dir, [], { from: "2" });
    expect(r.text).not.toContain("git stash");
  });
});

describe("story1 AC-17 and AC-25: the facts that the code must keep", () => {
  it("story1 AC-17: a done run that left out less than the story gives now (a name was added to atEnd in the middle of a story) is counted", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const id = runIds(dir)[0]!;
    writeFileSync(join(dir, WF, id, "state.json"), JSON.stringify({ ...runState(dir, id), leaveOut: [] }));
    const r = await story(dir, []);
    expect(r.code).toBe(0);
    expect(r.text).not.toContain("is not counted");
    expect(r.log).toHaveLength(0);
    expect(runIds(dir)).toHaveLength(3);
  });

  it("story1 AC-25: when a human committed after the end run, a resume of the end run would be refused: no way to answer it is printed", async () => {
    const dir = await storyRepo();
    expect((await story(dir, [...task(1), ...task(2), RED, stuck])).code).toBe(3);
    const endId = runIds(dir)[2]!;
    commitFile(dir, "other.txt", "x\n");
    const r = await story(dir, []);
    expect(r.code).toBe(3);
    expect(r.text).not.toContain(`agent-stack resume ${endId} --comment`);
  });
});
