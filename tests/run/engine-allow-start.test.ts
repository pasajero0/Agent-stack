/**
 * allow1: the start check. At the start of a run and at --resume the driver checks the config commands and, in task
 * mode, the driver's commands with .claude/bin/allowed before any step (AC-7); a broken check stops it (AC-5); an
 * old gates.json without the setting uses the default (AC-4). Spec: docs/specs/allow1/SPEC.md, Contract "The driver".
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, patchGates, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { allowedList, checkAllowed } from "../../src/run/core/config/allow-list.js";
import { listRuns, readLock } from "../../src/run/core/run-file/store.js";
import { DESC, impl, makeFakeExecutable, repo, sh, text, type Repo } from "./engine-fixture.js";
import { TASK_DESC } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const ADD = "Add an entry to run.allowedCommands in .claude/gates.json, or change the command.";
const SCRIPT = ".claude/bin/allowed";
const LOCK = ".claude/tmp/runs/lock";

const startTask = (r: Repo, gate?: string[]) => startRun({ ...r.opts(gate ? { gate } : {}), mode: "task", description: DESC });

/** Nothing of a run exists: no run folder, no lock, no Claude call, still on main. */
function noRun(r: Repo): void {
  expect(listRuns(r.dir)).toEqual([]);
  expect(readLock(r.dir)).toBeNull();
  expect(r.logged()).toEqual([]);
  expect(sh(r.dir, "branch", "--show-current")).toBe("main");
}

/** Replaces .claude/bin/allowed with a stub shell script. */
function stub(r: Repo, body: string, mode = 0o755): void {
  write(r.dir, SCRIPT, `#!/bin/sh\n${body}\n`);
  chmodSync(join(r.dir, SCRIPT), mode);
}

/** A task run stopped at gate:limit (blocked), waiting with the lock kept. */
async function atLimit(r: Repo): Promise<void> {
  r.script([impl({ status: "BLOCKED", report: "the API key is missing" }), impl({ model: "opus", writes: { "README.md": "# demo\nok\n" } })]);
  expect(await startTask(r), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:limit");
}

const runFile = (r: Repo): string => readFileSync(join(r.dir, ".claude/tmp/runs", r.run().id, "run.json"), "utf8");
const lockFile = (r: Repo): string => readFileSync(join(r.dir, LOCK), "utf8");

describe("allow1: the start check", () => {
  it("allow1 AC-7: a refused commands.test stops a new task run with the Contract message; no run folder, no lock", async () => {
    const r = repo({ test: "pnpm test", run: { allowedCommands: ["pnpm vitest run", "true"] } });
    r.script([impl({ writes: { "README.md": "# demo\nx\n" } })]);
    expect(await startTask(r, ["a"])).toBe(1);
    expect(text(r)).toBe(
      `gates.json commands.test is refused by the allow list (not on the list: pnpm test): pnpm test. ${ADD} Allowed: pnpm vitest run · true`
    );
    noRun(r);
  });

  it("allow1 AC-7: the lint command is checked with './f' in place of {file}", async () => {
    const r = repo({ test: "true", lint: "pnpm eslint {file}", run: { allowedCommands: ["true"] } });
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toContain(`gates.json commands.lint is refused by the allow list (not on the list: pnpm eslint './f'): pnpm eslint {file}. ${ADD}`);
    noRun(r);
  });

  it("allow1 AC-7: a lint command on the list and a refused commands.testFile: the testFile is named", async () => {
    const r = repo({ run: { allowedCommands: ["true", "pnpm eslint"] } });
    patchGates(r.dir, { commands: { test: "true", lint: "pnpm eslint {file}", testFile: "pnpm vitest run" } });
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toContain("gates.json commands.testFile is refused by the allow list (not on the list: pnpm vitest run): pnpm vitest run.");
    expect(text(r)).toContain("Allowed: true · pnpm eslint");
  });

  it("allow1 AC-7: in story mode the driver's commands are checked; a list without verify stops the run", async () => {
    const r = repo({ run: { allowedCommands: ["true", "test", ".claude/bin/trace"] } });
    const code = await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC });
    expect(code).toBe(1);
    expect(text(r)).toBe(
      `gates.json the driver's command is refused by the allow list (not on the list: .claude/bin/verify subtask-1): .claude/bin/verify subtask-1. ${ADD} Allowed: true · test · .claude/bin/trace`
    );
    noRun(r);
  });

  it("allow1 AC-7: a list without trace stops a story run too", async () => {
    const r = repo({ run: { allowedCommands: ["true", ".claude/bin/verify"] } });
    expect(await startRun({ ...r.opts(), mode: "story", description: TASK_DESC })).toBe(1);
    expect(text(r)).toContain("(not on the list: .claude/bin/trace --terms x): .claude/bin/trace --terms x.");
    noRun(r);
  });

  it("allow1 AC-7: a missing .claude/bin/allowed stops the run with the update hint", async () => {
    const r = repo();
    rmSync(join(r.dir, SCRIPT));
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toBe("The harness has no .claude/bin/allowed: run agent-stack update, then commit .claude/.");
    noRun(r);
  });

  it("allow1 AC-7: a resumed run with a refused command exits 1 and leaves the run file and the lock unchanged", async () => {
    const r = repo();
    await atLimit(r);
    const before = { run: runFile(r), lock: lockFile(r) };
    const gates = readFileSync(join(r.dir, ".claude/gates.json"), "utf8");
    patchGates(r.dir, { run: { allowedCommands: ["test"] } });
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);
    expect(text(r)).toBe(`gates.json commands.test is refused by the allow list (not on the list: true): true. ${ADD} Allowed: test`);
    expect(runFile(r)).toBe(before.run);
    expect(lockFile(r)).toBe(before.lock);
    expect(r.logged().length).toBe(1);

    // AC-7: once the check passes, the resumed run at gate:limit shows the gate again.
    writeFileSync(join(r.dir, ".claude/gates.json"), gates);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:limit");
    expect(text(r)).toContain("the API key is missing");
    expect(r.logged().length).toBe(1);
  });
});

