/** Brief 19 review W7: even if a switchboard got past the rule, a red `norms` step never goes back to the writer. */
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pipelines, play, put, repo, trail, writes } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";

// The rule that refuses `norms` with `onRed` is switched off: the cycle itself is what this file tests.
vi.mock("../../src/switchboard/rules.js", async (original) => ({
  ...(await original<typeof import("../../src/switchboard/rules.js")>()),
  checkRules: () => ({ mistakes: [], warnings: [] }),
}));

afterEach(cleanProjects);

describe("brief 19 review W7: the cycle never sends a red norms step back", () => {
  it("a norms step with onRed and attempts left ends as the stop `norms`, and the implementer is called once", async () => {
    const steps = [{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"], onRed: "code" }, { step: "commit" }];
    const dir = repo({ pipelines: pipelines(steps, { attempts: 5 }) });
    put(dir, ".claude/bin/health", '#!/usr/bin/env bash\necho "SLO broken: maxFileLines"\nexit 1\n');
    chmodSync(join(dir, ".claude/bin/health"), 0o755);
    const { answer, calls } = await play(dir, { implementer: [writes(dir), writes(dir)] });
    expect(answer.kind).toBe("stop");
    if (answer.kind === "stop") expect(answer.name).toBe("norms");
    expect(calls.filter((c) => c.name === "implementer")).toHaveLength(1);
    expect(trail(answer)).toEqual(["code#1 ok", "norms#1 norms"]);
  });
});
