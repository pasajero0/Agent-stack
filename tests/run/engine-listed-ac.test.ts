import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/engine/index.js";
import { removedAcTitles } from "../../src/run/listed-changes.js";
import { DESC, impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const body = (title: string, asserts: number): string =>
  `it("${title}", () => {\n${Array.from({ length: asserts }, (_, i) => `  expect(${i}).toBe(${i});`).join("\n")}\n});\n`;

async function runWith(before: string, after: string, listedTitle: string): Promise<ReturnType<ReturnType<typeof repo>["run"]>> {
  const r = repo();
  write(r.dir, "tests/readme.test.ts", before);
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "test: readme");
  r.script([
    impl({
      writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": after },
      testChanges: [{ test: `tests/readme.test.ts:${listedTitle}`, reason: "ordered" }],
    }),
  ]);
  const code = await startRun({ ...r.opts(), mode: "quick", description: DESC });
  const run = r.run();
  expect(typeof code, text(r)).toBe("number");
  return run;
}

describe("Q1: a changed test whose removed title names an acceptance criterion", () => {
  it("Q1: removedAcTitles finds an id like AC-3 in a removed title line, and nothing else", () => {
    const diff = ['--- a/t.test.ts', '+++ b/t.test.ts', '-it("Q1 AC-3: counts", () => {', '+it("Q1: counts", () => {', '-  expect(AC-4).toBe(1);', '-it("uses ACID-3 and AC3", () => {', '+it("AC-9: new", () => {'].join("\r\n");
    expect(removedAcTitles(diff)).toEqual(['it("Q1 AC-3: counts", () => {']);
    expect(removedAcTitles('-def test_A0_AC_3_counts_duplicates():')).toEqual(["def test_A0_AC_3_counts_duplicates():"]);
    expect(removedAcTitles("")).toEqual([]);
    expect(removedAcTitles('+it("Q1 AC-3: added", () => {')).toEqual([]);
  });

  it("Q1: the driver stops at gate:limit with test-conflict, and the edits stay", async () => {
    const run = await runWith(body("Q1 AC-3: a", 2), body("Q1: a", 1), "a");
    expect(run.limitReason).toBe("test-conflict");
    expect(run.tasks[0]?.lastFeedback).toContain("AC-3");
    expect(run.tasks[0]?.lastFeedback).toContain("tests/readme.test.ts");
  });

  it("Q1: the AC id in the text the implementer listed does not stop the run", async () => {
    const run = await runWith(body("a", 2), body("a", 1), "Q1 AC-3: a");
    expect(run.limitReason).not.toBe("test-conflict");
  });

  it("Q1: a changed test with no AC id in a removed title still does not stop", async () => {
    const run = await runWith(body("a", 2), body("a", 1), "a");
    expect(run.limitReason).not.toBe("test-conflict");
  });
});
