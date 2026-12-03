/**
 * Q1 (0.6.8): a driver run starts fewer tests. base-check is skipped when the last finished run found this tree green
 * at gate:measure; after each task the test files it added or changed run first with commands.testFile; gate:measure
 * runs them once more for the whole run, and never runs a command again on a tree where it already ran green.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import { writeRun } from "../../src/run/store.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const LOG = ".git/q1.log";
const LIST = ["true", "bash .git/test.sh", "bash .git/tf.sh", ".claude/bin/health", ".claude/bin/trace"];
const SKIP_LINE = "base-check: skipped; gate:measure of the last finished run found this tree green";
const MEASURE_SKIP = "gate:measure: commands.test skipped; it already ran green on this tree in this run";
const MEASURE_TF_SKIP = "gate:measure: commands.testFile skipped; it already ran green on this tree in this run";

/** A repo whose test command and testFile command are stubs that log their name and arguments. */
function stubbed(tfExit = 0): Repo {
  const r = repo({
    test: "bash .git/test.sh",
    run: { allowedCommands: LIST },
    extra: { testGlobs: ["tests/*.test.ts", "tests/**/*.test.ts"], commands: { test: "bash .git/test.sh", lint: "", testFile: "bash .git/tf.sh" } },
  });
  write(r.dir, ".git/test.sh", `#!/usr/bin/env bash\necho "tests" >> ${LOG}\nexit 0\n`);
  write(r.dir, ".git/tf.sh", `#!/usr/bin/env bash\necho "tf $*" >> ${LOG}\nexit ${tfExit}\n`);
  return r;
}

const log = (r: Repo): string[] => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};

