/**
 * ADR 0019 §3: a check that another command already runs is not run twice on one tree. coveredBy says when; story
 * gate:measure runs commands.full alone when it covers commands.test; ranGreen and earlierGreenRun take a green of a
 * covering command as a green of the command asked for.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { cancelRun, resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { coveredBy, headTree, ranGreen } from "../../src/run/blocks/check/test-files.js";
import { writeRun } from "../../src/run/core/run-file/store.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, plan, scout, spec, toPlanApprove, twoTasksDone } from "./engine-story-fixture.js";
import type { RunFile } from "../../src/run/core/types/types.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const FULL_CMD = "pnpm run all";
const LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD, "bash .git/full.sh", FULL_CMD];
const LOG = ".git/cover.log";

function pkg(dir: string, scripts: Record<string, string>): void {
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", scripts }));
}

describe("coveredBy", () => {
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const make = (scripts: Record<string, string>): string => {
    dir = mkdtempSync(join(tmpdir(), "cover-"));
    pkg(dir, scripts);
    return dir;
  };

  it("cover AC-1: the same command covers itself", () => {
    expect(coveredBy(make({}), "pnpm test:fast", "pnpm test:fast")).toBe(true);
  });

  it("cover AC-1: pnpm <script> and pnpm run <script> cover a part of a && chain, exactly after trimming", () => {
    const d = make({ test: "pnpm test:fast &&  pnpm test:slow ", "test:fast": "vitest run" });
    expect(coveredBy(d, "pnpm test:fast", "pnpm test")).toBe(true);
    expect(coveredBy(d, "pnpm test:fast", "pnpm run test")).toBe(true);
    expect(coveredBy(d, "pnpm test:slow", "pnpm test")).toBe(true);
    expect(coveredBy(d, "pnpm test", "pnpm test")).toBe(true);
    expect(coveredBy(d, "pnpm test:fas", "pnpm test")).toBe(false);
    expect(coveredBy(d, "pnpm test:fast", "pnpm test:fast")).toBe(true);
  });

  it("cover AC-4: a chain with ';' or '|' or '&', a missing script or a missing package.json gives no cover", () => {
    const d = make({ a: "pnpm test:fast; pnpm test:slow", b: "pnpm test:fast | tee x", c: "pnpm test:fast & pnpm x", d: "pnpm test:fast || true" });
    for (const s of ["a", "b", "c", "d", "none"]) expect(coveredBy(d, "pnpm test:fast", `pnpm ${s}`)).toBe(false);
    expect(coveredBy(join(d, "missing"), "pnpm test:fast", "pnpm a")).toBe(false);
    expect(coveredBy(d, "", "pnpm a")).toBe(false);
  });
});

describe("ranGreen with a covering command", () => {
  it("cover AC-3: a green of the covering command is a green of the command asked for, only with projectDir", () => {
    const d = mkdtempSync(join(tmpdir(), "cover-"));
    try {
      pkg(d, { test: "pnpm test:fast && pnpm test:slow" });
      const run = { greenRuns: [{ tree: "t1", cmd: "pnpm test" }] } as unknown as RunFile;
      expect(ranGreen(run, "t1", "pnpm test:fast", d)).toBe(true);
      expect(ranGreen(run, "t1", "pnpm test:fast")).toBe(false);
      expect(ranGreen(run, "t2", "pnpm test:fast", d)).toBe(false);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});

/** A story repo whose commands.full is `pnpm run all`, a script that runs commands.test and then another stub. */
function project(script: string): Repo {
  const r = repo({ test: TEST_CMD, run: { allowedCommands: LIST } });
  // test.sh logs the HEAD tree it ran on, so a test counts the runs on the tree gate:measure measured.
  write(r.dir, ".git/test.sh", `echo "test $(git rev-parse 'HEAD^{tree}')" >> ${LOG}\nexit 0\n`);
  write(r.dir, ".git/full.sh", `echo full >> ${LOG}\nexit 0\n`);
  pkg(r.dir, { all: script });
  patchGates(r.dir, { commands: { test: TEST_CMD, lint: "", full: FULL_CMD } });
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: cover");
  return r;
}

const logged = (r: Repo): string[] => {
  const f = join(r.dir, LOG);
  return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n") : [];
};

const COVERS = "bash .git/test.sh && bash .git/full.sh";
const skipLine = (id: string): string => `base-check: skipped; it reuses the green run of commands.test on this tree from run ${id}`;

