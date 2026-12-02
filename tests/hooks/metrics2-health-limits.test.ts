import { afterAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { cleanupProjects, deployHarness, git, patchGates, write } from "./fixture.js";

afterAll(cleanupProjects);

function repo(): string {
  const dir = deployHarness();
  git(dir, "init", "-q", "-b", "main");
  write(dir, "package.json", JSON.stringify({ dependencies: { zod: "3" } }));
  write(dir, "docs/specs/A0/SPEC.md", "- **AC-1:** THE SYSTEM SHALL exist.\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  git(dir, "checkout", "-q", "-b", "A0-work");
  return dir;
}

function lastLine(dir: string): { metrics: Record<string, unknown>; limits: Record<string, unknown> } {
  spawnSync(join(dir, ".claude/bin/health"), [], { cwd: dir, encoding: "utf-8" });
  const all = readFileSync(join(dir, ".claude/tmp/health.jsonl"), "utf-8").trim().split("\n");
  return JSON.parse(all[all.length - 1]);
}

describe("health limits", () => {
  it("metrics2 AC-8: limits has the same keys as metrics; a max gives a number, none gives null", () => {
    const dir = repo();
    patchGates(dir, { docsLayout: ["docs/*"] });
    write(dir, "src/new.ts", "export const a = 1;\n");
    const line = lastLine(dir);
    expect(Object.keys(line.limits).sort()).toEqual(Object.keys(line.metrics).sort());
    expect(Object.keys(line.metrics)).toContain("misplacedDocs");
    expect(typeof line.limits.maxFileLines).toBe("number");
    expect(line.limits.oldDebt).toBeNull();
    expect(line.limits.misplacedDocs).toBeNull();
  });

  it("metrics2 AC-8: a project metric with a max gets that number; one without gets null", () => {
    const dir = repo();
    patchGates(dir, {
      health: [
        { name: "withMax", command: "echo 1", max: 5 },
        { name: "noMax", command: "echo 1" },
      ],
    });
    write(dir, "src/new.ts", "export const a = 1;\n");
    const line = lastLine(dir);
    expect(line.limits.withMax).toBe(5);
    expect(line.limits.noMax).toBeNull();
    expect(Object.keys(line.limits).sort()).toEqual(Object.keys(line.metrics).sort());
  });
});
