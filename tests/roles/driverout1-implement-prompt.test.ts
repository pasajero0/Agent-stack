/** The prompt of `implement` from the shipped implementer.md (spec docs/specs/driverout1/SPEC.md, AC-15). */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { writerPrompt } from "../../src/roles/prompt.js";
import { asRole, request, roleRepo } from "../runner/role-fixtures.js";
import { cleanProjects, ROLES, type Json } from "../runner/fixtures.js";
import { put } from "../runner/cycle-fixtures.js";

afterEach(cleanProjects);

const SHIPPED = readFileSync(new URL("../../templates/claude/agents/implementer.md", import.meta.url), "utf8");

describe("the prompt of implement", () => {
  it('driverout1 AC-15: the prompt of implement from the shipped implementer.md has the three rules, no heading "Under the driver" and no word driver', () => {
    const dir = roleRepo();
    put(dir, ".claude/agents/implementer.md", SHIPPED);
    const prompt = writerPrompt({
      dir,
      request: request(dir, "implementer", asRole(ROLES.implementer as Json)),
      retry: [],
      commands: { verify: "grep -q good work.txt", test: "pnpm test", lint: "" },
    });
    // 1: only the listed commands, never the verify script. 2: the task's verify, not the full test command.
    expect(prompt).toContain("`.claude/bin/verify`");
    expect(prompt).toContain("never the full test command");
    // 3: the form of the answer.
    for (const word of ["`status`", "DONE", "BLOCKED", "TEST_CONFLICT", "`testChanges`"]) expect(prompt).toContain(word);
    expect(prompt).not.toMatch(/^#+ Under the driver/m);
    expect(prompt).not.toMatch(/\bdriver\b/i);
  });
});
