import { afterAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { cleanupProjects, deployHarness, git, patchGates, runHook, write } from "./fixture.js";

afterAll(cleanupProjects);

const lines = (n: number) => Array.from({ length: n }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";

/** main has a legacy 900-line file and one dependency; work happens on an A0 branch. */
function repo(): string {
  const dir = deployHarness();
  git(dir, "init", "-q", "-b", "main");
  write(dir, "src/legacy.ts", lines(900));
  write(dir, "package.json", JSON.stringify({ dependencies: { zod: "3" } }));
  write(dir, "docs/specs/A0/SPEC.md", "- **AC-1:** THE SYSTEM SHALL exist.\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  git(dir, "checkout", "-q", "-b", "A0-work");
  return dir;
}

const health = (dir: string, ...args: string[]) => {
  const r = spawnSync(join(dir, ".claude/bin/health"), args, { cwd: dir, encoding: "utf-8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

describe("health", () => {
  it("measures only what the branch changed — old debt does not block new work", () => {
    const dir = repo();
    write(dir, "src/new.ts", lines(40));
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/maxFileLines\s+40\s+limit 400\s+ok\s+src\/new\.ts/);
  });

  it("breaks the file-size SLO when a changed file grows past the limit", () => {
    const dir = repo();
    write(dir, "src/big.ts", lines(450));
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "big");
    const r = health(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/maxFileLines\s+450\s+limit 400\s+BROKEN/);
    expect(r.out).toContain("over limit: src/big.ts base new now 450 limit 400 broken");
    expect(r.out).toContain("ADR");
  });

  it("Q1 AC-3: data and Markdown files are not counted for maxFileLines", () => {
    const dir = repo();
    write(dir, "evals/results/run.json", Array.from({ length: 500 }, (_, i) => `{"a": ${i}}`).join("\n") + "\n");
    write(dir, "notes.md", "line\n".repeat(500));
    write(dir, "src/small.ts", lines(10));
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/maxFileLines\s+10\s+limit 400\s+ok\s+src\/small\.ts/);
    expect(r.out).not.toContain("run.json");
  });

  const series = (dir: string) =>
    readFileSync(join(dir, ".claude/tmp/health.jsonl"), "utf-8").trim().split("\n").map((l) => JSON.parse(l));

  it("measure2 AC-11 (new): a new file over the limit is broken, exit 1", () => {
    const dir = repo();
    write(dir, "src/big.ts", lines(450));
    const r = health(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/maxFileLines\s+450\s+limit 400\s+BROKEN/);
    expect(r.out).toContain("over limit: src/big.ts base new now 450 limit 400 broken");
  });

  it("measure2 AC-11 (old debt): a legacy file edited without growth is old debt, exit 0", () => {
    const dir = repo();
    write(dir, "src/legacy.ts", lines(900).replace("v0 = 0", "v0 = 100"));
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "edit");
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/maxFileLines\s+0\s+limit 400\s+ok/);
    expect(r.out).toMatch(/oldDebt\s+1\s+limit —\s+report\s+src\/legacy\.ts/);
    expect(r.out).toContain("over limit: src/legacy.ts base 900 now 900 limit 400 old debt");
  });

  it("measure2 AC-11 (grown): a legacy file that grew is broken, exit 1", () => {
    const dir = repo();
    write(dir, "src/legacy.ts", lines(910));
    const r = health(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/maxFileLines\s+910\s+limit 400\s+BROKEN/);
    expect(r.out).toContain("over limit: src/legacy.ts base 900 now 910 limit 400 broken");
    expect(r.out).toMatch(/oldDebt\s+0\s/);
  });

  it("measure2 AC-11 (D1): a file under the limit on the merge-base and over it now is broken", () => {
    const dir = deployHarness();
    git(dir, "init", "-q", "-b", "main");
    write(dir, "src/mid.ts", lines(300));
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "base");
    git(dir, "checkout", "-q", "-b", "A0-work");
    write(dir, "src/mid.ts", lines(450));
    const r = health(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain("over limit: src/mid.ts base 300 now 450 limit 400 broken");
  });

  it("measure2 AC-11 (unchanged): a file the branch did not change is not measured", () => {
    const dir = repo();
    write(dir, "src/a.ts", lines(5));
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("over limit:");
    expect(r.out).not.toContain("legacy.ts");
  });

  it("measure2 AC-11 (null limit): no over limit lines and oldDebt 0", () => {
    const dir = repo();
    patchGates(dir, { slo: { maxFileLines: null, newDependencies: null } });
    write(dir, "src/big.ts", lines(450));
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("over limit:");
    expect(r.out).toMatch(/oldDebt\s+0\s/);
    const last = series(dir).pop();
    expect(last.overLimit).toEqual([]);
    expect(last.metrics.oldDebt).toBe(0);
  });

  it("measure2 AC-12 (committed rename): base is read at the old path", () => {
    const dir = deployHarness();
    git(dir, "init", "-q", "-b", "main");
    write(dir, "src/a.ts", lines(300));
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "base");
    git(dir, "checkout", "-q", "-b", "A0-work");
    git(dir, "mv", "src/a.ts", "src/b.ts");
    write(dir, "src/b.ts", lines(420));
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "rename");
    const r = health(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain("over limit: src/b.ts base 300 (src/a.ts) now 420 limit 400 broken");
  });

  it("measure2 AC-12 (staged rename): a renamed legacy file without growth is old debt", () => {
    const dir = repo();
    git(dir, "mv", "src/legacy.ts", "src/moved.ts");
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toContain("over limit: src/moved.ts base 900 (src/legacy.ts) now 900 limit 400 old debt");
  });

  it("measure2 AC-12 (untracked copy): a copy of a long file counts as new", () => {
    const dir = repo();
    write(dir, "src/copy.ts", lines(900));
    const r = health(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain("over limit: src/copy.ts base new now 900 limit 400 broken");
  });

  it("measure2 AC-13: each health.jsonl line adds sha, run, overLimit and metrics.oldDebt", () => {
    const dir = repo();
    write(dir, "src/big.ts", lines(450));
    write(dir, "src/legacy.ts", lines(900).replace("v0 = 0", "v0 = 100"));
    const r = spawnSync(join(dir, ".claude/bin/health"), [], {
      cwd: dir,
      encoding: "utf-8",
      env: { ...process.env, AGENT_STACK_RUN: "r-test" },
    });
    expect(r.status).toBe(1);
    const sha = git(dir, "rev-parse", "HEAD").trim();
    const last = series(dir).pop();
    expect(last.sha).toBe(sha);
    expect(last.run).toBe("r-test");
    expect(last.metrics.oldDebt).toBe(1);
    expect(last.overLimit).toEqual([
      { file: "src/big.ts", base: null, now: 450, status: "broken" },
      { file: "src/legacy.ts", base: 900, now: 900, status: "oldDebt" },
    ]);
  });

  it("measure2 AC-13 (no commit, no run): sha and run are null", () => {
    const dir = deployHarness();
    git(dir, "init", "-q", "-b", "main");
    write(dir, "src/a.ts", lines(5));
    const env = { ...process.env };
    delete env.AGENT_STACK_RUN;
    spawnSync(join(dir, ".claude/bin/health"), [], { cwd: dir, encoding: "utf-8", env });
    const last = series(dir).pop();
    expect(last.sha).toBeNull();
    expect(last.run).toBeNull();
  });

  it("reports new dependencies, and blocks them once the human sets a limit", () => {
    const dir = repo();
    write(dir, "package.json", JSON.stringify({ dependencies: { zod: "3", lodash: "4" }, devDependencies: { vitest: "3" } }));
    let r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/newDependencies\s+2\s+limit —\s+report\s+lodash vitest/);
    patchGates(dir, { slo: { maxFileLines: 400, newDependencies: 0 } });
    r = health(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain("SLO broken: newDependencies");
  });

  it("measure2 AC-14 (argument): health with an argument, --quick too, exits 2 with one stderr line and no health.jsonl line", () => {
    const dir = repo();
    write(dir, "src/a.ts", lines(5));
    for (const arg of ["--quick", "foo"]) {
      const r = spawnSync(join(dir, ".claude/bin/health"), [arg], { cwd: dir, encoding: "utf-8" });
      expect(r.status).toBe(2);
      expect(r.stderr.trim().split("\n")).toHaveLength(1);
      expect(existsSync(join(dir, ".claude/tmp/health.jsonl"))).toBe(false);
    }
  });

  it("measure2 AC-14 (no git): outside a git repository exits 2 and appends no line", () => {
    const dir = deployHarness();
    const r = spawnSync(join(dir, ".claude/bin/health"), [], { cwd: dir, encoding: "utf-8" });
    expect(r.status).toBe(2);
    expect(r.stderr.trim().split("\n")).toHaveLength(1);
    expect(existsSync(join(dir, ".claude/tmp/health.jsonl"))).toBe(false);
  });

  it("measure2 AC-14 (merge-base): base_ref without a merge-base with HEAD exits 2 and appends no line", () => {
    const dir = repo();
    git(dir, "checkout", "-q", "--orphan", "unrelated");
    write(dir, "other.txt", "x\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "unrelated");
    const r = spawnSync(join(dir, ".claude/bin/health"), [], { cwd: dir, encoding: "utf-8" });
    expect(r.status).toBe(2);
    expect(r.stderr.trim().split("\n")).toHaveLength(1);
    expect(existsSync(join(dir, ".claude/tmp/health.jsonl"))).toBe(false);
  });

  it("runs project metric commands on the changed files", () => {
    const dir = repo();
    patchGates(dir, {
      health: [{ name: "todos", command: "cat {files} | grep -c TODO || true", max: 0 }],
    });
    write(dir, "src/a.ts", "// TODO one\n// TODO two\n");
    write(dir, "src/a.test.ts", "// TODO in a test file is not measured\n");
    const r = health(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/todos\s+2\s+limit 0\s+BROKEN/);
  });

  it("says n/a instead of failing when a metric command breaks", () => {
    const dir = repo();
    patchGates(dir, { health: [{ name: "complexity", command: "no-such-tool {files}", max: 0 }] });
    write(dir, "src/a.ts", "x\n");
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/complexity\s+n\/a/);
  });

  it("appends every run to the health time series", () => {
    const dir = repo();
    write(dir, "src/a.ts", lines(10));
    health(dir);
    health(dir);
    const series = readFileSync(join(dir, ".claude/tmp/health.jsonl"), "utf-8").trim().split("\n").map((l) => JSON.parse(l));
    expect(series).toHaveLength(2);
    expect(series[0]).toMatchObject({ branch: "A0-work", stage: "A0", metrics: { maxFileLines: 10, oldDebt: 0 }, broken: [], overLimit: [] });
    expect(series[0]).toHaveProperty("sha");
    expect(series[0]).toHaveProperty("run");
  });

  it("has no misplacedDocs row with the default gates", () => {
    const dir = repo();
    write(dir, "apps/web/notes.md", "# notes\n");
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("misplacedDocs");
  });

  it("reports changed Markdown outside docsLayout, never breaks", () => {
    const dir = repo();
    patchGates(dir, { docsLayout: ["docs/*", "apps/*/README.md"] });
    write(dir, "apps/web/notes.md", "# notes\n");
    write(dir, "apps/web/README.md", "# web\n");
    write(dir, "docs/x.md", "# x\n");
    write(dir, "NOTES.md", "# root\n");
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/misplacedDocs\s+1\s+limit —\s+report\s+"apps\/web\/notes\.md"/);
    expect(r.out).toContain("docsLayout");
    expect(r.out).not.toContain("apps/web/README.md");
    expect(r.out).not.toContain("docs/x.md");
    expect(r.out).not.toContain("NOTES.md");
  });

  it("counts a misplaced file with spaces or Cyrillic in its name once", () => {
    const dir = repo();
    patchGates(dir, { docsLayout: ["docs/*"] });
    write(dir, "notes dir/a b.md", "# a\n");
    write(dir, "заметки/план.md", "# план\n");
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/misplacedDocs\s+2\s/);
    expect(r.out).toContain('"notes dir/a b.md"');
    expect(r.out).toContain('"заметки/план.md"');
  });

  it("does not report a misplaced Markdown file the branch did not change", () => {
    const dir = deployHarness();
    git(dir, "init", "-q", "-b", "main");
    write(dir, "apps/web/old-notes.md", "# old\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "base");
    git(dir, "checkout", "-q", "-b", "A0-work");
    patchGates(dir, { docsLayout: ["docs/*", "apps/*/README.md"] });
    write(dir, "src/a.ts", lines(5));
    const r = health(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/misplacedDocs\s+0/);
    expect(r.out).not.toContain("old-notes.md");
  });
});
