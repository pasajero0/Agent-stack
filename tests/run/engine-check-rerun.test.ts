/** Defect 56: a red check runs once more before the driver counts a failed attempt. */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { needsRerun } from "../../src/run/flows/task-cycle/checks.js";
import { DESC, impl, makeFakeExecutable, quickRepo, repo, review, text, type Json, type Repo } from "./engine-fixture.js";
import { plan, toPlanApprove } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

// Each run of the check appends a line to .git/runs (outside the task diff) while .git/on exists.
const COUNT = "if [ -f .git/on ]; then echo x >> .git/runs; fi";
const runs = (dir: string): number =>
  existsSync(join(dir, ".git/runs")) ? readFileSync(join(dir, ".git/runs"), "utf8").trim().split("\n").length : 0;

// allow1: the check lives in a script file in .git/; its command is in the default allow list.
const cmd = "bash .git/check.sh";
/** A repo whose test command runs `body` from the script file. */
function checkRepo(body: string, run?: Json): Repo {
  const r = quickRepo({ test: cmd, ...(run ? { run } : {}) });
  write(r.dir, ".git/check.sh", `${body}\n`);
  return r;
}

describe("defect 56: one rerun of a red check", () => {
  it("Q1 rerun: red then green goes on, records the first exit and shows the accept line", async () => {
    // Red (exit 3) on the first run while .git/flaky exists; the run removes it, so the second run is green.
    const r = checkRepo(`${COUNT}; if [ -f .git/flaky ]; then rm .git/flaky; echo first; exit 3; fi`);
    r.script([impl({ writes: { "notes.txt": "n\n", ".git/on": "", ".git/flaky": "" } })]);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    const task = r.run().tasks[0];
    expect(task?.attempts).toBe(1);
    expect(task?.commit).not.toBeNull();
    expect(task?.checks.find((c) => c.cmd === cmd)).toEqual({ cmd, exit: 0, skipped: false, firstExit: 3 });
    // measure2 AC-1: the extra run is the measure run at gate:measure.
    expect(runs(r.dir)).toBe(3);
    expect(r.logged().length).toBe(2);
    expect(text(r)).toContain(`check passed on a second run: ${cmd} (first exit 3)`);
  });

  it("Q1 rerun: red then red fails the attempt once, with the output of the second run", async () => {
    const r = checkRepo(`${COUNT}; if [ -f .git/red ]; then echo "red-run-$(wc -l < .git/runs | tr -d ' ')"; exit 1; fi`);
    r.script([
      impl({ writes: { "notes.txt": "n\n", ".git/on": "", ".git/red": "" } }),
      impl({ model: "opus", deletes: [".git/red"] }),
    ]);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    const task = r.run().tasks[0];
    expect(task?.attempts).toBe(2);
    // Two runs in the red attempt, one green run in the second attempt.
    // Q1 (0.6.8): gate:measure does not run the test command again on the tree the second attempt found green.
    expect(runs(r.dir)).toBe(3);
    const feedback = r.logged()[2]?.prompt ?? "";
    expect(feedback).toContain("red-run-2");
    expect(feedback).not.toContain("red-run-1");
    expect(task?.checks.find((c) => c.cmd === cmd)?.firstExit).toBeUndefined();
    expect(text(r)).not.toContain("check passed on a second run");
  });

  it("Q1 rerun: a green check runs once", async () => {
    const r = checkRepo(COUNT);
    r.script([impl({ writes: { "notes.txt": "n\n", ".git/on": "" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    // Q1 (0.6.8): gate:measure does not run the test command again on the tree the check found green.
    expect(runs(r.dir)).toBe(1);
    expect(r.run().tasks[0]?.checks.every((c) => c.firstExit === undefined)).toBe(true);
    expect(text(r)).not.toContain("check passed on a second run");
  });

  it("Q1 rerun: a timeout is not rerun", async () => {
    // A rerun would be green (the first run removes .git/slow) and the run would go on; it must stop instead.
    const r = checkRepo("if [ -f .git/slow ]; then rm .git/slow; sleep 5; fi", { checkTimeoutMin: 0.003 });
    r.script([impl({ writes: { "notes.txt": "n\n", ".git/slow": "" } }), impl({ model: "opus", writes: { "more.txt": "x\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    // Q1: a timeout fails the attempt: the second implement call hears of it.
    expect(r.run().tasks[0]?.attempts).toBe(2);
    expect(r.logged()[2]?.prompt).toMatch(/timed out after .*checkTimeoutMin/);
  });

  it("Q1 rerun: a skipped (empty) command, a timeout, an abort and a green run are not rerun; a red run is", () => {
    const base = { cmd: "x", tail: "" };
    expect(needsRerun({ ...base, cmd: "", exit: 0, skipped: true })).toBe(false);
    expect(needsRerun({ ...base, exit: 1, skipped: false, timedOut: true })).toBe(false);
    expect(needsRerun({ ...base, exit: 130, skipped: false, aborted: true })).toBe(false);
    expect(needsRerun({ ...base, exit: 0, skipped: false })).toBe(false);
    expect(needsRerun({ ...base, exit: 2, skipped: false })).toBe(true);
  });

  describe("Q1: the rerun runs only the failing test files", () => {
    const LIST = ["true", "test", "bash .git/test.sh", "bash .git/tf.sh", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health"];
    const TF = "tests/a.test.ts";
    /** test.sh is red once (while .git/flaky exists) and prints `output`; tf.sh logs its arguments and is green. */
    function narrowRepo(output: string): Repo {
      const r = repo({
        test: "bash .git/test.sh",
        run: { allowedCommands: LIST },
        extra: { testGlobs: ["tests/*.test.ts"], commands: { test: "bash .git/test.sh", lint: "", testFile: "bash .git/tf.sh" } },
      });
      write(r.dir, ".git/test.sh", `echo t >> .git/test-runs\nif [ -f .git/flaky ]; then rm .git/flaky; echo '${output}'; exit 1; fi\n`);
      write(r.dir, ".git/tf.sh", 'echo "$@" >> .git/tf-args\n');
      r.script([impl({ writes: { [TF]: "x\n", "notes.txt": "n\n", ".git/flaky": "" } })]);
      return r;
    }
    const lineCount = (r: Repo, f: string): number =>
      existsSync(join(r.dir, f)) ? readFileSync(join(r.dir, f), "utf8").trim().split("\n").length : 0;

    it("Q1 rerun: a red output that names an existing test file reruns commands.testFile with that file", async () => {
      const r = narrowRepo(`FAIL  ${TF} > suite > case`);
      expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
      // The test command ran at base-check, red once, and at gate:measure: 3 runs; a whole rerun would make 4.
      expect(lineCount(r, ".git/test-runs")).toBe(3);
      expect(readFileSync(join(r.dir, ".git/tf-args"), "utf8")).toContain(TF);
      expect(lineCount(r, ".git/tf-args")).toBe(2);
      expect(text(r)).toContain(`rerun · bash .git/tf.sh`);
      const check = r.run().tasks[0]?.checks.find((c) => c.cmd === "bash .git/test.sh");
      expect(check).toEqual({ cmd: "bash .git/test.sh", exit: 0, skipped: false, firstExit: 1 });
    });

    it("Q1 rerun: a red output with no existing test file reruns the whole command", async () => {
      const r = narrowRepo("FAIL  tests/missing.test.ts > suite > case");
      expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
      expect(lineCount(r, ".git/test-runs")).toBe(4);
      // Only the new-test-files item ran testFile.
      expect(lineCount(r, ".git/tf-args")).toBe(1);
      expect(text(r)).toContain("rerun · bash .git/test.sh");
    });

    /** The rerun must be the whole command: 4 test runs and one testFile run (the new-test-files item). */
    async function expectWhole(output: string): Promise<void> {
      const r = narrowRepo(output);
      expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
      expect(lineCount(r, ".git/test-runs")).toBe(4);
      expect(lineCount(r, ".git/tf-args")).toBe(1);
      expect(text(r)).toContain("rerun · bash .git/test.sh");
    }

    it("Q1 rerun: cut failing lines (more lines not shown) rerun the whole command", async () => {
      // 41 distinct failing lines: the 41st is dropped, and it could name another file.
      const lines = Array.from({ length: 41 }, (_, i) => `FAIL  ${TF} > suite > case ${i}`).join("\n");
      await expectWhole(lines);
    });

    it("Q1 rerun: a failing line that hit the length limit reruns the whole command", async () => {
      await expectWhole(`FAIL  ${TF} > ${"x".repeat(320)}`);
    });

    it("Q1 rerun: a named file that matches no test glob reruns the whole command", async () => {
      // notes.txt exists in the repository but is not a test file.
      await expectWhole("FAIL  notes.txt > suite > case");
    });

    it("Q1 rerun: a red task verify reruns whole, even when its output names an existing test file", async () => {
      // The verify output names tests/a.test.ts and .git/v.sh; a narrowed rerun would drop the verify script.
      const r = repo({
        run: { allowedCommands: [...LIST, "bash .git/v.sh"] },
        extra: { testGlobs: ["tests/*.test.ts"], commands: { test: "true", lint: "", testFile: "bash .git/tf.sh" } },
      });
      write(r.dir, ".git/v.sh", `echo v >> .git/v-runs\nif [ -f .git/flaky ]; then rm .git/flaky; echo 'FAIL  ${TF} > suite > case'; exit 1; fi\n`);
      write(r.dir, ".git/tf.sh", 'echo "$@" >> .git/tf-args\n');
      const tasks = [{ id: "T1", ac: ["AC-1", "AC-2"], verify: `bash .git/v.sh ${TF}` }];
      await toPlanApprove(r, [plan({ tasks }), impl({ writes: { [TF]: "x\n", "hello.txt": "h\n", ".git/flaky": "" } }), review()]);
      expect(await resumeRun({ ...r.opts({ gate: ["a", "a"] }) }), text(r)).toBe(0);
      expect(text(r)).toContain("rerun · .claude/bin/verify T1");
      // Only the new-test-files item ran testFile; the verify rerun did not.
      expect(lineCount(r, ".git/tf-args")).toBe(1);
      const check = r.run().tasks[0]?.checks.find((c) => c.cmd === ".claude/bin/verify T1");
      expect(check).toEqual({ cmd: ".claude/bin/verify T1", exit: 0, skipped: false, firstExit: 1 });
    });
  });

  it("Q1 rerun: an empty lint command is recorded as skipped, without a first exit", async () => {
    const r = repo({ test: "true", lint: "" });
    r.script([impl({ writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const lint = r.run().tasks[0]?.checks.find((c) => c.skipped);
    expect(lint).toEqual({ cmd: "(empty lint command)", exit: 0, skipped: true });
  });
});
