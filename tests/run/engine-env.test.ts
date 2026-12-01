/** checks1 AC-3: `run.json` env is written at the start and kept by a resume. */
import { platform, release } from "node:os";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import { toolVersion } from "../../src/claude/update-plan.js";
import { DESC, impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

describe("run env (checks1 AC-3)", () => {
  it("checks1 AC-3: a start writes env; a resume keeps it unchanged", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const code = await startRun({ ...r.opts(), mode: "quick", description: DESC });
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
    // `--version` made no log line: only the one implement call.
    expect(calls).toBe(1);
  });

  it("checks1 AC-4: a refused start makes no --version call and writes no env", async () => {
    const r = repo();
    r.script([]);
    const code = await startRun({ ...r.opts(), mode: "quick", description: "   " });
    expect(code).toBe(1);
    expect(r.logged()).toHaveLength(0);
  });
});
