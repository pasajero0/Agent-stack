/** The run mark `AGENT_STACK_OWNER` (stop1 AC-1, AC-23). Spec: docs/specs/stop1/SPEC.md, "The run mark". */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";

const RUN = "r-20261128-031500";

const savedOwner = process.env["AGENT_STACK_OWNER"];

beforeAll(makeFakeExecutable);
afterEach(() => {
  if (savedOwner === undefined) delete process.env["AGENT_STACK_OWNER"];
  else process.env["AGENT_STACK_OWNER"] = savedOwner;
  cleanupProjects();
});

describe("the driver puts the run mark on every call and check", () => {
  it("stop1 AC-1: a check and a fake claude's exec both get AGENT_STACK_OWNER ending in the own token; AGENT_STACK_RUN stays as today", async () => {
    const inherited = "r-20200101-000000:77";
    process.env["AGENT_STACK_OWNER"] = `${savedOwner ? `${savedOwner},` : ""}not-a-token,${inherited}`;
    // Both the check and the fake claude run in the project folder; .git/ keeps the files out of the diff.
    // allow1: the $ and the redirects into .git/ live in a script file; its command is in the default allow list.
    const r = repo({ test: "bash .git/check.sh" });
    write(r.dir, ".git/check.sh", `printf %s "$AGENT_STACK_OWNER" > .git/check-owner.txt; printf %s "\${AGENT_STACK_RUN-unset}" > .git/check-run.txt\n`);
    r.script([
      impl({
        writes: { "README.md": "# demo\nfixed\n" },
        exec: `printf %s "$AGENT_STACK_OWNER" > .git/call-owner.txt`,
      }),
    ]);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    const run = r.run();
    const own = `${run.id}:${process.pid}`;
    const checkRun = join(r.dir, ".git", "check-run.txt");

    for (const file of [join(r.dir, ".git", "check-owner.txt"), join(r.dir, ".git", "call-owner.txt")]) {
      const value = readFileSync(file, "utf8");
      const parts = value.split(",");
      expect(parts[parts.length - 1], file).toBe(own);
      expect(value, file).toMatch(new RegExp(`(^|,)${inherited},${own}$`));
      expect(value, file).not.toContain("not-a-token");
    }

    // AGENT_STACK_RUN: every call gets it; the project's test command does not get this run's id.
    expect(r.logged()[0]?.env.AGENT_STACK_RUN).toBe(run.id);
    const checkRunValue = readFileSync(checkRun, "utf8");
    expect(checkRunValue).not.toBe(run.id);
    expect(checkRunValue).toBe(process.env["AGENT_STACK_RUN"] ?? "unset");
  });
});
