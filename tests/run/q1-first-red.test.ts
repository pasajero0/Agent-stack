/**
 * Q1: the checks of a task stop at the first red check of any kind. The rest do not run and are shown as not run; the
 * attempt fails with the feedback of that first red check.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const LOG = ".git/checks.log";
const TEST = "bash .git/test.sh";
const RELATED = "bash .git/rel.sh './tests/a.test.ts'";
const LINT = "bash .git/lint.sh";
const LIST = ["true", TEST, "bash .git/rel.sh", LINT, ".claude/bin/health", ".claude/bin/trace"];

/** Stubs that log their name; the test command is red while .git/red exists, and once while .git/flaky exists. */
function stubbed(): Repo {
  const commands = { test: TEST, lint: LINT, related: "bash .git/rel.sh {files}" };
  const r = repo({ test: TEST, lint: LINT, run: { allowedCommands: LIST }, extra: { testGlobs: ["tests/*.test.ts"], commands } });
  write(r.dir, ".git/test.sh", `echo test >> ${LOG}\nif [ -f .git/flaky ]; then rm .git/flaky; exit 1; fi\nif [ -f .git/red ]; then echo boom; exit 1; fi\n`);
  write(r.dir, ".git/rel.sh", `echo related >> ${LOG}\n`);
  write(r.dir, ".git/lint.sh", `echo lint >> ${LOG}\n`);
  // The related check runs only for a test that imports a changed file.
  write(r.dir, "tests/a.test.ts", 'import "../src/a.js";\n');
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "--allow-empty", "-m", "chore: gates");
  return r;
}

const log = (r: Repo): string[] => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};

describe("Q1: the checks stop at the first red check", () => {
  it("Q1: a red commands.test means lint is not run and is shown as not run; no related check runs", async () => {
    const r = stubbed();
    r.script([
      impl({ writes: { "src/a.ts": "export {};\n", ".git/red": "" } }),
      impl({ model: "opus", writes: { "src/a.ts": "export const a = 1;\n" } }),
    ]);
    // Both attempts are red; gate:limit (attempts) then waits, and `c` cancels the run there.
    expect(await startRun({ ...r.opts({ gate: ["c"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.run().next).toBe("gate:limit");
    // base-check, then per attempt the test command and its rerun; nothing else ran.
    expect(log(r), text(r)).toEqual(["test", "test", "test", "test", "test"]);
    expect(r.out).toContain(`check 2/2: not run · ${LINT}`);
    expect(text(r)).not.toContain(RELATED);
    expect(r.run().tasks[0]?.checks.map((c) => c.cmd)).toEqual([TEST]);
    expect(r.logged()[1]?.prompt).toContain(`Check failed: \`${TEST}\` exited 1.`);
  });

  it("Q1: a green run runs all of the checks, in their order", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(log(r).slice(0, 4), text(r)).toEqual(["test", "test", "lint", "related"]);
    expect(r.run().tasks[0]?.checks.map((c) => c.cmd)).toEqual([TEST, LINT, RELATED]);
    expect(text(r)).not.toContain("not run ·");
  });

  it("Q1: a check red on its first run and green on its rerun does not stop the checks", async () => {
    const r = stubbed();
    r.script([impl({ writes: { "src/a.ts": "export {};\n", ".git/flaky": "" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.run().tasks[0]?.attempts).toBe(1);
    expect(r.run().tasks[0]?.checks.map((c) => c.cmd)).toEqual([TEST, LINT, RELATED]);
    expect(text(r)).not.toContain("not run ·");
  });
});
