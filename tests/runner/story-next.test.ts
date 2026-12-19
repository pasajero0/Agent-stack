/**
 * The table of the decision function of a story: the state of the story, and what comes next (story1 AC-16 to AC-30).
 * `next` has no side effect, so each row is one fact set and one answer.
 *
 * | state of the story                                       | comes next                          | AC        |
 * | -------------------------------------------------------- | ----------------------------------- | --------- |
 * | a task has no run, or its run left no state              | start that task (a new run)         | AC-17, 18 |
 * | a task is done by hand                                   | the task is skipped                 | AC-21     |
 * | the run of a task is done                                | the next task                       | AC-17     |
 * | a done task run lost a commit, or leaves out other names | stop, exit 1, names the task       | AC-17, 20 |
 * | a task or fix run stopped, aborted or was killed         | stop, exit 3, the resume command    | AC-19     |
 * | the last run is at work in another process               | stop, exit 1, the pid               | AC-19     |
 * | a task or fix run of this call stopped                   | stop, exit 3                        | AC-16     |
 * | a run of this call was refused or aborted                | stop, exit 1                        | AC-16, 27 |
 * | all tasks done, no end run                               | start the end run                   | AC-23     |
 * | the last run is an end run that is not done              | start a new end run                 | AC-18, 26 |
 * | the last run is a fix run that is done or has no state   | start a new end run                 | AC-26     |
 * | the end run of this call is red, a fix is left           | start a fix run                     | AC-24     |
 * | the end run of this call is red, no fix is left          | stop, exit 3, what was found        | AC-25     |
 * | the end run of this call stopped, not red                | stop, exit 3, the reason            | AC-27     |
 * | the last run is a done end run, HEAD as it saw           | the story is done                   | AC-28, 30 |
 * | the last run is a done end run, HEAD moved               | start a new end run                 | AC-30     |
 */
import { describe, expect, it } from "vitest";
import { stopLines } from "../../src/runner/story-lines.js";
import { applyFrom, fixVerify, next, type Facts, type RunView, type StoryRun } from "../../src/runner/story-next.js";
import type { StepRecord } from "../../src/runner/types.js";

const task = (n: string, id = `r-20261217-10000${n}`): StoryRun => ({ id, kind: "task", task: n });
const end = (id: string): StoryRun => ({ id, kind: "end" });
const fix = (id: string): StoryRun => ({ id, kind: "fix" });
const done: RunView = { kind: "done", commits: [] };

/** The facts of a plan of two tasks; a row changes what it needs. */
function facts(over: Partial<Facts> = {}): Facts {
  return { tasks: ["1", "2"], byHand: [], runs: [], views: {}, fixesLeft: 1, just: null, ...over };
}

/** The runs of the two tasks, both done. */
const BOTH = { runs: [task("1"), task("2")], views: { "r-20261217-100001": done, "r-20261217-100002": done } };

const E1 = "r-20261217-110000";
const F1 = "r-20261217-120000";

describe("story1 AC-17: which task comes next", () => {
  it("story1 AC-17: a story with no run starts task 1", () => {
    expect(next(facts())).toEqual({ kind: "task", n: "1" });
  });

  it("story1 AC-17: a task with a done run is not run again; the next task starts", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": done } });
    expect(next(f)).toEqual({ kind: "task", n: "2" });
  });

  it("story1 AC-18: a run that left no state counts as not started: the task starts again", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": { kind: "none" } } });
    expect(next(f)).toEqual({ kind: "task", n: "1" });
  });

  it("story1 AC-18: the newest run of a task counts, not the first", () => {
    const f = facts({ runs: [task("1", "r-20261217-100000"), task("1", "r-20261217-100005")], views: { "r-20261217-100000": { kind: "none" }, "r-20261217-100005": done } });
    expect(next(f)).toEqual({ kind: "task", n: "2" });
  });

  it("story1 AC-21: a task done by hand is skipped, also when an old run of it is open", () => {
    const f = facts({ byHand: ["1"], runs: [task("1")], views: { "r-20261217-100001": { kind: "open" } } });
    expect(next(f)).toEqual({ kind: "task", n: "2" });
  });

  it("story1 AC-21: all tasks by hand go straight to the end run", () => {
    expect(next(facts({ byHand: ["1", "2"] }))).toEqual({ kind: "end" });
  });

  it("story1 AC-20: a done run whose commit is not in the history of HEAD stops the story with exit 1", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": { kind: "gone", commit: "abc1234" } } });
    expect(next(f)).toEqual({ kind: "stop", code: 1, why: "gone", run: task("1"), detail: "abc1234" });
  });

  it("story1 AC-17: a done run that left out other commands stops the task like a lost commit", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": { kind: "differs", what: "it left out lint" } } });
    expect(next(f)).toEqual({ kind: "stop", code: 1, why: "differs", run: task("1"), detail: "it left out lint" });
  });

  it("story1 AC-19: a task run that stopped and nobody went on with stops the story with exit 3", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": { kind: "open" } } });
    expect(next(f)).toEqual({ kind: "stop", code: 3, why: "open", run: task("1") });
  });

  it("story1 AC-19: a task run at work in another process is refused, with its pid", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": { kind: "alive", pid: 4242 } } });
    expect(next(f)).toEqual({ kind: "stop", code: 1, why: "alive", run: task("1"), detail: "4242" });
  });
});

