import { afterAll, describe, expect, it } from "vitest";
import { readFileSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { cleanupProjects, deployHarness, git, write } from "./fixture.js";

afterAll(cleanupProjects);

const REPO = resolve(__dirname, "../..");

function repo(files: Record<string, string>, withTs = true): string {
  const dir = deployHarness();
  git(dir, "init", "-q", "-b", "main");
  write(dir, ".gitignore", "node_modules\n");
  write(dir, "package.json", "{}");
  write(dir, "docs/specs/A0/SPEC.md", "- **AC-1:** THE SYSTEM SHALL exist.\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  git(dir, "checkout", "-q", "-b", "A0-work");
  if (withTs) symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
  for (const [p, body] of Object.entries(files)) write(dir, p, body);
  return dir;
}

const health = (dir: string) => {
  const r = spawnSync(join(dir, ".claude/bin/health"), [], { cwd: dir, encoding: "utf-8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

const CYCLE = {
  "src/a.ts": 'import { b } from "./b.js";\nexport const a = () => b;\n',
  "src/b.ts": 'import { a } from "./a.js";\nexport const b = () => a;\n',
};
const TYPE_CYCLE = {
  "src/a.ts": 'import type { B } from "./b.js";\nexport interface A { b: B }\n',
  "src/b.ts": 'import type { A } from "./a.js";\nexport interface B { a: A }\n',
};

describe("Q1 health: import cycles", () => {
  it("Q1 AC-6: a runtime import cycle breaks the importCycles measure, exit 1", () => {
    const r = health(repo(CYCLE));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/importCycles\s+1\s+limit 0\s+BROKEN\s+red: src\/a\.ts src\/b\.ts/);
    expect(r.out).toContain("SLO broken: importCycles");
  });

  it("Q1 AC-7: a type-only cycle is reported, not red, exit 0", () => {
    const r = health(repo(TYPE_CYCLE));
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/importCycles\s+0\s+limit 0\s+ok\s+type-only groups: 1/);
    expect(r.out).toContain("import cycle type-only: src/a.ts src/b.ts");
  });

  it("Q1 AC-8: the series line holds the importCycles number", () => {
    const dir = repo(CYCLE);
    health(dir);
    const last = readFileSync(join(dir, ".claude/tmp/health.jsonl"), "utf-8").trim().split("\n").pop() ?? "";
    expect(JSON.parse(last).metrics.importCycles).toBe(1);
  });

  it("Q1 AC-9: without the typescript package health prints no importCycles row", () => {
    const r = health(repo(CYCLE, false));
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("importCycles");
  });

  it("F2: a crash of the import cycle script means cannot run, exit 2, not 'no cycles'", () => {
    const dir = repo({ "src/a.ts": "export const a = 1;\n" });
    write(dir, ".claude/bin/import-cycles.mjs", 'throw new Error("boom");\n');
    const r = health(dir);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/importCycles\s+n\/a\s+limit 0\s+n\/a\s+import cycle check failed \(exit 1\)/);
    expect(r.out).toContain("health: import cycle check failed (exit 1)");
    const last = readFileSync(join(dir, ".claude/tmp/health.jsonl"), "utf-8").trim().split("\n").pop() ?? "";
    expect(JSON.parse(last).metrics.importCycles).toBeNull();
  });

  it("F2: an unknown non-zero exit of the import cycle script means cannot run, exit 2", () => {
    const dir = repo({ "src/a.ts": "export const a = 1;\n" });
    write(dir, ".claude/bin/import-cycles.mjs", "process.exit(5);\n");
    const r = health(dir);
    expect(r.code).toBe(2);
    expect(r.out).toContain("health: import cycle check failed (exit 5)");
  });
});
