/**
 * cycle1 (T5): the review rule, a pure decision on the task diff: skip the review or not, and its depth.
 * Spec: docs/specs/cycle1/SPEC.md, AC-4, AC-5, AC-7, AC-8, Contract (the never-skip list).
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  return { ...real, spawnSync: vi.fn(real.spawnSync) };
});

import { git, write } from "../hooks/fixture.js";
import { reviewPlan, type ReviewRuleConfig } from "../../src/run/flows/task-cycle/review-rule.js";

const VERIFY = "templates/claude/bin/verify";
const SPEC = "docs/specs/s1/SPEC.md";
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A temp repo with one commit: a README, the stage spec and an executable verify (mode 100755). Gives dir and base. */
function fresh(): { dir: string; base: string } {
  const dir = mkdtempSync(join(tmpdir(), "agent-stack-review-rule-"));
  dirs.push(dir);
  git(dir, "init", "-q");
  write(dir, "README.md", "# demo\n");
  write(dir, SPEC, "# spec\n");
  write(dir, VERIFY, "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(join(dir, VERIFY), 0o755);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: base");
  return { dir, base: git(dir, "rev-parse", "HEAD").trim() };
}

const lines = (n: number, tag = "line"): string => Array.from({ length: n }, (_, i) => `${tag} ${i}\n`).join("");

const cfg = (reviewSkip: ReviewRuleConfig["reviewSkip"], smallReviewLines = 120): ReviewRuleConfig => ({ reviewSkip, smallReviewLines });

const DOCS = cfg({ paths: ["docs/*"], maxLines: 40 });
const ALL = cfg({ paths: ["*"], maxLines: 500 });

describe("cycle1 AC-4: a safe diff skips the review", () => {
  it("cycle1 AC-4: docs/* with maxLines 40 and a 12-line docs/guide.md change skips; an empty diff is reviewed", () => {
    const a = fresh();
    write(a.dir, "docs/guide.md", lines(12));
    expect(reviewPlan(a.dir, a.base, DOCS, 0, SPEC).review).toBe(false);

    const b = fresh();
    expect(reviewPlan(b.dir, b.base, DOCS, 0, SPEC)).toEqual({ review: true, depth: "small" });
    expect(reviewPlan(b.dir, b.base, ALL, 0, SPEC).review).toBe(true);
  });

  it("cycle1 AC-4: the stage spec file is not a changed file", () => {
    const a = fresh();
    write(a.dir, "docs/guide.md", lines(2));
    write(a.dir, SPEC, "# spec\nedited\n");
    expect(reviewPlan(a.dir, a.base, cfg({ paths: ["docs/guide.md"], maxLines: 40 }), 0, SPEC).review).toBe(false);
  });

  it("cycle1 AC-4: the decision makes at most 6 git calls with 1 and with 20 changed files", () => {
    const spawn = vi.mocked(spawnSync);
    const gitCalls = (): number => spawn.mock.calls.filter((c) => c[0] === "git").length;
    for (const n of [1, 20]) {
      const a = fresh();
      for (let i = 0; i < n; i++) write(a.dir, `docs/f${i}.md`, lines(1));
      spawn.mockClear();
      expect(reviewPlan(a.dir, a.base, DOCS, 0, SPEC).review).toBe(false);
      expect(gitCalls()).toBeGreaterThan(0);
      expect(gitCalls()).toBeLessThanOrEqual(6);
    }
  });
});

