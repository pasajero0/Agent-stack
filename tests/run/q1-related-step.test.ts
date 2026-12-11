/**
 * Q1: commands.related is its own step, `related:<task>`, after the review and right before the commit. An attempt
 * the review rejects runs no related check; no change is committed without a green one.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { transition } from "../../src/run/core/rules/transitions.js";
import { DESC, impl, makeFakeExecutable, quickRepo, repo, review, sh, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const LOG = ".git/checks.log";
const TEST = "bash .git/test.sh";
const RELATED = "bash .git/rel.sh './tests/a.test.ts'";
const LINT = "bash .git/lint.sh";
const LIST = ["true", TEST, "bash .git/rel.sh", LINT, ".claude/bin/health", ".claude/bin/trace"];

/** Stubs that log their name; the related command is red while .git/red-related exists. */
function stubbed(make: typeof repo = repo): Repo {
  const commands = { test: TEST, lint: LINT, related: "bash .git/rel.sh {files}" };
  const r = make({ test: TEST, lint: LINT, run: { allowedCommands: LIST }, extra: { testGlobs: ["tests/*.test.ts"], commands } });
  write(r.dir, ".git/test.sh", `echo test >> ${LOG}\n`);
  write(r.dir, ".git/rel.sh", `echo related >> ${LOG}\nif [ -f .git/red-related ]; then echo related-boom; exit 1; fi\n`);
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
const relatedRuns = (r: Repo): number => log(r).filter((l) => l === "related").length;
const steps = (r: Repo): string[] => r.run().steps.map((s) => s.step).filter((s) => s.endsWith(":task-1"));
const A = { "src/a.ts": "export {};\n" };
const B = { "src/a.ts": "export const a = 1;\n" };

describe("Q1: the related check is its own step after the review", () => {
  it("Q1: an attempt the review rejects runs no related check; the passed one runs it once before the commit", async () => {
    const r = stubbed();
    r.script([impl({ writes: A }), review({ quality: "fail" }), impl({ model: "opus", writes: B }), review()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(steps(r)).toEqual([
      "implement:task-1",
      "checks:task-1",
      "review:task-1",
      "implement:task-1",
      "checks:task-1",
      "review:task-1",
      "related:task-1",
      "commit:task-1",
    ]);
    // base-check, two attempts' checks, then the one related run.
    expect(log(r).slice(0, 6), text(r)).toEqual(["test", "test", "lint", "test", "lint", "related"]);
    expect(relatedRuns(r)).toBe(1);
    expect(r.run().tasks[0]?.checks.map((c) => c.cmd)).toEqual([TEST, LINT, RELATED]);
    const progress = readFileSync(join(r.dir, ".claude", "tmp", "runs", r.run().id, "progress.log"), "utf8");
    expect(progress).toContain("\trelated:task-1\tstep related:task-1");
    expect(progress).toContain(`\trelated:task-1\tcheck · ${RELATED}`);
    expect(text(r)).toMatch(/by step: .*related \d+:\d\d/);
  });

  it("Q1: a skipped review runs related once before the commit", async () => {
    const r = stubbed(quickRepo);
    r.script([impl({ writes: A })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(steps(r)).toEqual(["implement:task-1", "checks:task-1", "related:task-1", "commit:task-1"]);
    expect(relatedRuns(r)).toBe(1);
  });

  it("Q1: a red related check fails the attempt with its feedback; the next attempt goes through every step again", async () => {
    const r = stubbed();
    r.script([
      impl({ writes: { ...A, ".git/red-related": "" } }),
      review(),
      impl({ model: "opus", writes: B, deletes: [".git/red-related"] }),
      review(),
    ]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const attempt = ["implement:task-1", "checks:task-1", "review:task-1", "related:task-1"];
    expect(steps(r)).toEqual([...attempt, ...attempt, "commit:task-1"]);
    expect(r.run().tasks[0]?.attempts).toBe(2);
    expect(r.logged()[3]?.prompt).toContain(`Check failed: \`${RELATED}\` exited 1.`);
    expect(r.logged()[3]?.prompt).toContain("related-boom");
  });

  it("Q1: a related check red on every attempt commits nothing", async () => {
    const r = stubbed();
    r.script([impl({ writes: { ...A, ".git/red-related": "" } }), review(), impl({ model: "opus", writes: B }), review()]);
    const base = sh(r.dir, "rev-parse", "HEAD");
    expect(await startRun({ ...r.opts({ gate: ["c"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.run().next).toBe("gate:limit");
    expect(r.run().tasks[0]?.commit).toBeNull();
    // taskplan1 AC-6: the brief commit is the only commit above the base.
    expect(sh(r.dir, "rev-parse", "HEAD~1")).toBe(base);
    expect(steps(r)).not.toContain("commit:task-1");
  });

  it("Q1: after v at gate:limit a red related check stops there again, with no attempt counted", async () => {
    const r = stubbed();
    r.script([impl({ writes: { ...A, ".git/red-related": "" } }), review(), impl({ model: "opus", writes: B }), review(), review()]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(r.run().limitReason).toBe("attempts");
    expect(await resumeRun({ ...r.opts({ gate: ["v"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:limit");
    expect(r.run().limitReason).toBe("attempts");
    expect(r.run().tasks[0]?.attempts).toBe(2);
    expect(r.run().handFix).toBeUndefined();
    expect(r.run().tasks[0]?.commit).toBeNull();
  });

  it("Q1: a review that rejects a v hand fix counts the attempt, and the next implement ends the hand fix", async () => {
    const r = stubbed();
    r.script([
      impl({ status: "BLOCKED" }),
      review({ quality: "fail" }),
      impl({ model: "opus", writes: { ...B, ".git/red-related": "" } }),
      review(),
    ]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ limitReason: "blocked", tasks: [{ attempts: 1 }] });
    write(r.dir, "src/a.ts", "export {};\n");
    expect(await resumeRun({ ...r.opts({ gate: ["v"] }) }), text(r)).toBe(3);
    expect(steps(r).slice(1)).toEqual(["checks:task-1", "review:task-1", "implement:task-1", "checks:task-1", "review:task-1", "related:task-1"]);
    expect(r.run().tasks[0]?.attempts).toBe(2);
    expect(r.run().handFix).toBeUndefined();
    // With the hand fix still open, the red related check would stop as "blocked" again, not as a failed attempt.
    expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "attempts" });
  });

  it("Q1: the table sends checks and a passed review to the related step, and a green one to the commit", () => {
    const next = (from: `${"checks" | "review" | "related"}:task-1`, type: "related" | "commit") => transition(from, { type }, null).next;
    expect(next("checks:task-1", "related")).toBe("related:task-1");
    expect(next("review:task-1", "related")).toBe("related:task-1");
    expect(next("related:task-1", "commit")).toBe("commit:task-1");
    expect(transition("related:task-1", { type: "retry" }, null).next).toBe("implement:task-1");
  });
});
