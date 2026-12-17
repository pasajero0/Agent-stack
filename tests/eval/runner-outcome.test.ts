/**
 * Items 3 and 4 of brief 22: the outcome of a try of the runner is read from the journal of the one run folder.
 * A pass, an expected stop and an error are three different things; an error is never a pass.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NOT_COMMITTED } from "../../scripts/eval/runner.mjs";
import { REPO_ROOT, runEval } from "./helpers.js";
import { answerLine, doneJournal, journalOf, runnerTasks, stepLine, stopJournal, stubEnv, stubRoot, type Json } from "./runner-helpers.js";

interface Try {
  outcome: string;
  check: number | null;
  pass: boolean;
  runId: string | null;
  costUsd: number;
  costUnknownCalls: number;
  unusedAnswers: number;
  error: string | null;
}

const ID = "r-20260101-000000";
const folder = (journal: string | null, id = ID) => ({ id, journal });

/** One try of the stub; `expect` is the `runner.expect`, `task` more keys of task.json. */
function tryOf(folders: { id: string; journal: string | null }[], exit: number, over: { stdout?: string; expect?: string; task?: Json } = {}): Try {
  const dir = runnerTasks(["t1"], { runner: { expect: over.expect ?? "done" }, ...(over.task ? { task: over.task } : {}) });
  const r = runEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes"], { script: stubRoot(), env: stubEnv(folders, exit, over.stdout) });
  expect(r.code, r.stdout + r.stderr).toBe(0);
  const file = readdirSync(r.outDir).find((f) => f.endsWith(".json")) ?? "";
  const res = JSON.parse(readFileSync(join(r.outDir, file), "utf8")) as { tasks: { tries: Try[] }[] };
  return res.tasks[0]?.tries[0] as Try;
}