describe("story1 AC-16: what happened in this call", () => {
  const ran = (kind: StoryRun["kind"], result: NonNullable<Facts["just"]>["result"]): Facts =>
    facts({ runs: [kind === "task" ? task("1") : kind === "fix" ? fix(F1) : end(E1)], views: { "r-20261217-100001": { kind: "open" } }, just: { kind, result } });

  it("story1 AC-16: a task that stopped ends the story with exit 3 and starts no later run", () => {
    expect(next(ran("task", "stop"))).toMatchObject({ kind: "stop", code: 3, why: "stopped" });
  });

  it("story1 AC-16: a fix run that stopped ends the story with exit 3", () => {
    expect(next(ran("fix", "stop"))).toMatchObject({ kind: "stop", code: 3, why: "stopped" });
  });

  it("story1 AC-16: a task that was aborted or refused ends the story with exit 1", () => {
    expect(next(ran("task", "aborted"))).toMatchObject({ kind: "stop", code: 1, why: "ended" });
    expect(next(ran("task", "refused"))).toMatchObject({ kind: "stop", code: 1, why: "ended" });
  });

  it("story1 AC-16: a task that was red (a stop that a step caused) is a stop, not a reason for a fix", () => {
    expect(next(ran("task", "red"))).toMatchObject({ kind: "stop", code: 3, why: "stopped" });
  });

  it("story1 AC-27: an end run that was aborted or refused ends the story with exit 1", () => {
    expect(next({ ...ran("end", "aborted"), ...BOTH })).toMatchObject({ kind: "stop", code: 1, why: "ended" });
    expect(next({ ...ran("end", "refused"), ...BOTH })).toMatchObject({ kind: "stop", code: 1, why: "ended" });
  });
});

describe("story1 AC-23 to AC-30: the end", () => {
  const withEnd = (view: RunView, over: Partial<Facts> = {}): Facts => facts({ runs: [...BOTH.runs, end(E1)], views: { ...BOTH.views, [E1]: view }, ...over });

  it("story1 AC-23: all tasks done and no end run: the end run starts", () => {
    expect(next(facts(BOTH))).toEqual({ kind: "end" });
  });

  it("story1 AC-26: an end run that is not done (stopped, killed, no state, other facts, lost commit) is followed by a new end run", () => {
    for (const view of [{ kind: "open" }, { kind: "none" }, { kind: "differs", what: "x" }, { kind: "gone", commit: "abc" }] as RunView[]) {
      expect(next(withEnd(view))).toEqual({ kind: "end" });
    }
  });

  it("story1 AC-19: an end run at work in another process is refused, with its pid", () => {
    expect(next(withEnd({ kind: "alive", pid: 77 }))).toMatchObject({ kind: "stop", code: 1, why: "alive", detail: "77" });
  });

  it("story1 AC-24: a red end run with a fix left starts the fix run", () => {
    expect(next(withEnd({ kind: "open" }, { just: { kind: "end", result: "red" }, fixesLeft: 1 }))).toEqual({ kind: "fix" });
  });

  it("story1 AC-25: a red end run with no fix left stops the story with exit 3 and what was found", () => {
    expect(next(withEnd({ kind: "open" }, { just: { kind: "end", result: "red" }, fixesLeft: 0 }))).toMatchObject({ kind: "stop", code: 3, why: "red-no-fix" });
  });

  it("story1 AC-27: an end run that stopped for another reason than red starts no fix run", () => {
    expect(next(withEnd({ kind: "open" }, { just: { kind: "end", result: "stop" }, fixesLeft: 1 }))).toMatchObject({ kind: "stop", code: 3, why: "end-stopped" });
  });

  it("story1 AC-26: a fix run that is done is followed by a new end run", () => {
    const f = facts({ runs: [...BOTH.runs, end(E1), fix(F1)], views: { ...BOTH.views, [E1]: { kind: "open" }, [F1]: done } });
    expect(next(f)).toEqual({ kind: "end" });
  });

  it("story1 AC-18: a fix run with no state is followed by a new end run first", () => {
    const f = facts({ runs: [...BOTH.runs, end(E1), fix(F1)], views: { ...BOTH.views, [E1]: { kind: "open" }, [F1]: { kind: "none" } } });
    expect(next(f)).toEqual({ kind: "end" });
  });

  it("story1 AC-19: a fix run that stopped and nobody went on with stops the story with exit 3", () => {
    const f = facts({ runs: [...BOTH.runs, end(E1), fix(F1)], views: { ...BOTH.views, [E1]: { kind: "open" }, [F1]: { kind: "open" } } });
    expect(next(f)).toMatchObject({ kind: "stop", code: 3, why: "open", run: fix(F1) });
  });

  it("story1 AC-28: a done end run ends the story; it ran in this call, so nothing is said of an older story", () => {
    expect(next(withEnd({ kind: "done", commits: [] }, { just: { kind: "end", result: "done" } }))).toEqual({ kind: "done", again: false });
  });

  it("story1 AC-28: a done end run that a human brought there with resume ends the story too", () => {
    expect(next(withEnd({ kind: "done", commits: [] }))).toEqual({ kind: "done", again: true });
  });

  it("story1 AC-30: a story that is done is not run again, and HEAD that moved starts a new end run", () => {
    expect(next(withEnd({ kind: "done", commits: [], moved: false }))).toEqual({ kind: "done", again: true });
    expect(next(withEnd({ kind: "done", commits: [], moved: true }))).toEqual({ kind: "end" });
  });
});

