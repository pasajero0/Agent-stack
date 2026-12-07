// allow1 AC-6: `.claude/bin/verify` asks `.claude/bin/allowed` about each task's verify before guard-bash.
import { afterAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync, rmSync } from "node:fs";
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

/** A repo on a stage branch with the given plan; `list` (when given) becomes `run.allowedCommands`. */
function stage(tasks: Task[], list?: unknown): string {
  const dir = deployHarness();
  patchGates(dir, { codeBy: "anyone" });
  if (list !== undefined) {
    const gates = JSON.parse(readFileSync(join(dir, ".claude/gates.json"), "utf-8")) as { run?: Record<string, unknown> };
    patchGates(dir, { run: { ...(gates.run ?? {}), allowedCommands: list } });
  }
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

const plan = (dir: string): string => readFileSync(join(dir, ".claude/tmp/A0/subtasks.json"), "utf-8");
const readTasks = (dir: string): Task[] => (JSON.parse(plan(dir)) as { tasks: Task[] }).tasks;
const logOf = (dir: string): string => readFileSync(join(dir, ".claude/tmp/A0/verify.log"), "utf-8");

describe("verify and the allow list", () => {
  it("allow1 AC-6: a refused verify is not run; FAIL line, log line, passes false, fails unchanged, exit 3", () => {
    const dir = stage([
      { id: "T1", verify: "touch ran.txt", passes: true, fails: 1 },
      { id: "T2", verify: "true", passes: false },
    ]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(3);
    expect(existsSync(join(dir, "ran.txt"))).toBe(false);
    expect(r.out).toContain(
      "FAIL T1 — verify command refused by the allow list (not on the list: touch ran.txt): touch ran.txt"
    );
    expect(r.out).not.toContain("refused by guard-bash");
    expect(r.out).toContain("PASS T2");
    expect(logOf(dir)).toContain("--- T1 (refused): touch ran.txt");
    expect(readTasks(dir).map((t) => [t.id, t.passes, t.fails ?? 0])).toEqual([
      ["T1", false, 1],
      ["T2", true, 0],
    ]);
  });

  it("allow1 AC-6: exit 3 for a refusal wins over exit 1 for a red check", () => {
    const dir = stage([
      { id: "T1", verify: "test -f missing.txt", passes: false },
      { id: "T2", verify: "grep -q x missing.txt", passes: false },
      { id: "T3", verify: "echo hi", passes: false },
    ]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(3);
    expect(r.out).toContain("FAIL T1 (exit 1");
    expect(r.out).toContain("FAIL T3 — verify command refused by the allow list (not on the list: echo hi): echo hi");
    expect(readTasks(dir).map((t) => t.fails ?? 0)).toEqual([1, 1, 0]);
  });

  it("allow1 AC-6: the allow list is asked before guard-bash, so a command both refuse gets the allow-list line", () => {
    const dir = stage([{ id: "T1", verify: "pnpm add left-pad", passes: false }]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(3);
    expect(r.out).toContain(
      "FAIL T1 — verify command refused by the allow list (not on the list: pnpm add left-pad): pnpm add left-pad"
    );
  });

  it("allow1 AC-6: a fixed refusal names its reason and text", () => {
    const dir = stage([{ id: "T1", verify: "test -f a && bash -c 'touch ran.txt'", passes: false }]);
    const r = verify(dir, "T1");
    expect(r.code, r.out).toBe(3);
    expect(existsSync(join(dir, "ran.txt"))).toBe(false);
    expect(r.out).toContain(
      "FAIL T1 — verify command refused by the allow list (a refused command (bash -c): bash -c 'touch ran.txt'): test -f a && bash -c 'touch ran.txt'"
    );
  });

  it("allow1 AC-6: --dry refuses the same way, exits 3 and writes nothing", () => {
    const dir = stage([
      { id: "T1", verify: "touch ran.txt", passes: true, fails: 1 },
      { id: "T2", verify: "true", passes: false },
    ]);
    const before = plan(dir);
    const r = verify(dir, "--dry");
    expect(r.code, r.out).toBe(3);
    expect(existsSync(join(dir, "ran.txt"))).toBe(false);
    expect(r.out).toContain(
      "FAIL T1 — verify command refused by the allow list (not on the list: touch ran.txt): touch ran.txt"
    );
    expect(r.out).toContain("PASS T2");
    expect(r.out).toContain("dry run: nothing recorded");
    expect(plan(dir)).toBe(before);
    expect(existsSync(join(dir, ".claude/tmp/A0/verify.log"))).toBe(false);
  });

  it("allow1 AC-6: only the requested tasks count; an allowed one still exits 0", () => {
    const dir = stage([
      { id: "T1", verify: "touch ran.txt", passes: false },
      { id: "T2", verify: "true", passes: false },
    ]);
    const r = verify(dir, "T2");
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("PASS T2");
  });

  for (const dry of [false, true]) {
    it(`allow1 AC-6: a bad list exits 2 and runs no task${dry ? " (--dry)" : ""}`, () => {
      const dir = stage(
        [
          { id: "T1", verify: "true", passes: false },
          { id: "T2", verify: "touch ran.txt", passes: false },
        ],
        ["true", "eval", "touch"]
      );
      const before = plan(dir);
      const r = verify(dir, ...(dry ? ["--dry"] : []));
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain(
        "verify: the allow list cannot be read: allowed: run.allowedCommands entry 2 is bad: eval"
      );
      expect(r.out).not.toContain("PASS");
      expect(r.out).not.toContain("FAIL");
      expect(existsSync(join(dir, "ran.txt"))).toBe(false);
      expect(plan(dir)).toBe(before);
      expect(existsSync(join(dir, ".claude/tmp/A0/verify.log"))).toBe(false);
      expect(existsSync(join(dir, ".claude/tmp/A0/.verify.lock"))).toBe(false);
    });
  }

  it("allow1 AC-6: a missing .claude/bin/allowed exits 2 and runs no task", () => {
    const dir = stage([{ id: "T1", verify: "true", passes: false }]);
    rmSync(join(dir, ".claude/bin/allowed"));
    const before = plan(dir);
    const r = verify(dir);
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain("verify: the allow list cannot be read: ");
    expect(r.out).not.toContain("PASS");
    expect(plan(dir)).toBe(before);
  });

  it("allow1 AC-6: git push on the list is still refused by guard-bash", () => {
    const dir = stage(
      [
        { id: "T1", verify: "git push", passes: false },
        { id: "T2", verify: "true && git push origin main", passes: false },
      ],
      ["git push", "true"]
    );
    const r = verify(dir);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("FAIL T1 — verify command refused by guard-bash: git push");
    expect(r.out).toContain("FAIL T2 — verify command refused by guard-bash: true && git push origin main");
    expect(r.out).not.toContain("refused by the allow list");
    expect(readTasks(dir).every((t) => !t.passes)).toBe(true);
  });

  it("Q1: verify refuses the release branch push too: no permission rule would ask there", () => {
    const cmd = "git push --dry-run origin release/1.0";
    const dir = stage([{ id: "T1", verify: cmd, passes: false }], ["git push"]);
    const r = verify(dir);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(`FAIL T1 — verify command refused by guard-bash: ${cmd}`);
  });
});
