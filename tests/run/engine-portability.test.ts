/**
 * checks1 AC-7: the driver checks the portability skill at the start, before the run folder and the lock, and
 * again when implement and review build their prompts (a resumed run). Spec: docs/specs/checks1/SPEC.md, Decisions.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { listRuns, readLock } from "../../src/run/core/run-file/store.js";
import { DESC, impl, makeFakeExecutable, repo, sh, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const SKILL = ".claude/skills/portability/SKILL.md";
const LOCK = ".claude/tmp/runs/lock";

const startTask = (r: Repo, gate?: string[]) => startRun({ ...r.opts(gate ? { gate } : {}), mode: "task", description: DESC });

/** Nothing of a run exists: no run folder, no lock, no Claude call, still on main. */
function noRun(r: Repo): void {
  expect(listRuns(r.dir)).toEqual([]);
  expect(existsSync(join(r.dir, ".claude/tmp/runs"))).toBe(false);
  expect(readLock(r.dir)).toBeNull();
  expect(r.logged()).toEqual([]);
  expect(sh(r.dir, "branch", "--show-current")).toBe("main");
}

/** Removes the deployed skill and commits, so the tree stays clean. */
function removeSkill(r: Repo): void {
  rmSync(join(r.dir, SKILL));
  git(r.dir, "commit", "-q", "-am", "chore: no portability skill");
}

/** Replaces the deployed skill with a copy without the Known differences heading, and commits. */
function oldSkill(r: Repo): void {
  const file = join(r.dir, SKILL);
  const text = readFileSync(file, "utf8");
  const old = text.replace(/^## Known differences[ \t]*$/m, "## Differences");
  expect(old).not.toBe(text);
  writeFileSync(file, old);
  git(r.dir, "commit", "-q", "-am", "chore: old portability skill");
}

describe("checks1: the portability skill at the start of a run", () => {
  it("checks1 AC-7: startRun with no skill exits 1 with skill not found; no run folder, no lock, no claude call", async () => {
    const r = repo();
    removeSkill(r);
    r.script([impl({ writes: { "README.md": "# demo\nx\n" } })]);
    expect(await startTask(r, ["a"])).toBe(1);
    expect(text(r)).toBe(`skill not found: ${join(r.dir, SKILL)} (run agent-stack update)`);
    noRun(r);
  });

  it("checks1 AC-7: startRun with a skill without the heading exits 1 as out of date; no run folder, no lock, no claude call", async () => {
    const r = repo();
    oldSkill(r);
    r.script([impl({ writes: { "README.md": "# demo\nx\n" } })]);
    expect(await startTask(r, ["a"])).toBe(1);
    expect(text(r)).toBe(
      `skill ${join(r.dir, SKILL)} is out of date: no "## Known differences" section (run agent-stack update --force, or add it)`
    );
    noRun(r);
  });

  it("checks1 AC-7: a resumed run whose skill was removed stops at implement with exit 1 and no new claude call", async () => {
    const r = repo();
    r.script([impl({ status: "BLOCKED", report: "the API key is missing" }), impl({ model: "opus", writes: { "README.md": "# demo\nok\n" } })]);
    expect(await startTask(r), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:limit");
    expect(r.logged().length).toBe(1);
    removeSkill(r);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);
    expect(text(r)).toContain(`skill not found: ${join(r.dir, SKILL)} (run agent-stack update)`);
    expect(r.run().next).toBe("implement:task-1");
    expect(r.logged().length).toBe(1);
    expect(existsSync(join(r.dir, LOCK))).toBe(true);
  });
});
