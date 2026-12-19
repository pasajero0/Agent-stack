/** Brief 23a, item 3: the code of a run is no human. (The case that runs the built CLI is in code-is-no-human-built.test.ts.) */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { repo } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { commitFile, handJournal, ID } from "./gate-fixtures.js";

afterEach(() => {
  cleanProjects();
  vi.unstubAllEnvs();
});

describe("item 3: a process of a run is no human", () => {
  it.each(["AGENT_STACK_OWNER", "AGENT_STACK_RUN"])("accept refuses when %s is set", async (name) => {
    const dir = repo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
    const lines: string[] = [];
    const code = await acceptCommand(ID, { projectDir: dir, out: (l) => lines.push(l), env: { [name]: "r-20261216-110000:1" }, yes: true });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain(`${name} is set here`);
    expect(existsSync(join(dir, ".agents/accepted", `${ID}.json`))).toBe(false);
  });
});
