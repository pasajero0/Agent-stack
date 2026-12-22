/** driverout1 Task 12: the eval runner has one path, `agent-stack start`; the driver is gone. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, runEval } from "./helpers.js";
import { doneJournal, runnerTasks, stubEnv, stubRoot } from "./runner-helpers.js";

/** The calls of the stub in one eval of one task with one try; `flags` come before the other arguments. */
function calls(flags: string[]): string[][] {
  const env = stubEnv([{ id: "r-20260101-000000", journal: doneJournal() }], 0);
  const r = runEval([...flags, "--tasks-dir", runnerTasks(), "--k", "1", "--yes"], { script: stubRoot(), env });
  expect(r.code, r.stdout + r.stderr).toBe(0);
  return readFileSync(env.STUB_LOG ?? "", "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
}

describe("driverout1 Task 12", () => {
  it("driverout1 AC-13: an eval with and without --runner calls agent-stack start with the same arguments", () => {
    const plain = calls([]);
    expect(plain).toEqual(calls(["--runner"]));
    expect(plain).toEqual([["generate"], ["start", "task", "Change the a file"]]);
  });

  it("driverout1 AC-13: an eval without --runner names a task with no runner object and starts nothing", () => {
    const env = stubEnv([], 0);
    const r = runEval(["--tasks-dir", runnerTasks(["t1"], { runner: null }), "--k", "1", "--yes"], { script: stubRoot(), env });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("t1/task.json: runner: missing");
    expect(() => readFileSync(env.STUB_LOG ?? "", "utf8")).toThrow();
  });

  it("driverout1 AC-13: no file of scripts/eval starts agent-stack run", () => {
    const dir = join(REPO_ROOT, "scripts", "eval");
    const files = [join(REPO_ROOT, "scripts", "eval.mjs"), ...readdirSync(dir).map((name) => join(dir, name))];
    expect(files.filter((f) => /["']run["']/.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});
