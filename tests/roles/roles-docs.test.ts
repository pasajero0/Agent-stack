import { afterEach, describe, expect, it } from "vitest";
import { GATES, put } from "../runner/cycle-fixtures.js";
import { cleanProjects, ROLES, type Json } from "../runner/fixtures.js";
import { asRole, cleanFakes, deps, doneWith, fake, request, roleRepo } from "../runner/role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

/** The prompt of one call of the role `name`, with the roles of the fixtures and the extra ones. */
async function promptOf(extra: Json, name: string, over: { feedback?: string | null } = {}): Promise<string> {
  const roles = { ...ROLES, ...extra };
  const dir = roleRepo({ roles });
  const f = fake([doneWith()]);
  await deps(dir, f.env).callRole(request(dir, name, asRole(roles[name] as Json), over));
  return f.log()[0]!.prompt;
}

const DOCS = { scribe: { agent: "claude-code", model: "sonnet", writes: ["docs"] } };
const MIXED = { scribe: { agent: "claude-code", model: "sonnet", writes: ["code", "docs"] } };

describe("roles: the prompt of a role that writes only documentation", () => {
  it("has no line about the stage, the criterion ids or TEST_CONFLICT", async () => {
    const prompt = await promptOf(DOCS, "scribe");
    expect(prompt).not.toContain("no stage and no criterion ids");
    expect(prompt).not.toContain("TEST_CONFLICT");
  });

  it("says that it writes documentation only and runs no tests", async () => {
    const prompt = await promptOf(DOCS, "scribe");
    expect(prompt).toContain("You write documentation only: do not run test files. You may run the task's verify.");
    expect(prompt).not.toContain("Run the task's verify; no other command");
    expect(prompt).not.toContain("test files of your own changes");
  });

  it("keeps what it may write and that a file of another kind stops the task", async () => {
    const prompt = await promptOf(DOCS, "scribe");
    expect(prompt).toContain("You may write: documentation (*.md files and everything under docs/). A file of another kind stops the task.");
  });

  it("drops the lines about old tests, test patterns and check configs", async () => {
    const prompt = await promptOf(DOCS, "scribe");
    expect(prompt).not.toContain("old test");
    expect(prompt).not.toContain("patterns mark test files");
    expect(prompt).not.toContain("No pattern marks test files");
    expect(prompt).not.toContain("check configs");
  });

  it("keeps the rules, the task, the verify line, the commands, the Write and Edit rule and the report", async () => {
    const prompt = await promptOf(DOCS, "scribe");
    expect(prompt).toContain("Rules of scribe.");
    expect(prompt).toContain("Write the work file");
    expect(prompt).toContain("The task's verify: `grep -q good work.txt`.");
    expect(prompt).toContain("Shell commands you may run");
    expect(prompt).toContain("Create and change files only with the Write and Edit tools, never with Bash.");
    expect(prompt).toContain("End with a report of what you did.");
  });

  it("after a red review still gets the feedback", async () => {
    const prompt = await promptOf(DOCS, "scribe", { feedback: "the heading of section 2 is missing" });
    expect(prompt).toContain("FROM THE PROGRAM (why the last attempt did not pass):");
    expect(prompt).toContain("the heading of section 2 is missing");
  });
});

describe("roles: a docs role gets no test command", () => {
  /** A project whose gates.json names a test-file command and test patterns. */
  async function withTestFile(extra: Json, name: string, verify: string) {
    const roles = { ...ROLES, ...extra };
    const dir = roleRepo({ roles });
    put(dir, ".claude/gates.json", JSON.stringify({ ...GATES, commands: { ...GATES["commands"], testFile: "sh good.sh" } }));
    const f = fake([doneWith()]);
    await deps(dir, f.env).callRole(request(dir, name, asRole(roles[name] as Json), { task: { id: "t1", text: "Write the doc", verify } }));
    return f.log()[0]!;
  }

  it("neither the prompt nor --allowedTools names the test-file command", async () => {
    const call = await withTestFile(DOCS, "scribe", "grep -q good work.txt");
    expect(call.prompt).not.toContain("sh good.sh");
    expect(call.prompt).not.toContain("These patterns mark test files");
    expect(call.argv.join(" ")).not.toContain("sh good.sh");
  });

  it("a role that writes code keeps the test-file command in both", async () => {
    const call = await withTestFile(MIXED, "scribe", "grep -q good work.txt");
    expect(call.prompt).toContain("`sh good.sh <file>`");
    expect(call.argv.join(" ")).toContain("sh good.sh");
  });

  it("with no verify the runner stops after the first sentence", async () => {
    const call = await withTestFile(DOCS, "scribe", "");
    expect(call.prompt).toContain("You write documentation only: do not run test files.\n");
    expect(call.prompt).not.toContain("You may run the task's verify.");
  });
});

describe("roles: a role that writes code keeps its prompt", () => {
  it("a role with code and docs keeps the stage line, the test line and the old-test rules", async () => {
    const prompt = await promptOf(MIXED, "scribe");
    expect(prompt).toContain("If the text of the task names criterion ids (AC-1)");
    expect(prompt).toContain("TEST_CONFLICT");
    expect(prompt).toContain("Run the task's verify; no other command that runs a test file is allowed to you.");
    expect(prompt).toContain("An old test file is a test file that exists at the start of the task.");
    expect(prompt).toContain("A change of scripts, dependencies or check configs stops the task.");
    expect(prompt).not.toContain("You write documentation only");
  });

  it("a role with only new-tests keeps them too", async () => {
    const prompt = await promptOf({ tester: { agent: "claude-code", model: "haiku", writes: ["new-tests"] } }, "tester");
    expect(prompt).toContain("TEST_CONFLICT");
    expect(prompt).not.toContain("You write documentation only");
  });
});
