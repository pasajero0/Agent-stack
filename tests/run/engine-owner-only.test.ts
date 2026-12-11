/**
 * Defect 151: the start warns when the description names an Owner-only `.claude/` path; the run goes on.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { startRun } from "../../src/run/flows/runner/index.js";
import { findOwnerOnlyPaths, ownerOnlyWarning } from "../../src/run/flows/runner/owner-only.js";
import { runDir } from "../../src/run/core/run-file/store.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { makeFakeExecutable, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

describe("defect 151: findOwnerOnlyPaths", () => {
  it("D151 finder: one path", () => {
    expect(findOwnerOnlyPaths("Edit .claude/gates.json to add a key")).toEqual([".claude/gates.json"]);
  });

  it("D151 finder: two paths, trailing punctuation dropped, repeats once", () => {
    expect(findOwnerOnlyPaths("Change .claude/agents/x.md, then (.claude/settings.json). Again .claude/agents/x.md.")).toEqual([
      ".claude/agents/x.md",
      ".claude/settings.json",
    ]);
  });

  it("D151 finder: a .claude/tmp path gives nothing", () => {
    expect(findOwnerOnlyPaths("Write the note to .claude/tmp/notes.md")).toEqual([]);
  });

  it("D151 finder: a templates/claude path gives nothing", () => {
    expect(findOwnerOnlyPaths("Edit templates/claude/hooks/x.sh and templates/.claude/y")).toEqual([]);
  });

  it("D151 finder: no path gives nothing", () => {
    expect(findOwnerOnlyPaths("Fix the README line")).toEqual([]);
  });
});

describe("defect 151: the start prints the warning", () => {
  it("D151 start: one line on stdout and in progress.log, and the run goes on", async () => {
    const r = repo();
    r.script([]);
    const desc = "Fix the README line; do not touch .claude/gates.json";
    await startRun({ ...r.opts({ gate: ["c"] }), mode: "task", description: desc });
    const line = ownerOnlyWarning(".claude/gates.json");
    expect(text(r)).toContain(line);
    const log = readFileSync(join(runDir(r.dir, r.run().id), "progress.log"), "utf8");
    expect(log).toContain(line);
    expect(r.run().description).toBe(desc);
  });
});
