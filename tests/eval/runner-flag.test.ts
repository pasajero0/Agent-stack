/** Item 1 of brief 22: `--runner` runs `agent-stack start <workflow> "<description>"` in place of the driver. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runEval } from "./helpers.js";
import { doneJournal, runnerTasks, stubEnv, stubRoot } from "./runner-helpers.js";

const FOLDER = { id: "r-20260101-000000" };

describe("eval runner flag --runner", () => {
  it("22.1: runs start <workflow> <description> and not run task", () => {
    const env = stubEnv([{ ...FOLDER, journal: doneJournal() }], 0);
    const r = runEval(["--runner", "--tasks-dir", runnerTasks(), "--k", "1", "--yes"], { script: stubRoot(), env });
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const calls = readFileSync(env.STUB_LOG ?? "", "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    expect(calls.map((c) => c[0])).toEqual(["generate", "start"]);
    expect(calls[1]).toEqual(["start", "task", "Change the a file"]);
  });

  it("22.1: the workflow of the runner object is the one that starts", () => {
    const env = stubEnv([{ ...FOLDER, journal: doneJournal() }], 0);
    const dir = runnerTasks(["t1"], { runner: { workflow: "spec", expect: "done" } });
    runEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes"], { script: stubRoot(), env });
    const calls = readFileSync(env.STUB_LOG ?? "", "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    expect(calls[1]).toEqual(["start", "spec", "Change the a file"]);
  });

  it("22.1: the question before the start and the table say that the runner runs", () => {
    const env = stubEnv([{ ...FOLDER, journal: doneJournal() }], 0);
    const r = runEval(["--runner", "--tasks-dir", runnerTasks(), "--k", "1", "--yes"], { script: stubRoot(), env });
    expect(r.stdout).toContain("1 task × 1 try = 1 try, about $0.25 with the real claude, through the runner.");
    expect(r.stdout.split("\n")).toContain("program: runner");
  });

  it("22.1: with no flag the estimate and the program are the old ones", () => {
    const dir = runnerTasks();
    const r = runEval(["--tasks-dir", dir, "--k", "1", "--yes"], { script: stubRoot(), env: stubEnv([], 0) });
    expect(r.stdout).toContain("1 task × 1 try = 1 try, about $0.10 with the real claude.\n");
    expect(r.stdout).not.toContain("program:");
  });

  it("22.1: the process list is not probed for the runner, which only warns about leftovers", () => {
    const env = { ...stubEnv([{ ...FOLDER, journal: doneJournal() }], 0), AGENT_STACK_EVAL_PROCESS_PROBE: "1", AGENT_STACK_EVAL_PS: "/usr/bin/false" };
    const runner = runEval(["--runner", "--tasks-dir", runnerTasks(), "--k", "1", "--yes"], { script: stubRoot(), env });
    expect(runner.code, runner.stdout + runner.stderr).toBe(0);
    const driver = runEval(["--tasks-dir", runnerTasks(), "--k", "1", "--yes"], { script: stubRoot(), env });
    expect(driver.stderr).toContain("The process list cannot be read");
  });
});
