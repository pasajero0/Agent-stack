/** checks1 AC-3: `run.json` env is written at the start and kept by a resume. */
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { platform, release } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { resumeRun, startRun, type EngineOptions } from "../../src/run/flows/runner/index.js";
import { listRuns, newRunId, runDir } from "../../src/run/core/run-file/store.js";
import { toolVersion } from "../../src/shared/tool-version.js";
import { DESC, FAKE, impl, makeFakeExecutable, quickRepo, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

describe("run env (checks1 AC-3)", () => {
  it("checks1 AC-3: a start writes env; a resume keeps it unchanged", async () => {
    const r = quickRepo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const code = await startRun({ ...r.opts(), mode: "task", description: DESC });
    expect(code, text(r)).toBe(3);
    const env = r.run().env;
    expect(env).toEqual({
      platform: platform(),
      release: release(),
      node: process.version,
      agentStack: toolVersion(),
      claude: "fake-claude 0.0.0",
    });
    const calls = r.logged().length;
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(r.run().env).toEqual(env);
    // `--version` made no log line: only the plan call (taskplan1) and the one implement call.
    expect(calls).toBe(2);
  });

  it("checks1 AC-4: a refused start makes no --version call and writes no env", async () => {
    const r = repo();
    r.script([]);
    const code = await startRun({ ...r.opts(), mode: "task", description: "   " });
    expect(code).toBe(1);
    expect(r.logged()).toHaveLength(0);
  });

  it("checks1 AC-3: a start refused after loadRunConfig (dirty tree) calls no --version and writes no run folder", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    // The wrapper leaves a marker on `--version`, then hands every call to the fake claude.
    const marker = join(r.dir, ".git", "version-called");
    const wrapper = join(r.dir, ".git", "claude-wrapper.sh");
    writeFileSync(wrapper, `#!/bin/sh\nif [ "$1" = "--version" ]; then : > "${marker}"; fi\nexec "${FAKE}" "$@"\n`);
    chmodSync(wrapper, 0o755);
    const withWrapper = (o: EngineOptions): EngineOptions => ({ ...o, env: { ...o.env, AGENT_STACK_CLAUDE: wrapper } });
    write(r.dir, "dirty.txt", "not committed\n");
    const refused = withWrapper(r.opts());
    const code = await startRun({ ...refused, mode: "task", description: DESC });
    expect(code, text(r)).toBe(1);
    expect(text(r)).toContain("The tree is not clean");
    expect(existsSync(marker)).toBe(false);
    const id = newRunId(refused.now ?? new Date());
    expect(existsSync(runDir(r.dir, id))).toBe(false);
    expect(existsSync(join(runDir(r.dir, id), "run.json"))).toBe(false);
    expect(listRuns(r.dir)).toHaveLength(0);
    // Control: on a clean tree the same wrapper does leave the marker, so the check above can fail.
    rmSync(join(r.dir, "dirty.txt"));
    expect(await startRun({ ...withWrapper(r.opts()), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(existsSync(marker)).toBe(true);
  });

  it("checks1 AC-3: a resume keeps the env in run.json even when it differs from this machine", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    const file = join(runDir(r.dir, r.run().id), "run.json");
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (typeof raw !== "object" || raw === null || !("env" in raw) || typeof raw.env !== "object" || raw.env === null) {
      throw new Error("run.json has no env object");
    }
    writeFileSync(file, JSON.stringify({ ...raw, env: { ...raw.env, claude: "old" } }, null, 2));
    const before = r.run().env;
    expect(before?.claude).toBe("old");
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(r.run().env).toEqual(before);
    expect(r.run().env?.claude).toBe("old");
  });
});
