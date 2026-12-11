/**
 * ADR 0019 §3: the driver's own metrics commit (docs/metrics/*.csv) does not make the next base-check run all tests
 * again; a commit that also changes another file does.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const LOG = ".git/gen.log";

function project(): Repo {
  const r = repo({ test: TEST_CMD, run: { allowedCommands: ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD] } });
  write(r.dir, ".git/test.sh", `echo test >> ${LOG}\nexit 0\n`);
  return r;
}

/** Runs one task run to its end (exit 0), then commits `files` as the next commit. */
async function firstThenCommit(r: Repo, files: Record<string, string>): Promise<string> {
  r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
  expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
  const firstId = r.run().id;
  for (const [p, c] of Object.entries(files)) write(r.dir, p, c);
  // Only the named files: the run folders under .claude/tmp are not part of the commit.
  git(r.dir, "add", "--", ...Object.keys(files));
  git(r.dir, "commit", "-q", "-m", "chore: next");
  return firstId;
}

async function second(r: Repo): Promise<void> {
  // The fake counts calls across runs, so the second script starts with the first run's call.
  r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } }), impl({ writes: { "README.md": "# demo\nfixed again\n" } })]);
  r.out.length = 0;
  expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: "Fix another readme line" }), text(r)).toBe(0);
}

describe("base-check reuse across generated metrics tables", () => {
  it("gen1 AC-2: a commit that changes only docs/metrics/runs.csv keeps the base-check skipped, with the reason", async () => {
    const r = project();
    const firstId = await firstThenCommit(r, { "docs/metrics/runs.csv": "id\nr1\n" });
    await second(r);
    const line = r.out.find((l) => l.startsWith("base-check: skipped;"));
    expect(line, text(r)).toBeDefined();
    expect(line).toContain(firstId);
    expect(line).toContain("only generated metrics tables changed");
  });

  it("gen1 AC-3: a commit that also changes README.md makes the base-check run", async () => {
    const r = project();
    await firstThenCommit(r, { "docs/metrics/runs.csv": "id\nr1\n", "README.md": "# demo\nother\n" });
    await second(r);
    expect(r.out.some((l) => l.startsWith("base-check: skipped;")), text(r)).toBe(false);
  });

  it("gen1 AC-3: a commit that also changes a source file makes the base-check run", async () => {
    const r = project();
    await firstThenCommit(r, { "docs/metrics/runs.csv": "id\nr1\n", "src/a.ts": "export const a = 1;\n" });
    await second(r);
    expect(r.out.some((l) => l.startsWith("base-check: skipped;")), text(r)).toBe(false);
  });

  it("gen1 AC-3: a csv in another folder is not generated data", async () => {
    const r = project();
    await firstThenCommit(r, { "docs/other/runs.csv": "id\nr1\n" });
    await second(r);
    expect(r.out.some((l) => l.startsWith("base-check: skipped;")), text(r)).toBe(false);
  });
});