describe("story1 AC-21: --from", () => {
  const three = { tasks: ["1", "2", "3"] };
  const t = (n: string): StoryRun => task(n, `r-20261217-10000${n}`);

  it("story1 AC-21: --from 2 counts task 1 as done by hand and starts no old run of task 2 or later", () => {
    const r = applyFrom({ ...three, byHand: [], runs: [t("2"), t("3")], views: { "r-20261217-100002": { kind: "open" }, "r-20261217-100003": { kind: "none" } } }, "2");
    expect(r).toEqual({ ok: true, byHand: ["1"], runs: [] });
  });

  it("story1 AC-21: a task whose run is done stays done, before and after n", () => {
    const views = { "r-20261217-100001": done, "r-20261217-100002": done, "r-20261217-100003": { kind: "open" } } as Record<string, RunView>;
    const r = applyFrom({ ...three, byHand: [], runs: [t("1"), t("2"), t("3")], views }, "2");
    expect(r).toEqual({ ok: true, byHand: [], runs: [t("1"), t("2")] });
  });

  it("story1 AC-21: --from end counts each task that is not done as done by hand; a fix run and an end run that are not done are forgotten", () => {
    const views = { "r-20261217-100001": done, "r-20261217-100002": { kind: "open" }, [E1]: { kind: "open" }, [F1]: done } as Record<string, RunView>;
    const r = applyFrom({ tasks: ["1", "2"], byHand: [], runs: [t("1"), t("2"), end(E1), fix(F1)], views }, "end");
    expect(r).toEqual({ ok: true, byHand: ["2"], runs: [t("1"), fix(F1)] });
  });

  it("story1 AC-21: the tasks that a human did by hand stay by hand in a later call; --from a smaller number gives back the later ones", () => {
    const r = applyFrom({ ...three, byHand: ["1", "2"], runs: [], views: {} }, "2");
    expect(r).toEqual({ ok: true, byHand: ["1"], runs: [] });
  });

  it("story1 AC-21: --from is refused while a run of the story is at work in another process, and names the pid", () => {
    const views = { "r-20261217-100002": { kind: "alive", pid: 4242 } } as Record<string, RunView>;
    const r = applyFrom({ ...three, byHand: [], runs: [t("2")], views }, "3");
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain("4242");
  });

  it("story1 AC-21: a number that is not a task of the plan is refused, and the words say which tasks there are", () => {
    const r = applyFrom({ ...three, byHand: [], runs: [], views: {} }, "9");
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain("1, 2, 3");
  });

  it("story1 AC-21: Task 02 and 2 are one number", () => {
    const r = applyFrom({ ...three, byHand: [], runs: [], views: {} }, "02");
    expect(r).toMatchObject({ ok: true, byHand: ["1"] });
  });
});

