/** Item 7 of brief 22: the results file says which program ran, and `evals:check` and the metrics table still read it. */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { evalsTable } from "../../src/journal/evals-table.js";
import { runEval, tempDir } from "./helpers.js";
import { doneJournal, runnerTasks, stubEnv, stubRoot } from "./runner-helpers.js";

type Json = Record<string, unknown>;

/** A run of the stub through the runner: the output folder and the results file in it. */
function runnerRun(): { outDir: string; file: string; result: Json } {
  const env = stubEnv([{ id: "r-20260101-000000", journal: doneJournal() }], 0);
  const r = runEval(["--runner", "--tasks-dir", runnerTasks(["a", "b"]), "--k", "1", "--yes"], { script: stubRoot(), env });
  expect(r.code, r.stdout + r.stderr).toBe(0);
  const file = readdirSync(r.outDir).find((f) => f.endsWith(".json")) ?? "";
  return { outDir: r.outDir, file, result: JSON.parse(readFileSync(join(r.outDir, file), "utf8")) as Json };
}

describe("eval results file of the runner", () => {
  it("22.7: keeps its version and its fields, and adds program: runner", () => {
    const { result } = runnerRun();
    expect(Object.keys(result)).toEqual(["version", "startedAt", "finishedAt", "k", "agentStack", "commit", "dirty", "claude", "program", "tasks", "totals"]);
    expect(result).toMatchObject({ version: 1, program: "runner" });
  });

  it("22.7: a run of the driver has no program key, which reads as the driver", () => {
    // A stored results file of a driver run: no eval writes one now.
    const name = "2026-11-25-000920.json";
    const stored = fileURLToPath(new URL(`../../evals/results/${name}`, import.meta.url));
    expect(Object.keys(JSON.parse(readFileSync(stored, "utf8")) as Json)).not.toContain("program");
    const project = tempDir();
    mkdirSync(join(project, "evals", "results"), { recursive: true });
    copyFileSync(stored, join(project, "evals", "results", name));
    const table = evalsTable(project);
    expect(table.skipped).toEqual([]);
    expect(table.rows).toHaveLength(1);
  });

  it("22.7: the metrics table reads a file of the runner as one row", () => {
    const { outDir, file } = runnerRun();
    const project = tempDir();
    mkdirSync(join(project, "evals", "results"), { recursive: true });
    copyFileSync(join(outDir, file), join(project, "evals", "results", file));
    const table = evalsTable(project);
    expect(table.skipped).toEqual([]);
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]?.slice(1, 2)).toEqual([file]);
    expect(table.rows[0]?.slice(6, 10)).toEqual([1, 2, 2, 1]);
  });

  it("22.7: evals:check reads a file of the runner; only what the stub root cannot know is set by hand", async () => {
    const { file, result } = runnerRun();
    const root = tempDir();
    const commit = "0123456789abcdef0123456789abcdef01234567";
    mkdirSync(join(root, "evals", "results"), { recursive: true });
    for (const id of ["a", "b"]) mkdirSync(join(root, "evals", "tasks", id), { recursive: true });
    writeFileSync(join(root, "evals", "results", file), JSON.stringify({ ...result, agentStack: "0.7.0", commit, dirty: false }));
    writeFileSync(join(root, "package.json"), JSON.stringify({ version: "0.7.0" }));
    writeFileSync(join(root, "README.md"), `- Evals on 0.7.0, commit ${commit.slice(0, 7)} ([result](evals/results/${file})).\n`);
    const { checkReadme } = (await import("../../scripts/evals-readme-check.mjs")) as { checkReadme: (p: string) => string[] };
    expect(checkReadme(join(root, "README.md"))).toEqual([]);
  });
});
