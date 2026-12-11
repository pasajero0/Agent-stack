/**
 * taskplan1: a refused brief commit, and the resume of a task run at the plan step.
 * Spec: docs/specs/taskplan1/SPEC.md, AC-8, AC-13. The tests drive the step through startRun and resumeRun.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { writeRun } from "../../src/run/core/run-file/store.js";
import { renderBrief } from "../../src/run/core/rules/brief.js";
import type { Brief } from "../../src/run/core/rules/schemas.js";
import { BRANCH, DESC, impl, makeFakeExecutable, quickRepo, sh, text, type Json, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const goodBrief = (o: Partial<Brief> = {}): Brief => ({
  goal: "Fix the README line",
  tier: "S",
  complexity: "low",
  files: ["README.md"],
  newThings: [],
  verify: "true",
  ...o,
});

const plan = (brief: unknown): Json => ({
  expectRole: "plan",
  output: { summary: "the task brief", tasks: [], needsHumanDecision: [], brief },
});

const fixReadme = (): Json => impl({ writes: { "README.md": "# demo\nfixed\n" } });
const briefPath = (r: Repo): string => `docs/tasks/${r.run().id}.md`;
const planCalls = (r: Repo): number => r.logged().filter((c) => /^# Role: plan\b/.test(c.prompt)).length;
const HOOK = ".git/hooks/pre-commit";

/** A pre-commit hook that refuses every commit. */
function refuseCommits(r: Repo): void {
  write(r.dir, HOOK, "#!/bin/sh\necho 'the hook says no'\nexit 1\n");
  chmodSync(join(r.dir, HOOK), 0o755);
}

/**
 * Starts a task run whose brief commit the hook refuses; the run stops at plan with the brief file on disk (AC-8).
 * The fake answers by the whole script, so `later` holds the plan responses of the resume.
 */
async function stopAtRefusedCommit(r: Repo, later: Json[] = []): Promise<string> {
  refuseCommits(r);
  r.script([plan(goodBrief()), ...later, fixReadme()]);
  expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(1);
  rmSync(join(r.dir, HOOK));
  return sh(r.dir, "rev-parse", "HEAD");
}

