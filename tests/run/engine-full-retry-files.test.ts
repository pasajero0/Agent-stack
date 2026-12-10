/**
 * After a red commands.full, the next gate:measure runs the red test files named in its output first (commands.testFile).
 * A file still red is the measurement and the whole full check does not run; all green runs the whole full check.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/flows/runner/index.js";
import { impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { toPlanApprove, plan, twoTasksDone } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const FULL_CMD = "bash .git/full.sh";
const TF_CMD = "bash .git/tf.sh";
const LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD, FULL_CMD, TF_CMD];
const LOG = ".git/retry.log";

/** `fullBody` is what the full check prints while `.git/broken` exists; `.git/tfbroken` makes the files run red. */
function project(fullBody: string): Repo {
  const r = repo({
    test: TEST_CMD,
    run: { allowedCommands: LIST },
    extra: { testGlobs: ["tests/*.test.ts"], commands: { test: TEST_CMD, lint: "", full: FULL_CMD, testFile: TF_CMD } },
  });
  write(r.dir, ".git/test.sh", "exit 0\n");
  write(r.dir, ".git/full.sh", `echo full >> ${LOG}\nif [ -f .git/broken ]; then ${fullBody}; exit 1; fi\nexit 0\n`);
  write(r.dir, ".git/tf.sh", `echo "tf $*" >> ${LOG}\nif [ -f .git/tfbroken ]; then echo "FAIL tests/a.test.ts > still red"; exit 1; fi\nexit 0\n`);
  write(r.dir, ".git/broken", "1\n");
  write(r.dir, "tests/a.test.ts", "export {};\n");
  patchGates(r.dir, { commands: { test: TEST_CMD, lint: "", full: FULL_CMD, testFile: TF_CMD } });
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: retry files");
  return r;
}

const log = (r: Repo): string[] => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};

/** The full check goes red at gate:measure; then `fix` is answered, and the fix task changes the source. */
async function afterRedFull(r: Repo): Promise<void> {
  await toPlanApprove(r, [plan(), ...twoTasksDone(), impl({ writes: { "src/app.ts": "export {};\n" } })]);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:measure");
  expect(log(r)).toEqual(["full"]);
  rmSync(join(r.dir, ".git/broken"));
}

describe("the full check after a red full check", () => {
  it("retry-files AC-1: the red files run first; all green, then the whole full check runs", async () => {
    const r = project('echo "FAIL tests/a.test.ts > x"');
    await afterRedFull(r);
    expect(await resumeRun({ ...r.opts({ gate: ["f fix it"] }) }), text(r)).toBe(3);
    const l = log(r);
    expect(l).toHaveLength(3);
    expect(l[0]).toBe("full");
    expect(l[1]).toContain("tf ");
    expect(l[1]).toContain("tests/a.test.ts");
    expect(l[2]).toBe("full");
    expect(r.run().next).toBe("gate:accept");
  });

  it("retry-files AC-2: a file still red is the measurement; the whole full check does not run", async () => {
    const r = project('echo "FAIL tests/a.test.ts > x"');
    await afterRedFull(r);
    write(r.dir, ".git/tfbroken", "1\n");
    expect(await resumeRun({ ...r.opts({ gate: ["f fix it"] }) }), text(r)).toBe(3);
    const l = log(r);
    expect(l).toHaveLength(2);
    expect(l[1]).toContain("tf ");
    expect(r.run().next).toBe("gate:measure");
    const facts = (r.run().card?.facts ?? []).join("\n");
    expect(facts).toContain("Full check:");
    expect(facts).toContain("RED");
    expect(facts).toContain("FAIL tests/a.test.ts > still red");
  });

  it("retry-files AC-3: a red output with no test file name runs the whole full check again", async () => {
    const r = project('echo "boom"');
    await afterRedFull(r);
    expect(await resumeRun({ ...r.opts({ gate: ["f fix it"] }) }), text(r)).toBe(3);
    expect(log(r)).toEqual(["full", "full"]);
  });
});