/** The fake claude calls of the story run; the fake counts calls across runs, so a later run's script starts with them. */
const STORY_CALLS = (): Json[] => [scout(), clarify(), spec(), plan(), ...twoTasksDone()];

/** A story run up to its gate:measure (exit 3 there). */
async function storyMeasure(r: Repo): Promise<void> {
  await toPlanApprove(r, [plan(), ...twoTasksDone()]);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
}

/** Saves `first` as the story run, cancels it (that frees the lock), then starts a task run on the same HEAD tree. */
async function secondRun(r: Repo, first: RunFile): Promise<void> {
  writeRun(r.dir, first);
  expect(await cancelRun({ ...r.opts() }), text(r)).toBe(0);
  r.script([...STORY_CALLS(), impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
  r.out.length = 0;
  expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
}

describe("story gate:measure with commands.full covering commands.test", () => {
  it("cover AC-2: one command runs, commands.test runs once inside it, both greens are recorded, the card line says covered", async () => {
    const r = project(COVERS);
    await storyMeasure(r);
    const tree = headTree(r.dir) ?? "";
    // On the measured tree: commands.test ran exactly once, inside commands.full (test.sh, then full.sh), not on its own.
    const onTree = logged(r).filter((l) => l === `test ${tree}` || l === "full");
    expect(onTree).toEqual([`test ${tree}`, "full"]);
    const run = r.run();
    expect(ranGreen(run, tree, TEST_CMD)).toBe(true);
    expect(ranGreen(run, tree, FULL_CMD)).toBe(true);
    const tests = run.measures?.results.find((m) => m.name === "tests");
    expect(tests?.coveredBy).toBe(FULL_CMD);
    expect(run.card?.facts.join("\n")).toContain(`Full tests: ${TEST_CMD} → 0 green, covered by commands.full (${FULL_CMD})`);
  });

  it("cover AC-3: a later run's base-check on the same HEAD tree is skipped after the covered measure", async () => {
    const r = project(COVERS);
    await storyMeasure(r);
    const first = r.run();
    await secondRun(r, first);
    expect(r.out, text(r)).toContain(skipLine(first.id));
  });

  it("cover AC-3: base-check is skipped when only the covering commands.full is green on the tree (the cover lookup)", async () => {
    const r = project(COVERS);
    await storyMeasure(r);
    const run = r.run();
    const tree = headTree(r.dir) ?? "";
    // Only the green of commands.full is kept: the skip can come only from earlierGreenRun's cover lookup.
    const first: RunFile = { ...run, greenRuns: [{ tree, cmd: FULL_CMD }] };
    expect(ranGreen(first, tree, TEST_CMD)).toBe(false);
    await secondRun(r, first);
    expect(r.out, text(r)).toContain(skipLine(first.id));
  });

  it("cover AC-3: base-check runs when only the covering commands.full is green but its script gives no cover", async () => {
    const r = project("bash .git/test.sh; bash .git/full.sh");
    await storyMeasure(r);
    const run = r.run();
    const first: RunFile = { ...run, greenRuns: [{ tree: headTree(r.dir) ?? "", cmd: FULL_CMD }] };
    await secondRun(r, first);
    expect(r.out.some((l) => l.startsWith("base-check: skipped;")), text(r)).toBe(false);
  });

  it("cover AC-4: a full script that is a shell chain with ';' gives no cover; both run", async () => {
    const r = project("bash .git/test.sh; bash .git/full.sh");
    await toPlanApprove(r, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const tests = r.run().measures?.results.find((m) => m.name === "tests");
    expect(tests?.coveredBy).toBeUndefined();
    expect(r.run().measures?.results.map((m) => m.name)).toEqual(["tests", "full", "health", "trace"]);
  });
});

describe("task gate:measure with a covering commands.full", () => {
  it("cover AC-5: task mode runs commands.test on its own and has no full measurement", async () => {
    const r = project(COVERS);
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const results = r.run().measures?.results ?? [];
    expect(results.map((m) => m.name)).toEqual(["tests", "health"]);
    expect(results.find((m) => m.name === "tests")?.coveredBy).toBeUndefined();
    // commands.test ran on its own (base-check, then the task check); commands.full never ran.
    expect(logged(r)).not.toContain("full");
    expect(logged(r).some((l) => l.startsWith("test "))).toBe(true);
  });
});