describe("story1 AC-24: the verify of a fix run", () => {
  const commands = new Map([["test", ["pnpm test"]], ["related", ["pnpm exec vitest run {files}"]], ["each", ["lint {file}"]]]);
  const red = (name: string, cmd: string, exit: number | null = 1): Pick<StepRecord, "outcome" | "commands"> => ({ outcome: "red", commands: [{ name, cmd, exit }] });

  it("story1 AC-24: a command of gates.json that was red is the verify", () => {
    expect(fixVerify([{ outcome: "ok" }, red("test", "pnpm test")], commands)).toBe("pnpm test");
  });

  it("story1 AC-24: the command that failed is the verify, not one that ran green before it in the same step", () => {
    const step: Pick<StepRecord, "outcome" | "commands"> = { outcome: "red", commands: [{ name: "test", cmd: "pnpm test", exit: 0 }, { name: "test", cmd: "pnpm test b", exit: 2 }] };
    expect(fixVerify([step], new Map([["test", ["pnpm test", "pnpm test b"]]]))).toBe("pnpm test b");
  });

  it("story1 AC-24: a review (no command), a built-in check and a command that has {files} or {file} give no verify", () => {
    expect(fixVerify([{ outcome: "red" }], commands)).toBe("");
    expect(fixVerify([red("plan-check", "plan-check")], commands)).toBe("");
    expect(fixVerify([red("related", "pnpm exec vitest run a.ts")], commands)).toBe("");
    expect(fixVerify([red("each", "lint a.ts")], commands)).toBe("");
  });

  it("story1 AC-24: a last step that was not red, or a command that did not run, gives no verify", () => {
    expect(fixVerify([red("test", "pnpm test"), { outcome: "blocked" }], commands)).toBe("");
    expect(fixVerify([red("test", "pnpm test", null)], commands)).toBe("");
    expect(fixVerify([], commands)).toBe("");
  });
});

describe("story1 AC-19: a state that cannot be used, and a run that ended done with no saved state", () => {
  it("story1 AC-19: a task run whose state cannot be read is not started again: stop, exit 1, the reason", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": { kind: "broken", why: "state.json is not JSON" } } });
    expect(next(f)).toMatchObject({ kind: "stop", code: 1, why: "broken", detail: "state.json is not JSON" });
  });

  it("story1 AC-19: an end run whose state cannot be read is not started again", () => {
    const f = facts({ ...BOTH, runs: [...BOTH.runs, end(E1)], views: { ...BOTH.views, [E1]: { kind: "broken", why: "x" } } });
    expect(next(f)).toMatchObject({ kind: "stop", code: 1, why: "broken" });
  });

  it("story1 AC-16: a run that ended done in this call, and whose state has no done, stops the call and starts nothing", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": { kind: "none" } }, just: { kind: "task", result: "done" } });
    expect(next(f)).toMatchObject({ kind: "stop", code: 1, why: "unsaved" });
  });

  it("story1 AC-16: an end run that ended done in this call and has no saved state stops the call; it is not started again", () => {
    const f = facts({ ...BOTH, runs: [...BOTH.runs, end(E1)], views: { ...BOTH.views, [E1]: { kind: "none" } }, just: { kind: "end", result: "done" } });
    expect(next(f)).toMatchObject({ kind: "stop", code: 1, why: "unsaved" });
  });
});

describe("story1 AC-18: HEAD moved while an end run of this call was at work", () => {
  const moved: RunView = { kind: "done", commits: [], moved: true };
  const base = { ...BOTH, runs: [...BOTH.runs, end(E1)], views: { ...BOTH.views, [E1]: moved } };

  it("story1 AC-18: the call stops with exit 3 and starts no second end run", () => {
    expect(next(facts({ ...base, just: { kind: "end", result: "done" } }))).toMatchObject({ kind: "stop", code: 3, why: "moved" });
  });

  it("story1 AC-30: a later call, with the end run of an earlier call, starts a new end run", () => {
    expect(next(facts(base))).toEqual({ kind: "end" });
  });
});

describe("story1 AC-16: a done run of this call whose state is still open stops the call", () => {
  it("story1 AC-16: a task that ended done and has an open state is an unsaved run, not a stop of a human", () => {
    const f = facts({ runs: [task("1")], views: { "r-20261217-100001": { kind: "open" } }, just: { kind: "task", result: "done" } });
    expect(next(f)).toMatchObject({ kind: "stop", code: 1, why: "unsaved" });
  });
});

describe("story1 AC-18: the lines of an unsaved task run", () => {
  const stop = { kind: "stop", code: 1, why: "unsaved", run: task("1"), detail: "no state of the run" } as const;
  const say = { plan: "r-20261217-090000", tasks: ["1", "2"], unsavedCommit: "abcdef0123456789" };

  it("story1 AC-18: the line for the next task comes first, because the run ended done and probably made its commit, and the commit is named", () => {
    const lines = stopLines(stop, say);
    expect(lines[1]).toContain("--from 2");
    expect(lines.join("\n")).toContain("made the commit abcdef0");
  });

  it("story1 AC-18: with no known commit nothing is named", () => {
    expect(stopLines(stop, { ...say, unsavedCommit: undefined }).join("\n")).not.toContain("made the commit");
  });
});
