/** Brief 23a, item 8: `accept` shows `NO GUARANTEES` and the warnings of the run before it asks. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { WORKFLOW_RUNS_DIR } from "../../src/journal/run-folder.js";
import { cleanProjects } from "./fixtures.js";
import { commitFile, gatedRepo, ID } from "./gate-fixtures.js";

afterEach(cleanProjects);

/** A journal as a run of the runner leaves it: a step with a commit, and the answer line with its `guaranteed` and `warnings`. */
function journalWith(dir: string, commit: string, answer: Record<string, unknown>): void {
  const file = join(dir, WORKFLOW_RUNS_DIR, ID, "journal.jsonl");
  mkdirSync(join(file, ".."), { recursive: true });
  const step = { type: "step", task: ID, workflow: "spec", step: "commit", outcome: "ok", commit, warnings: [] };
  const last = { type: "answer", task: ID, workflow: "spec", kind: "done", commit, steps: 1, ...answer };
  writeFileSync(file, [step, last].map((l) => JSON.stringify(l)).join("\n") + "\n");
}

async function asked(dir: string): Promise<string> {
  const lines: string[] = [];
  let question = "";
  const at: number[] = [];
  await acceptCommand(ID, { projectDir: dir, out: (l) => lines.push(l), env: {}, tty: true, ask: (q) => ((question = q), at.push(lines.length), Promise.resolve("no")) });
  expect(question).toContain("Type yes:");
  return lines.slice(0, at[0]).join("\n");
}

describe("item 8: what the human sees before the question", () => {
  it("a run with no guarantees shows NO GUARANTEES and its warnings", async () => {
    const dir = gatedRepo();
    journalWith(dir, commitFile(dir, "spec.md", "a\n"), { guaranteed: false, warnings: ["no check ran after the code was written: this run has no guarantees", "cleanup: killed 1: sleep"] });
    const shown = await asked(dir);
    expect(shown).toContain("NO GUARANTEES");
    expect(shown).toContain("warning: no check ran after the code was written");
    expect(shown).toContain("warning: cleanup: killed 1: sleep");
  });

  it("a run with guarantees and no warnings shows neither", async () => {
    const dir = gatedRepo();
    journalWith(dir, commitFile(dir, "spec.md", "a\n"), { guaranteed: true, warnings: [] });
    const shown = await asked(dir);
    expect(shown).not.toContain("NO GUARANTEES");
    expect(shown).not.toContain("warning:");
  });
});