describe("eval runner outcome from the journal", () => {
  it("22.3: an answer done with exit 0 is the outcome done, and the cost is the sum of the role steps", () => {
    const t = tryOf([folder(doneJournal())], 0);
    expect(t).toMatchObject({ outcome: "done", check: 0, pass: true, runId: ID, costUsd: 0.2, costUnknownCalls: 0, error: null });
  });

  it("22.3: the last answer line counts, not the first", () => {
    const j = journalOf(stepLine("implementer"), answerLine("stop", { name: "blocked" }), stepLine("implementer"), answerLine("done"));
    expect(tryOf([folder(j)], 0)).toMatchObject({ outcome: "done", pass: true });
  });

  it("22.3: an answer stop with exit 3 is the outcome `stop <name>`, and a pass when that was expected", () => {
    expect(tryOf([folder(stopJournal("old-test"))], 3, { expect: "stop old-test" })).toMatchObject({
      outcome: "stop old-test",
      pass: true,
      error: null,
    });
  });

  it("22.3: a stop that was not expected, or another stop, is a fail and not an error", () => {
    expect(tryOf([folder(stopJournal("old-test"))], 3)).toMatchObject({ outcome: "stop old-test", pass: false, error: null });
    expect(tryOf([folder(stopJournal("blocked"))], 3, { expect: "stop old-test" })).toMatchObject({ outcome: "stop blocked", pass: false, error: null });
  });

  it("22.3: a done run when a stop was expected is a fail, and the check does not save it", () => {
    expect(tryOf([folder(doneJournal())], 0, { expect: "stop old-test" })).toMatchObject({ outcome: "done", check: 0, pass: false, error: null });
  });

  it("22.3: a red check is a fail even when the outcome is the expected one", () => {
    expect(tryOf([folder(doneJournal())], 0, { task: { check: "exit 4" } })).toMatchObject({ outcome: "done", check: 4, pass: false, error: null });
  });

  it("22.3: the runner check is the one of the runner object, and the task's check is its default", () => {
    const own = runnerTasks(["t1"], { runner: { expect: "done", check: "exit 5" } });
    const r = runEval(["--runner", "--tasks-dir", own, "--k", "1", "--yes"], { script: stubRoot(), env: stubEnv([folder(doneJournal())], 0) });
    expect(r.stdout).toContain("t1 1/1: done · check 5 · fail");
    expect(tryOf([folder(doneJournal())], 0, { task: { check: "exit 6" } }).check).toBe(6);
  });

  it("22.3: a role step with an unknown cost counts in costUnknownCalls, the others in the cost", () => {
    const j = journalOf(stepLine("implementer", { cost: null }), stepLine("code-reviewer"), answerLine("done"));
    expect(tryOf([folder(j)], 0)).toMatchObject({ outcome: "done", costUsd: 0.1, costUnknownCalls: 1, pass: true });
  });

  it("22.3: a refusal (exit 1, no folder) is an error with the refusal line", () => {
    const stdout = "refused: the task did not start, and nothing is changed\n- the working tree is not clean\n- HEAD is detached\n";
    const t = tryOf([], 1, { stdout });
    expect(t).toMatchObject({ outcome: "error", pass: false, runId: null });
    expect(t.error).toBe("refused: the task did not start, and nothing is changed: the working tree is not clean; HEAD is detached");
  });

  it("22.3: an aborted run is an error", () => {
    const t = tryOf([folder(journalOf(stepLine("implementer"), answerLine("aborted")))], 1, { stdout: "aborted\n" });
    expect(t).toMatchObject({ outcome: "error", pass: false, runId: ID, error: "aborted" });
  });

  it("22.3: an error line of the program is the text of the error", () => {
    expect(tryOf([], 1, { stdout: "error: boom\n" }).error).toBe("error: boom");
  });

  it("22.3: no run folder is an error", () => {
    expect(tryOf([], 0)).toMatchObject({ outcome: "error", pass: false, error: "no run folder" });
  });

  it("22.3: no journal in the folder is an error", () => {
    expect(tryOf([folder(null)], 0)).toMatchObject({ outcome: "error", pass: false, error: "no journal" });
  });

  it("22.3: two run folders are an error", () => {
    const t = tryOf([folder(doneJournal()), folder(doneJournal(), "r-20260101-000001")], 0);
    expect(t).toMatchObject({ outcome: "error", pass: false, error: "more than one run folder" });
  });

  it("22.3: a broken line of the journal is an error that names its number", () => {
    const j = journalOf(stepLine("implementer"), "{not json", answerLine("done"));
    expect(tryOf([folder(j)], 0)).toMatchObject({ outcome: "error", pass: false, error: "broken line 2 in the journal" });
  });

  it("22.3: a journal with no answer line is an error", () => {
    expect(tryOf([folder(journalOf(stepLine("implementer")))], 3)).toMatchObject({ outcome: "error", pass: false, error: "no answer line in the journal" });
  });

  it("22.3: an exit code that does not fit the answer is an error", () => {
    expect(tryOf([folder(doneJournal())], 3)).toMatchObject({ outcome: "error", pass: false, error: "exit 3 does not fit the answer done" });
    expect(tryOf([folder(stopJournal("old-test"))], 0, { expect: "stop old-test" })).toMatchObject({
      outcome: "error",
      pass: false,
      error: "exit 0 does not fit the answer stop",
    });
  });

  it("22.3: every other exit code is an error with the last line of the output", () => {
    expect(tryOf([folder(doneJournal())], 2, { stdout: "boom\n" })).toMatchObject({ outcome: "error", pass: false, error: "boom" });
  });

  it("22.3: a try with no role call is an error, never a pass", () => {
    const j = journalOf(stepLine(null), answerLine("done"));
    expect(tryOf([folder(j)], 0)).toMatchObject({ outcome: "error", pass: false, error: "no role call was made" });
  });

  it("22.3: a role step with no number of calls is no call that was seen, but its cost is unknown", () => {
    const j = journalOf(stepLine("implementer", { calls: null, cost: null }), answerLine("stop", { name: "blocked" }));
    expect(tryOf([folder(j)], 3, { expect: "stop blocked" })).toMatchObject({ outcome: "error", pass: false, error: "no role call was made", costUnknownCalls: 1 });
  });

  it("22.3: a done run with no guarantees is an error with the first warning as its text", () => {
    const j = journalOf(stepLine("implementer"), answerLine("done", { guaranteed: false, warnings: ["the guard of the switchboard is off", "another"] }));
    expect(tryOf([folder(j)], 0)).toMatchObject({ outcome: "error", pass: false, error: "the guard of the switchboard is off" });
  });

  it("22.3: a done run with no guarantees and no warning is an error that says so", () => {
    const j = journalOf(stepLine("implementer"), answerLine("done", { guaranteed: false, warnings: [] }));
    expect(tryOf([folder(j)], 0)).toMatchObject({ outcome: "error", pass: false, error: "the run has no guarantees" });
  });

  it("22.3: a done run that left changed files not committed is an error", () => {
    const warning = `${NOT_COMMITTED}: src/a.js`;
    const j = journalOf(stepLine("implementer"), answerLine("done", { guaranteed: true, warnings: ["a note", warning] }));
    expect(tryOf([folder(j)], 0)).toMatchObject({ outcome: "error", pass: false, error: warning });
  });

  it("22.3: a done run with other warnings and guarantees stays a pass", () => {
    const j = journalOf(stepLine("implementer"), answerLine("done", { guaranteed: true, warnings: ["review suggestion: x"] }));
    expect(tryOf([folder(j)], 0)).toMatchObject({ outcome: "done", pass: true, error: null });
  });

  it("22.3: the not-committed warning of the script is the one the runner writes", () => {
    expect(readFileSync(join(REPO_ROOT, "src", "runner", "cycle.ts"), "utf8")).toContain(`\`${NOT_COMMITTED}: \${`);
  });
});

describe("eval runner and the answers of task.json", () => {
  it("22.4: answers are not used: the runner starts once, never resumes, and a stop stays a stop", () => {
    const env = stubEnv([folder(stopJournal("old-test"))], 3);
    const dir = runnerTasks(["t1"], { runner: { expect: "stop old-test" }, task: { answers: ["a", "b"] } });
    const r = runEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes"], { script: stubRoot(), env });
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const calls = readFileSync(env.STUB_LOG ?? "", "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    expect(calls.map((c) => c[0])).toEqual(["generate", "start"]);
    expect(r.stdout).toContain("t1 1/1: stop old-test · check 0 · pass · ");
    expect(r.stdout).not.toContain("not used");
  });
});
