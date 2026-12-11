/**
 * The full check: the optional `commands.full` runs at gate:measure of a story run, after all sub-tasks. It is never
 * skipped because an earlier check was green on the same tree. A task run does not run it.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { toPlanApprove, plan, twoTasksDone } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const FULL_CMD = "bash .git/full.sh";
const LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD];
const LOG = ".git/full.log";

/** A repo whose test command is green and whose `commands.full` (when `full` is set) logs each of its runs. */
function project(o: { full?: string; body?: string; allowed?: string[] } = {}): Repo {
  const r = repo({ test: TEST_CMD, run: { allowedCommands: o.allowed ?? [...LIST, FULL_CMD] } });
  write(r.dir, ".git/test.sh", "exit 0\n");
  write(r.dir, ".git/full.sh", `echo full >> ${LOG}\n${o.body ?? "exit 0"}\n`);
  if (o.full !== undefined) {
    patchGates(r.dir, { commands: { test: TEST_CMD, lint: "", full: o.full } });
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: the full check");
  }
  return r;
}

const fullRuns = (r: Repo): number => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").length : 0;
};

const facts = (r: Repo): string[] => r.run().card?.facts ?? [];
const names = (r: Repo): string[] => r.run().measures?.results.map((m) => m.name) ?? [];

/** A story run with two sub-tasks, resumed past gate:plan-approve. */
async function story(r: Repo): Promise<number> {
  await toPlanApprove(r, [plan(), ...twoTasksDone()]);
  return resumeRun({ ...r.opts({ gate: ["a"] }) });
}

describe("the full check at gate:measure", () => {
  it("a story run runs commands.full once, after all sub-tasks, and shows it on the accept card", async () => {
    const r = project({ full: FULL_CMD });
    expect(await story(r), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    expect(fullRuns(r)).toBe(1);
    expect(names(r)).toEqual(["tests", "full", "health", "trace"]);
    expect(facts(r)).toContain(`Full check: ${FULL_CMD} → 0 green`);
    // The run file with the new measurement is read again, and nothing runs again.
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(fullRuns(r)).toBe(1);
  });

  it("commands.full runs even when the same command was already green on this tree", async () => {
    const r = project({ full: TEST_CMD });
    write(r.dir, ".git/test.sh", `echo full >> ${LOG}\nexit 0\n`);
    expect(await story(r), text(r)).toBe(3);
    const full = r.run().measures?.results.find((m) => m.name === "full");
    expect(full?.exit).toBe(0);
    expect(full?.reused).toBeUndefined();
    expect(r.out).not.toContain("gate:measure: commands.full skipped; it already ran green on this tree in this run");
    expect(facts(r)).toContain(`Full check: ${TEST_CMD} → 0 green`);
  });

  it("a task run does not run commands.full, even a command the allow list refuses", async () => {
    const r = project({ full: FULL_CMD, allowed: LIST });
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    expect(fullRuns(r)).toBe(0);
    expect(names(r)).toEqual(["tests", "health"]);
  });

  it("without commands.full a story run measures tests, health and trace only", async () => {
    const r = project();
    expect(await story(r), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    expect(fullRuns(r)).toBe(0);
    expect(names(r)).toEqual(["tests", "health", "trace"]);
    expect(facts(r).some((f) => f.startsWith("Full check:"))).toBe(false);
  });

  it("a red commands.full stops at gate:measure with its line and output tail", async () => {
    const r = project({ full: FULL_CMD, body: 'echo "FAIL tests/slow.test.ts > is slow"; exit 2' });
    expect(await story(r), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:measure");
    expect(facts(r)).toContain(`Full check: ${FULL_CMD} → 2 RED`);
    expect(facts(r).join("\n")).toContain("FAIL tests/slow.test.ts > is slow");
    expect(r.run().card?.title).toContain("1 red");
  });

  it("a story run refuses at the start a commands.full that is not on the allow list", async () => {
    const r = project({ full: FULL_CMD, allowed: LIST });
    expect(await startRun({ ...r.opts(), mode: "story", description: DESC }), text(r)).toBe(1);
    expect(text(r)).toContain("gates.json commands.full is refused by the allow list");
  });

  it("the default allow list holds commands.full", () => {
    const r = project({ full: FULL_CMD });
    patchGates(r.dir, { run: {} });
    const res = spawnSync("/bin/bash", [join(r.dir, ".claude/bin/allowed"), FULL_CMD], { cwd: r.dir, encoding: "utf8" });
    expect(res.status, res.stdout + res.stderr).toBe(0);
  });
});
