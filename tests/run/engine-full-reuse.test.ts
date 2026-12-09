/**
 * The full check is not run again after a fix task that changed only documents (.md, .txt, .rst outside the test
 * globs), when the last full check of this run was green. Any other changed file, a deleted test file included, runs it.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/engine/index.js";
import { onlyDocuments } from "../../src/run/engine/test-files.js";
import { impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { toPlanApprove, plan, twoTasksDone } from "./engine-story-fixture.js";
import { patchGates } from "../hooks/fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const FULL_CMD = "bash .git/full.sh";
const LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD, FULL_CMD, "bash .git/full2.sh"];
const LOG = ".git/full.log";

function project(): Repo {
  const r = repo({ test: TEST_CMD, run: { allowedCommands: LIST } });
  write(r.dir, ".git/test.sh", "exit 0\n");
  write(r.dir, ".git/full.sh", `echo full >> ${LOG}\nexit 0\n`);
  write(r.dir, "src/gone.ts", "export {};\n");
  patchGates(r.dir, { commands: { test: TEST_CMD, lint: "", full: FULL_CMD } });
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: the full check");
  return r;
}

const fullRuns = (r: Repo): number => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").length : 0;
};

/** A story run at gate:accept with the full check green once, then a reject whose fix task does `fix`. */
async function afterFix(fix: ReturnType<typeof impl>): Promise<Repo> {
  const r = project();
  await toPlanApprove(r, [plan(), ...twoTasksDone(), fix]);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(fullRuns(r)).toBe(1);
  expect(await resumeRun({ ...r.opts({ gate: ["r fix it"] }) }), text(r)).toBe(3);
  return r;
}

const fullResult = (r: Repo) => r.run().measures?.results.find((m) => m.name === "full");

describe("the full check after a fix task", () => {
  it("full-reuse AC-1: a docs-only fix does not run commands.full; the line names the commit and the result is marked reused", async () => {
    const r = await afterFix(impl({ writes: { "README.md": "# demo\nfixed\n" } }));
    expect(fullRuns(r)).toBe(1);
    expect(fullResult(r)?.reused).toBe(true);
    const sha = fullResult(r)?.reusedFrom ?? "";
    expect(sha).toMatch(/^[0-9a-f]{7,40}$/);
    expect(r.run().card?.facts.join("\n")).toContain(`Full check: ${FULL_CMD} → 0 green, reused the earlier green from commit ${sha.slice(0, 7)}`);
  });

  it("full-reuse AC-2: a source fix runs commands.full again", async () => {
    const r = await afterFix(impl({ writes: { "src/app.ts": "export {};\n" } }));
    expect(fullRuns(r)).toBe(2);
    expect(fullResult(r)?.reused).toBeUndefined();
  });

  it("full-reuse AC-3: a deleted file that is not a document is seen in the change; commands.full runs again", async () => {
    // The run's own guard stops a fix that deletes a test file (tests-changed), so a deleted source file stands in;
    // the test file path is judged by the onlyDocuments test below.
    const r = await afterFix(impl({ deletes: ["src/gone.ts"] }));
    expect(r.run().tasks.find((t) => t.id === "fix-1")?.commit, text(r)).not.toBeNull();
    expect(fullRuns(r), text(r)).toBe(2);
    expect(fullResult(r)?.reused).toBeUndefined();
  });

  it("full-reuse AC-5: commands.full changed after the green, then a docs-only fix: commands.full runs again", async () => {
    const r = repo({ test: TEST_CMD, run: { allowedCommands: LIST } });
    // gates.json is outside git here, so a changed commands.full is not in any change since the green commit.
    write(r.dir, ".gitignore", "/.claude/\n");
    git(r.dir, "rm", "-r", "-q", "--cached", ".claude");
    write(r.dir, ".git/test.sh", "exit 0\n");
    write(r.dir, ".git/full.sh", `echo full >> ${LOG}\nexit 0\n`);
    patchGates(r.dir, { commands: { test: TEST_CMD, lint: "", full: FULL_CMD } });
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: ignore .claude");
    expect(git(r.dir, "ls-files", ".claude").trim()).toBe("");
    await toPlanApprove(r, [plan(), ...twoTasksDone(), impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(fullRuns(r)).toBe(1);
    const other = "bash .git/full2.sh";
    write(r.dir, ".git/full2.sh", `echo full >> ${LOG}\nexit 0\n`);
    patchGates(r.dir, { commands: { test: TEST_CMD, lint: "", full: other } });
    expect(await resumeRun({ ...r.opts({ gate: ["r fix it"] }) }), text(r)).toBe(3);
    expect(fullRuns(r), text(r)).toBe(2);
    expect(fullResult(r)?.cmd).toBe(other);
    expect(fullResult(r)?.reused).toBeUndefined();
  });
});

describe("onlyDocuments", () => {
  it("full-reuse AC-4: .md, .txt and .rst outside the test globs are documents; anything else is not", () => {
    expect(onlyDocuments(["README.md", "docs/a.txt", "docs/b.rst"], ["tests/*"])).toBe(true);
    expect(onlyDocuments([], ["tests/*"])).toBe(true);
    expect(onlyDocuments(["README.md", "src/a.ts"], ["tests/*"])).toBe(false);
    expect(onlyDocuments(["tests/fixtures/a.md"], ["tests/*"])).toBe(false);
    expect(onlyDocuments(["package.json"], [])).toBe(false);
    expect(onlyDocuments(["pnpm-lock.yaml"], [])).toBe(false);
    expect(onlyDocuments(["tests/old.test.ts"], ["tests/*"])).toBe(false);
    expect(onlyDocuments(["tests/old.md"], ["tests/*"])).toBe(false);
  });
});