describe("taskplan1: a refused brief commit", () => {
  it("taskplan1 AC-8: a hook refuses the brief commit: HEAD and the index back, the file kept, the run at plan with no briefCommit", async () => {
    const r = quickRepo();
    const head = sh(r.dir, "rev-parse", "HEAD");
    refuseCommits(r);
    r.script([plan(goodBrief()), fixReadme()]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(1);
    const run = r.run();
    expect(run.status).toBe("running");
    expect(run.next).toBe("plan");
    expect(run.briefCommit).toBeUndefined();
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    expect(sh(r.dir, "diff", "--cached", "--name-only")).toBe("");
    const path = briefPath(r);
    expect(readFileSync(join(r.dir, path), "utf8")).toBe(renderBrief(run.id, goodBrief()));
    expect(sh(r.dir, "status", "--porcelain", "--untracked-files=all", "--", ".", ":!.claude/tmp")).toBe(`?? ${path}`);
    const out = text(r);
    expect(out).toContain("the hook says no");
    expect(out).toContain(`--resume ${run.id}`);
  });
});

describe("taskplan1: the resume at the plan step", () => {
  it("taskplan1 AC-13: a valid uncommitted brief file is kept and committed, with no new plan call", async () => {
    const r = quickRepo();
    const head = await stopAtRefusedCommit(r);
    const id = r.run().id;
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    const run = r.run();
    expect(planCalls(r)).toBe(1);
    expect(sh(r.dir, "log", "--format=%s", `${head}..${BRANCH}`).split("\n")).toEqual(["fix(task): fix the README line", `docs(task): plan for ${id}`]);
    expect(run.briefCommit).toBe(sh(r.dir, "rev-parse", `${BRANCH}~1`));
    expect(sh(r.dir, "show", `${run.briefCommit ?? ""}:${briefPath(r)}`)).toBe(renderBrief(id, goodBrief()).trimEnd());
    expect(run.steps.map((s) => s.step)).toContain("implement:task-1");
  });

  it("taskplan1 AC-13: an invalid brief file is deleted and the plan role is called again", async () => {
    const r = quickRepo();
    const second = goodBrief({ goal: "Fix the README line again" });
    const head = await stopAtRefusedCommit(r, [plan(second)]);
    const id = r.run().id;
    write(r.dir, briefPath(r), "# Task brief someone-else\n\nnot a brief\n");
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(planCalls(r)).toBe(2);
    const run = r.run();
    expect(sh(r.dir, "show", `${run.briefCommit ?? ""}:${briefPath(r)}`)).toBe(renderBrief(id, second).trimEnd());
    expect(sh(r.dir, "rev-list", "--count", `${head}..${BRANCH}`)).toBe("2");
  });

  it("taskplan1 AC-13: no brief file and no brief commit: the plan role is called as on a first start", async () => {
    const r = quickRepo();
    // Two briefs that fail the checks stop the run at plan with nothing written.
    r.script([plan(goodBrief({ files: [] })), plan(goodBrief({ files: ["/etc/passwd"] })), plan(goodBrief()), fixReadme()]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(1);
    expect(r.run().next).toBe("plan");
    expect(existsSync(join(r.dir, briefPath(r)))).toBe(false);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(planCalls(r)).toBe(3);
    expect(r.run().briefCommit).toBe(sh(r.dir, "rev-parse", `${BRANCH}~1`));
  });

  it("taskplan1 AC-13: briefCommit unset and HEAD changes only the brief path with an equal blob: HEAD becomes briefCommit, no new commit", async () => {
    const r = quickRepo();
    const head = await stopAtRefusedCommit(r);
    const path = briefPath(r);
    // A subject the driver would not write: the driver must not search commit subjects.
    git(r.dir, "add", path);
    git(r.dir, "commit", "-q", "-m", "chore: something else");
    const briefSha = sh(r.dir, "rev-parse", "HEAD");
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    const run = r.run();
    expect(planCalls(r)).toBe(1);
    expect(run.briefCommit).toBe(briefSha);
    expect(sh(r.dir, "log", "--format=%s", `${head}..${BRANCH}`).split("\n")).toEqual(["fix(task): fix the README line", "chore: something else"]);
  });

  it("taskplan1 AC-13: briefCommit set and the file equal to its blob: no new commit, the run moves to implement", async () => {
    const r = quickRepo();
    const head = await stopAtRefusedCommit(r);
    git(r.dir, "add", briefPath(r));
    git(r.dir, "commit", "-q", "-m", `docs(task): plan for ${r.run().id}`);
    const briefSha = sh(r.dir, "rev-parse", "HEAD");
    writeRun(r.dir, { ...r.run(), briefCommit: briefSha });
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(planCalls(r)).toBe(1);
    expect(r.run().briefCommit).toBe(briefSha);
    expect(sh(r.dir, "rev-list", "--count", `${head}..${BRANCH}`)).toBe("2");
    expect(sh(r.dir, "rev-parse", `${BRANCH}~1`)).toBe(briefSha);
  });

  for (const how of ["edited", "deleted"] as const) {
    it(`taskplan1 AC-13: briefCommit set and the brief file ${how}: the file is restored from briefCommit, no plan call`, async () => {
      const r = quickRepo();
      const head = await stopAtRefusedCommit(r);
      const path = briefPath(r);
      git(r.dir, "add", path);
      git(r.dir, "commit", "-q", "-m", `docs(task): plan for ${r.run().id}`);
      const briefSha = sh(r.dir, "rev-parse", "HEAD");
      writeRun(r.dir, { ...r.run(), briefCommit: briefSha });
      if (how === "edited") write(r.dir, path, "edited by hand\n");
      else rmSync(join(r.dir, path));
      expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
      expect(planCalls(r)).toBe(1);
      expect(readFileSync(join(r.dir, path), "utf8")).toBe(renderBrief(r.run().id, goodBrief()));
      expect(sh(r.dir, "rev-list", "--count", `${head}..${BRANCH}`)).toBe("2");
      expect(sh(r.dir, "show", "--name-only", "--format=", BRANCH)).toBe("README.md");
    });
  }

  it("taskplan1 AC-13: at plan only the brief file may be dirty; any other dirty file stops the resume with the usual message", async () => {
    const r = quickRepo();
    const head = await stopAtRefusedCommit(r);
    write(r.dir, "notes.txt", "stray\n");
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) })).toBe(1);
    expect(text(r)).toContain("The tree is not clean");
    expect(text(r)).toContain("  notes.txt");
    expect(text(r)).not.toContain(`  ${briefPath(r)}`);
    expect(r.run().next).toBe("plan");
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    expect(existsSync(join(r.dir, briefPath(r)))).toBe(true);
  });

  it("taskplan1 AC-13: an invalid brief file is deleted; the fuse reached before the call goes to gate:limit with returnTo plan", async () => {
    const r = quickRepo({ run: { fuse: { calls: 1 } } });
    const head = await stopAtRefusedCommit(r);
    write(r.dir, briefPath(r), "not a brief\n");
    expect(await resumeRun({ ...r.opts() })).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("fuse");
    expect(run.returnTo).toBe("plan");
    expect(run.briefCommit).toBeUndefined();
    expect(planCalls(r)).toBe(1);
    expect(existsSync(join(r.dir, briefPath(r)))).toBe(false);
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
  });
});
