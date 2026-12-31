/** hidden1 AC-19, AC-20: a story command removes the copies of dead processes and the stores of stories that ended done. */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { projectKey, storeDir } from "../../src/checks/hidden-paths.js";
import { storyCommand } from "../../src/commands/story.js";
import { spawnSync } from "../child-env.js";
import { quiet } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, fake, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, saveState, storyRepo, task } from "./story-fixtures.js";

const OTHER_PLAN = "r-20261217-090001";
const made: string[] = [];

afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const p of made.splice(0)) rmSync(p, { recursive: true, force: true });
});

const deadPid = (): number => spawnSync(process.execPath, ["-e", ""]).pid!;

/** A folder in the temp folder with a copy name of answer A3. */
function copyFolder(key: string, plan: string, pid: number, tail: string): string {
  const path = join(tmpdir(), `agent-stack-hidden-${key}-${plan}-${pid}-${tail}`);
  mkdirSync(join(path, "repo"), { recursive: true });
  made.push(path);
  return path;
}

describe("hidden1 AC-19: dead copies", () => {
  it("hidden1 AC-19: a story command removes the copies of dead processes of this project, for every plan run, and keeps the others", async () => {
    const dir = await storyRepo();
    const key = projectKey(dir);
    const dead = deadPid();
    const aDead = copyFolder(key, PLAN_ID, dead, "aaaaaa");
    const bDead = copyFolder(key, OTHER_PLAN, dead, "bbbbbb");
    const aLive = copyFolder(key, PLAN_ID, process.pid, "cccccc");
    const foreign = copyFolder("0".repeat(12), PLAN_ID, dead, "dddddd");
    const home = mkdtempSync(join(tmpdir(), "hidden1-home-"));
    made.push(home);
    const lines: string[] = [];
    const code = await storyCommand("r-20261217-090009", {}, { projectDir: dir, out: (l) => lines.push(l), home, machine: quiet() });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("refused");
    expect(existsSync(aDead)).toBe(false);
    expect(existsSync(bDead)).toBe(false);
    expect(existsSync(aLive)).toBe(true);
    expect(existsSync(foreign)).toBe(true);
  });
});

/** A story state of `plan` whose only run is an end run with the given status, written by hand; a null status writes no run state. */
function storyOf(dir: string, plan: string, status: string | null, runId: string): void {
  saveStateFile(dir, plan, runId);
  if (status === null) return;
  const folder = join(dir, ".claude/tmp/workflow-runs", runId);
  mkdirSync(folder, { recursive: true });
  const state = {
    version: 1, id: runId, workflow: "story-end", task: { text: "t", verify: "" }, after: null, base: "b", lastCommit: "c", branch: null,
    step: null, feedback: null, switchboard: null, lastReport: "", treeNow: "", at: 0, attempt: 1, attemptCap: 3, status,
    guaranteed: true, atWork: false, watched: {}, records: [], warnings: [], stop: null, commitText: null, wrongFiles: null,
  };
  writeFileSync(join(folder, "state.json"), JSON.stringify(state));
}

function saveStateFile(dir: string, plan: string, runId: string): void {
  saveState(dir, { version: 1, plan, branch: "b", began: "x", byHand: [], runs: [{ id: runId, kind: "end" }] }, plan);
}

describe("hidden1 AC-20: done stores", () => {
  it("hidden1 AC-20: a new story removes the store of a plan run whose story ended done, and keeps the others", async () => {
    const dir = await storyRepo();
    const key = projectKey(dir);
    const home = mkdtempSync(join(tmpdir(), "hidden1-home-"));
    made.push(home);
    const plans = { done: "r-20261201-000001", stopped: "r-20261201-000002", none: "r-20261201-000003" };
    storyOf(dir, plans.done, "done", "r-20261201-100001");
    storyOf(dir, plans.stopped, "stopped", "r-20261201-100002");
    // No story state at all for the third plan run: its store has nothing that says done.
    for (const p of Object.values(plans)) {
      mkdirSync(storeDir(home, key, p), { recursive: true });
      writeFileSync(join(storeDir(home, key, p), "complete"), "");
    }
    const f = fake([...task(1), ...task(2), reviewWith()]);
    const code = await storyCommand(PLAN_ID, {}, { projectDir: dir, out: () => undefined, env: f.env, machine: quiet(), home, now: () => new Date(2026, 11, 17, 12, 0, 0) });
    expect(code).toBe(0);
    expect(existsSync(storeDir(home, key, plans.done))).toBe(false);
    expect(existsSync(storeDir(home, key, plans.stopped))).toBe(true);
    expect(existsSync(storeDir(home, key, plans.none))).toBe(true);
  });
});
