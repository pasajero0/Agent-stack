import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo, review, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const file = (row: string, last: number): string =>
  `it("AC-3: a", () => {\n  const row = ${row};\n${"  expect(row).toBeDefined();\n".repeat(6)}  expect(1).toBe(${last});\n});\n`;

/** One implement call that changes the test file and lists the change. */
function changed(before: string, after: string, finishes: boolean) {
  const r = repo();
  write(r.dir, "tests/readme.test.ts", before);
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "test: readme");
  r.script([
    impl({ writes: { "README.md": "# demo\nfixed\n", "tests/readme.test.ts": after }, testChanges: [{ test: "tests/readme.test.ts:a", reason: "ordered" }] }),
    ...(finishes ? [review()] : []),
  ]);
  return r;
}

describe("defect 127: the test-conflict stop in a run", () => {
  it("defect 127: a changed fixture line with an AC id does not stop", async () => {
    const r = changed(file('{ test: "AC-3", type: "Old" }', 1), file('{ test: "AC-3", type: "New" }', 1), true);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
  });

  it("defect 127: a changed expect far below its AC title stops and lists the title", async () => {
    const r = changed(file("1", 1), file("1", 2), false);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(r.run().limitReason).toBe("test-conflict");
    expect(r.run().tasks[0]?.conflictChanges).toEqual(['tests/readme.test.ts: it("AC-3: a", () => {']);
  });
});