describe("Q1: fewer tests in a driver run", () => {
  it("Q1 AC-1: base-check runs the test command when no finished run found the tree green", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    // base-check, then Q1's check; gate:measure does not run it again on the tree Q1's check found green.
    expect(log(r)).toEqual(["tests", "tests"]);
    expect(r.out).not.toContain(SKIP_LINE);
  });

  it("Q1 AC-1: a green gate:measure records the tree, and the next run's base-check is skipped on that tree", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } }), impl({ writes: { "README.md": "# demo\nfixed again\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    const first = r.run();
    expect(first.greenTree).toMatch(/^[0-9a-f]{40}$/);
    const before = log(r).length;
    r.out.length = 0;
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: "Fix the README line again" }), text(r)).toBe(0);
    expect(r.out).toContain(SKIP_LINE);
    // Q1's check only: no base-check run, and gate:measure skips the tree Q1's check found green.
    expect(log(r).length - before).toBe(1);
  });

  it("Q1 AC-1: a base-check on a tree the last run did not find green still runs the test command", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } }), impl({ writes: { "README.md": "# demo\nfixed again\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    // A new commit on top: its tree is not the recorded one.
    write(r.dir, "NOTES.md", "notes\n");
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: notes");
    const before = log(r).length;
    r.out.length = 0;
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: "Fix the README line again" }), text(r)).toBe(0);
    expect(r.out).not.toContain(SKIP_LINE);
    // base-check and Q1's check.
    expect(log(r).length - before).toBe(2);
  });

  it("Q1 AC-1: a green gate:measure saves the test command next to the tree", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    expect(r.run().greenTestCmd).toBe("bash .git/test.sh");
  });

  it("Q1 AC-1: base-check runs the test command when the saved test command is another one or is missing", async () => {
    const r = stubbed();
    r.script([
      impl({ writes: { "README.md": "# demo\nfixed\n" } }),
      impl({ writes: { "README.md": "# demo\nfixed again\n" } }),
      impl({ writes: { "README.md": "# demo\nfixed a third time\n" } }),
    ]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    // The same tree, but the last run saved another test command: base-check runs the test command.
    writeRun(r.dir, { ...r.run(), greenTestCmd: "bash .git/other.sh" });
    let before = log(r).length;
    r.out.length = 0;
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: "Fix the README line again" }), text(r)).toBe(0);
    expect(r.run().next).toBe("gate:accept");
    expect(r.out).not.toContain(SKIP_LINE);
    expect(log(r).length - before).toBe(2);
    // A run file with a tree but without a test command (an older one): base-check runs the test command.
    const { greenTestCmd: _, ...older } = r.run();
    writeRun(r.dir, older);
    before = log(r).length;
    r.out.length = 0;
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: "Fix the README line a third time" }), text(r)).toBe(0);
    expect(r.run().next).toBe("gate:accept");
    expect(r.out).not.toContain(SKIP_LINE);
    expect(log(r).length - before).toBe(2);
  });

  it("Q1 AC-1: a skipped tests measurement (an empty test command) saves no green tree", async () => {
    const r = stubbed();
    patchGates(r.dir, { commands: { test: "", lint: "", testFile: "bash .git/tf.sh" } });
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: no test command");
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n", "tests/new.test.ts": "// new\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    expect(run.greenTree).toBeUndefined();
    expect(run.greenTestCmd).toBeUndefined();
  });

  it("Q1 AC-3: a check that changes a file marks nothing green, so gate:measure runs the test command on the commit tree", async () => {
    const r = stubbed();
    // A lint command that fixes a file, as `lint --fix` does: the commit tree is not the tree the test command ran on.
    write(r.dir, ".git/fix.sh", `#!/usr/bin/env bash\necho "lint" >> ${LOG}\necho "fixed by lint" >> README.md\n`);
    patchGates(r.dir, {
      run: { allowedCommands: [...LIST, "bash .git/fix.sh"] },
      commands: { test: "bash .git/test.sh", lint: "bash .git/fix.sh", testFile: "bash .git/tf.sh" },
    });
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: lint fixes");
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    expect(r.run().next).toBe("gate:accept");
    expect(readFileSync(join(r.dir, "README.md"), "utf8")).toContain("fixed by lint");
    // base-check, the checks (test, lint), then gate:measure tests the commit tree again.
    expect(log(r), text(r)).toEqual(["tests", "tests", "lint", "tests"]);
    expect(r.out).not.toContain(MEASURE_SKIP);
  });

  it("Q1 AC-2, AC-3: the test files a task added run first with testFile, then the usual checks; gate:measure runs nothing twice", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n", "tests/new.test.ts": "// new\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    // base-check; the new test file, then the test command. gate:measure: both already ran green on this tree.
    expect(log(r), text(r)).toEqual(["tests", "tf ./tests/new.test.ts", "tests"]);
    expect(r.out).toContain(MEASURE_SKIP);
    expect(r.out).toContain(MEASURE_TF_SKIP);
    expect(r.run().measures?.results.find((m) => m.name === "tests")).toMatchObject({ exit: 0, skipped: false });
  });

  it("Q1 AC-3: gate:measure runs the test command and the run's test files once when the tree changed after the checks", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n", "tests/new.test.ts": "// new\n" } })]);
    // gate:accept waits; a hand edit then makes a tree nobody tested, so gate:measure measures it, each command once.
    expect(await startRun({ ...r.opts(), mode: "quick", description: DESC }), text(r)).toBe(3);
    const before = log(r).length;
    write(r.dir, "NOTES.md", "notes\n");
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: notes");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(r.run().next).toBe("gate:accept");
    expect(log(r).slice(before), text(r)).toEqual(["tests", "tf ./tests/new.test.ts"]);
    expect(r.out).not.toContain(MEASURE_SKIP);
  });

  it("Q1 AC-2: a task that changed no test file runs no testFile command", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    expect(log(r).some((l) => l.startsWith("tf"))).toBe(false);
  });

  it("Q1 AC-2: a red new test stops the checks at once; the test command is not run for that attempt", async () => {
    const r = stubbed(1);
    // Both attempts leave the new test red; gate:limit (attempts) then waits, and `c` cancels the run there.
    r.script([impl({ writes: { "tests/new.test.ts": "// new\n" } }), impl({ writes: { "tests/new.test.ts": "// new 2\n" }, model: "opus" })]);
    expect(await startRun({ ...r.opts({ gate: ["c"] }), mode: "quick", description: DESC }), text(r)).toBe(0);
    expect(r.run().status).toBe("cancelled");
    expect(r.run().next).toBe("gate:limit");
    const lines = log(r);
    // Only base-check ran the test command; every later line is the red testFile run.
    expect(lines.filter((l) => l === "tests")).toHaveLength(1);
    expect(lines.filter((l) => l.startsWith("tf ./tests/new.test.ts")).length).toBeGreaterThanOrEqual(1);
    expect(r.run().tasks[0]?.checks[0]?.cmd).toBe("bash .git/tf.sh './tests/new.test.ts'");
  });
});
