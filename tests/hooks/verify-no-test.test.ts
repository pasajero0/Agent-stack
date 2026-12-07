// Q1 (defect 92): a verify that exits 0 but whose runner summary reports no passed test is red.
import { afterAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { cleanupProjects, deployHarness, git, patchGates, write } from "./fixture.js";

afterAll(cleanupProjects);

interface Task {
  id: string;
  verify: string;
  passes: boolean;
  fails?: number;
}

function stage(tasks: Task[]): string {
  const dir = deployHarness();
  patchGates(dir, { codeBy: "anyone" });
  const gates = JSON.parse(readFileSync(join(dir, ".claude/gates.json"), "utf-8")) as { run?: Record<string, unknown> };
  patchGates(dir, { run: { ...(gates.run ?? {}), allowedCommands: ["printf", "true"] } });
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", "A0-work");
  write(dir, ".claude/tmp/A0/subtasks.json", JSON.stringify({ stage: "A0", tasks }, null, 2));
  return dir;
}

function verify(dir: string, ...args: string[]) {
  const r = spawnSync("/bin/bash", [join(dir, ".claude/bin/verify"), ...args], { cwd: dir, encoding: "utf-8" });
  return { code: r.status, out: r.stdout + r.stderr };
}

const say = (line: string): string => `printf '%s\\n' '${line}'`;
const readTasks = (dir: string): Task[] =>
  (JSON.parse(readFileSync(join(dir, ".claude/tmp/A0/subtasks.json"), "utf-8")) as { tasks: Task[] }).tasks;

describe("verify: no test ran", () => {
  it("Q1 defect 92: a vitest summary with no passed test fails with exit 1 and the FAIL line", () => {
    const line = "      Tests  13 skipped (13)";
    const dir = stage([{ id: "T1", verify: say(line), passes: false }]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("FAIL T1 — no test ran: the test filter matched no test\n" + line + "\n");
    expect(readTasks(dir)[0]).toMatchObject({ passes: false, fails: 1 });
    expect(readFileSync(join(dir, ".claude/tmp/A0/verify.log"), "utf-8")).toContain("--- T1 (exit 1)");
  });

  it("Q1 defect 92: a jest summary with no passed test fails", () => {
    const dir = stage([{ id: "T1", verify: say("Tests:       5 skipped, 5 total"), passes: false }]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("FAIL T1 — no test ran: the test filter matched no test");
  });

  it("Q1 defect 92: summaries with passed tests pass", () => {
    const dir = stage([
      { id: "T1", verify: say("      Tests  4 passed | 20 skipped (24)"), passes: false },
      { id: "T2", verify: say("Tests:       2 passed, 2 total"), passes: false },
    ]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("PASS T1");
    expect(r.out).toContain("PASS T2");
  });

  it("Q1 defect 92: output with no summary line is unchanged", () => {
    const dir = stage([
      { id: "T1", verify: "true", passes: false },
      { id: "T2", verify: say("Test Files  1 skipped (1)"), passes: false },
    ]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(0);
  });

  it("Q1 defect 92: with several summary lines, any one with no passed test fails", () => {
    const dir = stage([
      {
        id: "T1",
        verify: `${say("      Tests  2 passed (2)")} && ${say("      Tests  3 skipped (3)")}`,
        passes: false,
      },
    ]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("FAIL T1 — no test ran: the test filter matched no test\n      Tests  3 skipped (3)\n");
  });

  it("Q1 defect 92: --dry fails the same way and records nothing", () => {
    const dir = stage([{ id: "T1", verify: say("      Tests  13 skipped (13)"), passes: false }]);
    const r = verify(dir, "--dry");
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("FAIL T1 — no test ran: the test filter matched no test");
    expect(r.out).toContain("dry run: nothing recorded");
    expect(readTasks(dir)[0]).toMatchObject({ passes: false });
    expect(readTasks(dir)[0].fails).toBeUndefined();
    expect(existsSync(join(dir, ".claude/tmp/A0/verify.log"))).toBe(false);
  });
});