describe("cycle1 AC-7: a never-skip file is reviewed", () => {
  it("cycle1 AC-7: paths [*] maxLines 500 and a 3-line change of an executable templates/claude/bin/verify (mode 100755) is reviewed; also .github/workflows/ci.yml, package.json, a *.sh file, a #! file, a check config, and a listed change", () => {
    const exec = fresh();
    write(exec.dir, VERIFY, "#!/usr/bin/env bash\necho hi\nexit 1\n");
    expect(reviewPlan(exec.dir, exec.base, ALL, 0, SPEC)).toEqual({ review: true, depth: "full" });

    const cases: Record<string, string> = {
      ".github/workflows/ci.yml": "on: push\n",
      "package.json": "{}\n",
      "src/run.sh": "echo hi\n",
      "src/tool": "#!/usr/bin/env node\nconsole.log(1)\n",
      "vitest.config.ts": "export default {}\n",
      "sub/Cargo.toml": "[package]\n",
      "tsconfig.build.json": "{}\n",
      "packages/a/tsconfig.json": "{}\n",
      ".claude/gates.json": "{}\n",
      ".claude/settings.json": "{}\n",
      ".claude/agents/implementer.md": "# agent\n",
    };
    for (const [path, body] of Object.entries(cases)) {
      const r = fresh();
      write(r.dir, path, body);
      expect(reviewPlan(r.dir, r.base, ALL, 0, SPEC), path).toEqual({ review: true, depth: "full" });
    }

    // An executable file the base did not have, or a mode the work tree changed: also never-skip.
    const fresh755 = fresh();
    write(fresh755.dir, "src/run", "echo hi\n");
    chmodSync(join(fresh755.dir, "src/run"), 0o755);
    expect(reviewPlan(fresh755.dir, fresh755.base, ALL, 0, SPEC).review).toBe(true);

    // Mode 100755 at the base only: no #!, no execute bit in the work tree now.
    const baseOnly = fresh();
    write(baseOnly.dir, "bin/run", "echo hi\n");
    chmodSync(join(baseOnly.dir, "bin/run"), 0o755);
    git(baseOnly.dir, "add", "-A");
    git(baseOnly.dir, "commit", "-q", "-m", "chore: run");
    const base = git(baseOnly.dir, "rev-parse", "HEAD").trim();
    write(baseOnly.dir, "bin/run", "echo bye\n");
    chmodSync(join(baseOnly.dir, "bin/run"), 0o644);
    expect(reviewPlan(baseOnly.dir, base, ALL, 0, SPEC)).toEqual({ review: true, depth: "full" });

    const listed = fresh();
    write(listed.dir, "docs/guide.md", lines(2));
    expect(reviewPlan(listed.dir, listed.base, DOCS, 1, SPEC)).toEqual({ review: true, depth: "small" });

    // The same plain file without a listed change skips: the cases above are reviewed for their kind only.
    const plain = fresh();
    write(plain.dir, "src/plain.ts", "export {}\n");
    expect(reviewPlan(plain.dir, plain.base, ALL, 0, SPEC).review).toBe(false);
  });
});

describe("cycle1 AC-8: a diff outside reviewSkip is reviewed", () => {
  it("cycle1 AC-8: lines above maxLines, or one file outside paths, is reviewed", () => {
    const big = fresh();
    write(big.dir, "docs/guide.md", lines(41));
    expect(reviewPlan(big.dir, big.base, DOCS, 0, SPEC).review).toBe(true);

    const edge = fresh();
    write(edge.dir, "docs/guide.md", lines(40));
    expect(reviewPlan(edge.dir, edge.base, DOCS, 0, SPEC).review).toBe(false);

    const outside = fresh();
    write(outside.dir, "docs/guide.md", lines(2));
    write(outside.dir, "src/a.ts", "export {}\n");
    expect(reviewPlan(outside.dir, outside.base, DOCS, 0, SPEC).review).toBe(true);
  });
});

describe("cycle1 AC-5: the review depth", () => {
  it("cycle1 AC-5: 200 lines in src/ full; 30 lines in src/ small; 3 lines in an executable file full", () => {
    const none = cfg(null);
    const big = fresh();
    write(big.dir, "src/a.ts", lines(200));
    expect(reviewPlan(big.dir, big.base, none, 0, SPEC)).toEqual({ review: true, depth: "full" });

    const small = fresh();
    write(small.dir, "src/a.ts", lines(30));
    expect(reviewPlan(small.dir, small.base, none, 0, SPEC)).toEqual({ review: true, depth: "small" });

    const exec = fresh();
    write(exec.dir, VERIFY, "#!/usr/bin/env bash\necho hi\nexit 1\n");
    expect(reviewPlan(exec.dir, exec.base, none, 0, SPEC)).toEqual({ review: true, depth: "full" });

    const edge = fresh();
    write(edge.dir, "src/a.ts", lines(120));
    expect(reviewPlan(edge.dir, edge.base, none, 0, SPEC).depth).toBe("small");
  });

  it("cycle1 AC-5: no reviewSkip reviews every diff, an empty one included", () => {
    const none = cfg(null);
    const empty = fresh();
    expect(reviewPlan(empty.dir, empty.base, none, 0, SPEC)).toEqual({ review: true, depth: "small" });

    const docs = fresh();
    write(docs.dir, "docs/guide.md", lines(1));
    expect(reviewPlan(docs.dir, docs.base, none, 0, SPEC).review).toBe(true);
  });
});
