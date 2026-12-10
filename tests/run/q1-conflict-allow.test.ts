import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { limitAnswers } from "../../src/run/flows/gates/limit.js";
import { removedAcTitles } from "../../src/run/core/rules/listed-changes.js";
import type { Routing } from "../../src/run/core/types/types.js";
import { DESC, impl, makeFakeExecutable, repo, review, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const ROUTING: Routing = {
  S: { low: "sonnet·low", medium: "sonnet·medium", high: "opus·high" },
  M: { low: "sonnet·low", medium: "sonnet·medium", high: "opus·high" },
  L: { low: "sonnet·medium", medium: "opus·medium", high: "opus·high" },
  retry: "opus·high",
  risky: "opus·high",
  scout: "haiku·low",
};

const body = (title: string, asserts: number): string =>
  `it("${title}", () => {\n${Array.from({ length: asserts }, (_, i) => `  expect(${i}).toBe(${i});`).join("\n")}\n});\n`;

function setup(before: string, after: string, finishes: boolean) {
  const r = repo();
  write(r.dir, "tests/readme.test.ts", before);
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "test: readme");
  r.script([
    impl({
      writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": after },
      testChanges: [{ test: "tests/readme.test.ts:a", reason: "ordered" }],
    }),
    ...(finishes ? [review()] : []),
  ]);
  return r;
}

describe("Q1: the answer a at gate:limit test-conflict", () => {
  it("Q1: removedAcTitles ignores a line whose only change is its indentation", () => {
    const diff = ['-it("Q1 AC-3: a", () => {', '+  it("Q1 AC-3: a", () => {', '-  it("Q1 AC-4: b", () => {', '+it("Q1 AC-4: renamed", () => {'].join("\n");
    expect(removedAcTitles(diff)).toEqual(['it("Q1 AC-4: b", () => {']);
  });

  it("Q1: the card lists a when titles are listed, and not otherwise", () => {
    const scope = { mode: "task" as const, task: "T1", titles: true };
    expect(limitAnswers("test-conflict", ROUTING, scope).map((a) => a.key)).toEqual(["a", "r", "c"]);
    expect(limitAnswers("test-conflict", ROUTING).map((a) => a.key)).toEqual(["r", "c"]);
  });

  it("Q1: a with a reason allows the listed titles, records the reason, counts no attempt and runs the checks", async () => {
    const r = setup(body("Q1 AC-3: a", 2), body("Q1: a", 1), true);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(r.run().limitReason).toBe("test-conflict");
    expect(text(r)).toContain("allow (a) <text> — allow exactly the test titles listed above");
    const attempts = r.run().tasks[0]?.attempts;
    const code = await resumeRun({ ...r.opts({ gate: ["a the new spec replaces it", "a"] }) });
    expect(code, text(r)).toBe(0);
    const run = r.run();
    expect(run.tasks[0]?.attempts).toBe(attempts);
    expect(run.tasks[0]?.allowedChanges.join("\n")).toContain("Q1 AC-3: a");
    expect(run.gates.find((g) => g.gate === "gate:limit")).toMatchObject({ decision: "allow", comment: "the new spec replaces it", reason: "test-conflict" });
  });

  it("Q1: a without a reason is refused and asks again", async () => {
    const r = setup(body("Q1 AC-3: a", 2), body("Q1: a", 1), false);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    await resumeRun({ ...r.opts({ gate: ["a"] }) });
    expect(r.run().limitReason).toBe("test-conflict");
    expect(r.run().tasks[0]?.allowedChanges).toEqual([]);
  });

  it("Q1: an unknown answer under --answer prints the extra line and the card's words, and records nothing", async () => {
    const r = setup(body("Q1 AC-3: a", 2), body("Q1: a", 1), false);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(r.run().limitReason).toBe("test-conflict");
    const before = r.run();
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["x"] })).toBe(1);
    const out = text(r);
    expect(out).toContain("Answer allow (a) <reason>, retry (r) <text> or cancel (c).");
    expect(out).toContain("allow takes a reason after it: allow <reason>.");
    expect(out).toContain("The gate keeps waiting; nothing was applied.");
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.gates).toEqual(before.gates);
    expect(run.tasks[0]?.allowedChanges).toEqual([]);
  });

  it("Q1: after a pinned stop and r, an implementer TEST_CONFLICT card offers no a", async () => {
    const r = repo();
    write(r.dir, "tests/readme.test.ts", body("Q1 AC-3: a", 2));
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "test: readme");
    const conflict = { test: "tests/readme.test.ts:b", criterion: "AC-1", reason: "contradicts" };
    r.script([
      impl({ writes: { "tests/readme.test.ts": body("Q1: a", 1) }, testChanges: [{ test: "tests/readme.test.ts:a", reason: "ordered" }] }),
      impl({ status: "TEST_CONFLICT", conflict }),
    ]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(r.run().tasks[0]?.conflictChanges?.join("\n")).toContain("Q1 AC-3: a");
    expect(text(r)).toContain("allow (a) <text> — allow exactly the test titles listed above");
    await resumeRun({ ...r.opts({ gate: ["r try another way"] }) });
    const run = r.run();
    expect(run.limitReason).toBe("test-conflict");
    expect(run.tasks[0]?.conflictChanges).toBeUndefined();
    expect(limitAnswers("test-conflict", ROUTING, { mode: "task", task: "T1", titles: false }).map((a) => a.key)).toEqual(["r", "c"]);
    expect(run.tasks[0]?.allowedChanges).toEqual([]);
  });

  it("Q1: a title removed after the card stops again", async () => {
    const before = body("Q1 AC-3: a", 2) + body("Q1 AC-4: b", 2);
    const r = setup(before, body("Q1: a", 1) + body("Q1 AC-4: b", 2), false);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    writeFileSync(join(r.dir, "tests/readme.test.ts"), body("Q1: a", 1) + body("Q1: b", 2));
    await resumeRun({ ...r.opts({ gate: ["a the spec changed"] }) });
    const run = r.run();
    expect(run.limitReason).toBe("test-conflict");
    expect(run.tasks[0]?.lastFeedback).toContain("AC-4");
    expect(run.tasks[0]?.lastFeedback).not.toContain("AC-3");
  });
});
