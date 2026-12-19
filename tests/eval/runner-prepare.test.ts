/** Item 5 of brief 22: the temp copy of a runner try holds the switchboard in `main` and the task runs on `work`. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runEval, tempDir } from "./helpers.js";
import { doneJournal, runnerTasks, stubEnv, stubRoot } from "./runner-helpers.js";

/** What the check of one try saw in its temp copy. */
function seen(files: Record<string, string>): { branch: string; tracked: string[]; ahead: string; count: string; ignored: string } {
  const probe = tempDir();
  const check = [
    `git branch --show-current > ${probe}/branch`,
    `git ls-tree -r --name-only main > ${probe}/tracked`,
    `git rev-list --count main..work > ${probe}/ahead`,
    `git rev-list --count main > ${probe}/count`,
    `git check-ignore --no-index .agents/switchboard/switchboard.json > ${probe}/ignored; true`,
  ].join("; ");
  const dir = runnerTasks(["t1"], { files, task: { check } });
  const env = stubEnv([{ id: "r-20260101-000000", journal: doneJournal() }], 0);
  const r = runEval(["--runner", "--tasks-dir", dir, "--k", "1", "--yes"], { script: stubRoot(), env });
  expect(r.code, r.stdout + r.stderr).toBe(0);
  const text = (name: string): string => readFileSync(join(probe, name), "utf8").trim();
  return { branch: text("branch"), tracked: text("tracked").split("\n"), ahead: text("ahead"), count: text("count"), ignored: text("ignored") };
}

describe("eval runner prepare", () => {
  it("22.5: the task runs on the branch work, and main stays the one fixture commit", () => {
    const s = seen({ "a.txt": "a\n" });
    expect(s.branch).toBe("work");
    expect(s.count).toBe("1");
    expect(s.ahead).toBe("0");
  });

  it("22.5: the switchboard is committed in main", () => {
    expect(seen({ "a.txt": "a\n" }).tracked).toContain(".agents/switchboard/switchboard.json");
  });

  it("22.5: a project that ignores .agents has the switchboard committed all the same", () => {
    const s = seen({ "a.txt": "a\n", ".gitignore": ".agents/\n" });
    expect(s.ignored).toBe(".agents/switchboard/switchboard.json");
    expect(s.tracked).toContain(".agents/switchboard/switchboard.json");
  });
});
