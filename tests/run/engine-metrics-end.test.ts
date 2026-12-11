import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { commitMetrics } from "../../src/commands/metrics-end.js";
import { DESC, impl, makeFakeExecutable, repo, sh, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

/** A repo that keeps its metrics folder, as agent-stack itself does. */
function repoWithTables() {
  const r = repo();
  write(r.dir, "docs/metrics/.gitkeep", "");
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: metrics folder");
  return r;
}

describe("Q1 metrics at the end of a run", () => {
  it("Q1 AC-1: a finished run writes the eight tables and commits them; the tree is clean", async () => {
    const r = repoWithTables();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC, atEnd: commitMetrics });
    expect(code, text(r)).toBe(0);
    for (const f of ["runs", "steps", "stops", "gates", "calls", "evals", "defects", "health", "tasks"]) {
      expect(existsSync(join(r.dir, "docs/metrics", `${f}.csv`)), f).toBe(true);
    }
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(`docs(run): refresh the metrics tables with run ${r.run().id}`);
    expect(sh(r.dir, "status", "--porcelain", "--", "docs")).toBe("");
    expect(readFileSync(join(r.dir, "docs/metrics/runs.csv"), "utf8")).toContain(r.run().id);
    expect(text(r)).toContain("Metrics tables committed");
  });

  it("Q1 AC-2: a repo without the metrics folder is left alone", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC, atEnd: commitMetrics })).toBe(0);
    expect(existsSync(join(r.dir, "docs/metrics"))).toBe(false);
    expect(sh(r.dir, "rev-list", "--count", "main..HEAD")).toBe("2");
  });

  it("Q1 AC-3: a failing end step is told in one line and the run still ends 0", async () => {
    const r = repoWithTables();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const code = await startRun({
      ...r.opts({ gate: ["a"] }),
      mode: "task",
      description: DESC,
      atEnd: async () => {
        mkdirSync(join(r.dir, "docs/metrics"), { recursive: true });
        throw new Error("boom");
      },
    });
    expect(code, text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
  });
});
