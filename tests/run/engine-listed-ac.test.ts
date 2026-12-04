import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/engine/index.js";
import { namesAcId } from "../../src/run/listed-changes.js";
import { DESC, impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TWO = 'it("a", () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\n';
const ONE = 'it("a", () => {\n  expect(1).toBe(1);\n});\n';

describe("Q1: a listed change to a test that names an acceptance criterion", () => {
  it("Q1: namesAcId finds an id like AC-3 in a test title, and nothing else", () => {
    expect(namesAcId("tests/a.test.ts:Q1 AC-3: counts duplicates")).toBe(true);
    expect(namesAcId("tests/a.test.ts:evals1 AC-24: ships tasks")).toBe(true);
    expect(namesAcId("tests/a.test.ts:slug joins the words with a dash")).toBe(false);
    expect(namesAcId("tests/a.test.ts:uses ACID-3 and AC3")).toBe(false);
  });

  it("Q1: the driver stops at gate:limit with test-conflict, and the edits stay", async () => {
    const r = repo();
    write(r.dir, "tests/readme.test.ts", TWO);
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "test: readme");
    r.script([
      impl({
        writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": ONE },
        testChanges: [{ test: "tests/readme.test.ts:Q1 AC-3: a", reason: "the task orders one assertion less" }],
      }),
    ]);
    expect(await startRun({ ...r.opts(), mode: "quick", description: DESC }), text(r)).toBe(3);
    const run = r.run();
    expect(run.limitReason).toBe("test-conflict");
    expect(run.tasks[0]?.lastFeedback).toContain("tests/readme.test.ts:Q1 AC-3: a");
  });

  it("Q1: a listed change without an AC id in the title still does not stop", async () => {
    const r = repo();
    write(r.dir, "tests/readme.test.ts", TWO);
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "test: readme");
    r.script([
      impl({
        writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": ONE },
        testChanges: [{ test: "tests/readme.test.ts:a", reason: "ordered" }],
      }),
    ]);
    await startRun({ ...r.opts(), mode: "quick", description: DESC });
    expect(r.run().limitReason).not.toBe("test-conflict");
  });
});
