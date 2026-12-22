import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runEval, type EvalOptions } from "./helpers.js";
import { doneJournal, runnerTasks, stubEnv, stubRoot } from "./runner-helpers.js";

/** A tasks dir with `count` valid tasks. */
function tasksDir(count: number): string {
  return runnerTasks(Array.from({ length: count }, (_, i) => `ok-${i + 1}`));
}

/** A run of the eval script whose program is the stub: every try is done. */
function runStart(args: string[], opts: EvalOptions = {}) {
  const env = stubEnv([{ id: "r-20260101-000000", journal: doneJournal() }], 0);
  return runEval(args, { ...opts, script: stubRoot(), env: { ...env, ...opts.env } });
}

const TTY = { AGENT_STACK_EVAL_TTY: "1" };

describe("eval runner estimate and start question", () => {
  it("evals1 AC-2: prints the singular estimate and starts with --yes without asking", () => {
    const r = runStart(["--runner", "--tasks-dir", tasksDir(1), "--k", "1", "--yes"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("1 task × 1 try = 1 try, about $0.25 with the real claude, through the runner.");
    expect(r.stdout).not.toContain("Start?");
    expect(r.stdout).not.toContain("not started");
  });

  it("evals1 AC-2: prints the plural estimate with the cost of n·k tries", () => {
    const r = runStart(["--runner", "--tasks-dir", tasksDir(2), "--k", "3", "--yes"]);
    expect(r.stdout).toContain("2 tasks × 3 tries = 6 tries, about $1.50 with the real claude, through the runner.");
  });

  it("evals1 AC-2: asks Start? [y/N] and starts on the answer Y through the terminal seam", () => {
    const r = runStart(["--runner", "--tasks-dir", tasksDir(1), "--k", "1"], { env: TTY, input: "Y\n" });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("1 task × 1 try = 1 try, about $0.25 with the real claude, through the runner. Start? [y/N]");
    expect(r.stdout).not.toContain("not started");
  });

  it("evals1 AC-2: starts on the answer yes in any case", () => {
    const r = runStart(["--runner", "--tasks-dir", tasksDir(1), "--k", "1"], { env: TTY, input: "YeS\n" });
    expect(r.code).toBe(0);
  });

  it("evals1 AC-11: the answer n prints not started, exits 1 and writes no results file", () => {
    const r = runStart(["--runner", "--tasks-dir", tasksDir(1), "--k", "1"], { env: TTY, input: "n\n" });
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toContain("not started");
    expect(readdirSync(r.outDir)).toEqual([]);
  });

  it("evals1 AC-11: an empty answer does not start", () => {
    const r = runStart(["--runner", "--tasks-dir", tasksDir(1), "--k", "1"], { env: TTY, input: "\n" });
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toContain("not started");
  });

  it("evals1 AC-11: without a terminal and without --yes it prints not started and exits 1", () => {
    const r = runStart(["--runner", "--tasks-dir", tasksDir(1), "--k", "1"], { env: { AGENT_STACK_EVAL_TTY: "" }, input: "y\n" });
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toContain("not started");
    expect(readdirSync(r.outDir)).toEqual([]);
  });
});