describe("allow1: a broken allow list check at the start", () => {
  it("allow1 AC-5: a bad entry makes allowed exit 2; the driver exits 1 with the check-failed message", async () => {
    const r = repo({ run: { allowedCommands: ["true", "eval"] } });
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toBe("The allow list check failed: allowed: run.allowedCommands entry 2 is bad: eval. Fix it, then run again.");
    noRun(r);
  });

  it("allow1 AC-5: a setting that is not an array of strings stops the run the same way", async () => {
    const r = repo({ run: { allowedCommands: "true" } });
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toBe("The allow list check failed: allowed: run.allowedCommands is not an array of strings. Fix it, then run again.");
    noRun(r);
  });

  it("allow1 AC-5: an empty list refuses every command as not on the list", async () => {
    const r = repo({ run: { allowedCommands: [] } });
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toBe(`gates.json commands.test is refused by the allow list (not on the list: true): true. ${ADD} Allowed: (none)`);
    noRun(r);
  });

  it("allow1 AC-5: a stub that exits 2 gives its stderr line", async () => {
    const r = repo();
    stub(r, 'echo "allowed: the stub cannot read the list" >&2\nexit 2');
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toBe("The allow list check failed: allowed: the stub cannot read the list. Fix it, then run again.");
    noRun(r);
  });

  it("allow1 AC-5: a stub that exits with another code fails the check", async () => {
    const r = repo();
    stub(r, "exit 7");
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toBe("The allow list check failed: .claude/bin/allowed exited 7. Fix it, then run again.");
    noRun(r);
  });

  it("allow1 AC-5: a script that does not start fails the check", async () => {
    const r = repo();
    stub(r, "exit 0", 0o644);
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toMatch(/^The allow list check failed: \.claude\/bin\/allowed did not start \(.+\)\. Fix it, then run again\.$/);
    noRun(r);
  });

  it("allow1 AC-5: a stub that runs over the limit fails the check (the wrapper, with a short limit)", () => {
    const r = repo();
    stub(r, "exec sleep 5");
    const started = Date.now();
    expect(checkAllowed(r.dir, "true", 300)).toEqual({ kind: "failed", why: ".claude/bin/allowed ran over 0.3 s" });
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("allow1 AC-5: a resumed run whose check fails exits 1 and keeps next, the run file and the lock", async () => {
    const r = repo();
    await atLimit(r);
    const before = { run: runFile(r), lock: lockFile(r) };
    stub(r, 'echo "allowed: jq not found" >&2\nexit 2');
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);
    expect(text(r)).toBe("The allow list check failed: allowed: jq not found. Fix it, then run again.");
    expect(r.run().next).toBe("gate:limit");
    expect(runFile(r)).toBe(before.run);
    expect(lockFile(r)).toBe(before.lock);
  });
});

describe("allow1: an old gates.json without the setting", () => {
  it("allow1 AC-4: a task run on a gates.json without run.allowedCommands uses the default and reaches gate:accept", async () => {
    const r = repo({ test: "true" });
    const gates: unknown = JSON.parse(readFileSync(join(r.dir, ".claude/gates.json"), "utf8"));
    expect(JSON.stringify(gates)).not.toContain("allowedCommands");
    expect(allowedList(r.dir)).toEqual({
      kind: "list",
      entries: ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health"],
    });
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startTask(r), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    expect(existsSync(join(r.dir, LOCK))).toBe(true);
  });
});
