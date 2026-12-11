import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { splitListed } from "../../src/run/blocks/check/frozen.js";
import { parseImplement } from "../../src/run/core/rules/schemas-parse.js";
import { DESC, impl, makeFakeExecutable, repo, review, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TWO = 'it("a", () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\n';
const ONE = 'it("a", () => {\n  expect(1).toBe(1);\n});\n';
// Built from parts: the cheat guard blocks the literal mark in a test file.
const MARK = ["it", "skip"].join(".");

function committed(r: ReturnType<typeof repo>, file: string, body: string): void {
  write(r.dir, file, body);
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", `test: ${file}`);
}

describe("Q1: listed changes to existing tests", () => {
  it("Q1: a weakened test the implementer lists does not stop; the review runs on a small task diff; gate:accept shows it", async () => {
    const r = repo();
    committed(r, "tests/readme.test.ts", TWO);
    // A small task diff skips the review; a listed change makes it run: the script has the review call.
    r.script([
      impl({
        writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": ONE },
        testChanges: [{ test: "tests/readme.test.ts:a", reason: "the task orders one assertion less" }],
      }),
      review(),
    ]);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("finished");
    expect(run.limitReason).toBeNull();
    expect(run.tasks[0]?.allowedChanges).toEqual([]);
    expect(run.tasks[0]?.listedChanges).toEqual(["tests/readme.test.ts:a — the task orders one assertion less"]);
    expect(r.logged().length).toBe(3);
    expect(r.logged()[2]?.prompt).toContain("- tests/readme.test.ts:a — the task orders one assertion less");
    expect(text(r)).toContain("test change listed: tests/readme.test.ts:a — the task orders one assertion less");
  });

  it("Q1: the same weakening without a listed change stops at gate:limit (tests-changed)", async () => {
    const r = repo();
    committed(r, "tests/readme.test.ts", TWO);
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": ONE } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(r.run().limitReason).toBe("tests-changed");
    expect(r.run().tasks[0]?.pendingChanges).toEqual(["tests/readme.test.ts: assertions 2 → 1"]);
  });

  it("Q1: a listed change for another file does not cover the weakened one", async () => {
    const r = repo();
    committed(r, "tests/readme.test.ts", TWO);
    r.script([
      impl({
        writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": ONE },
        testChanges: [{ test: "tests/other.test.ts:b", reason: "ordered" }],
      }),
    ]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(r.run().limitReason).toBe("tests-changed");
  });

  it("Q1: a skip mark still stops, also in a listed file", async () => {
    const r = repo();
    committed(r, "tests/readme.test.ts", TWO);
    r.script([
      impl({
        writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": TWO.replace('it("a"', `${MARK}("a"`) },
        testChanges: [{ test: "tests/readme.test.ts:a", reason: "ordered" }],
      }),
    ]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(r.run().limitReason).toBe("tests-changed");
    expect(r.run().tasks[0]?.pendingChanges.join("\n")).toContain("skip marks");
  });
});

describe("Q1: splitListed", () => {
  const listed = [{ test: "tests/a.test.ts:name", reason: "ordered" }];
  it("Q1: covers a deleted, replaced or weakened test of a listed file", () => {
    const changes = ["deleted test file tests/a.test.ts", "replaced test file tests/a.test.ts", "tests/a.test.ts: tests 3 → 2", "tests/a.test.ts: assertions 4 → 1"];
    expect(splitListed(changes, listed)).toEqual({ covered: changes, rest: [] });
  });
  it("Q1: never covers a skip mark, a check config or a manifest change", () => {
    const changes = ["tests/a.test.ts: skip marks 0 → 1", "changed check config vitest.config.ts (now abc1234)", "deleted script test in package.json"];
    expect(splitListed(changes, listed)).toEqual({ covered: [], rest: changes });
  });
  it("Q1: one listed test covers every weakening in its whole file; the review checks the file", () => {
    // The counts are per file, so a second test removed in the same file is covered too.
    const changes = ["tests/a.test.ts: tests 2 → 0", "tests/a.test.ts: assertions 2 → 0"];
    expect(splitListed(changes, [{ test: "tests/a.test.ts:x", reason: "ordered" }])).toEqual({ covered: changes, rest: [] });
  });
  it("Q1: a listed file path alone (no test name) covers too", () => {
    expect(splitListed(["deleted test file tests/a.test.ts"], [{ test: "tests/a.test.ts", reason: "r" }]).rest).toEqual([]);
  });
});

describe("Q1: the implement output schema", () => {
  const base = { status: "DONE", report: "r", commit: { type: "fix", subject: "s" }, needsHumanDecision: [] };
  it("Q1: testChanges is optional and parsed as {test, reason}", () => {
    expect(parseImplement(base)).toEqual(base);
    expect(parseImplement({ ...base, testChanges: [{ test: "a:b", reason: "why" }] })).toMatchObject({ testChanges: [{ test: "a:b", reason: "why" }] });
  });
  it("Q1: a listed change without its reason is a schema mismatch", () => {
    expect(typeof parseImplement({ ...base, testChanges: [{ test: "a:b", reason: "" }] })).toBe("string");
  });
});
