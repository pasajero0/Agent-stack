/**
 * The switchboard (`.agents/switchboard/`) is changed only by a human (piece B2).
 * guard-file blocks Edit and Write there, on the resolved path and in lower case, like `.claude/hooks`. `.agents/skills/` stays open.
 */
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, deployHarness, edit, runHook, write, writeTool } from "./fixture.js";

let dir: string;
beforeAll(() => {
  dir = deployHarness();
  write(dir, ".agents/switchboard/pipelines.json", "{}\n");
  write(dir, ".agents/switchboard/roles.json", "{}\n");
  write(dir, ".agents/skills/x/SKILL.md", "x\n");
});
const outside: string[] = [];
const outer = (): string => {
  const d = mkdtempSync(join(tmpdir(), "agent-stack-out-"));
  outside.push(d);
  return d;
};
afterAll(() => {
  cleanupProjects();
  for (const d of outside.splice(0)) rmSync(d, { recursive: true, force: true });
});

const guard = (input: unknown) => runHook(dir, "guard-file.sh", input);

describe("guard-file: only a human changes the switchboard (B2)", () => {
  it.each(["pipelines.json", "roles.json"])("blocks Edit and Write of %s", (name) => {
    for (const input of [edit(join(dir, ".agents/switchboard", name)), writeTool(join(dir, ".agents/switchboard", name))]) {
      const r = guard(input);
      expect(r.code, r.stderr).toBe(2);
    }
  });

  it("blocks a new file in the switchboard folder", () => {
    expect(guard(writeTool(join(dir, ".agents/switchboard/new.json"))).code).toBe(2);
  });

  it("blocks the folder in upper case", () => {
    expect(guard(writeTool(join(dir, ".Agents/Switchboard/roles.json"))).code).toBe(2);
  });

  it("blocks a relative path that resolves into the folder", () => {
    expect(guard(writeTool("src/../.agents/switchboard/roles.json")).code).toBe(2);
  });

  it("blocks a link from outside into the folder", () => {
    mkdirSync(join(dir, "notes"), { recursive: true });
    symlinkSync("../.agents/switchboard/roles.json", join(dir, "notes/l.json"));
    expect(guard(writeTool(join(dir, "notes/l.json"))).code).toBe(2);
  });

  it("blocks a sub-project", () => {
    mkdirSync(dirname(join(dir, "packages/a/.agents/switchboard/roles.json")), { recursive: true });
    expect(guard(writeTool(join(dir, "packages/a/.agents/switchboard/roles.json"))).code).toBe(2);
  });

  it("the message says a human changes it by hand, and where to put the proposal", () => {
    const r = guard(writeTool(join(dir, ".agents/switchboard/roles.json")));
    expect(r.stderr).toContain("only a human");
    expect(r.stderr).toContain("by hand");
    expect(r.stderr).toMatch(/report|chat/);
  });

  it.each(["MultiEdit", "NotebookEdit"])("blocks %s of the switchboard", (tool) => {
    const input = tool === "MultiEdit"
      ? { tool_name: tool, tool_input: { file_path: join(dir, ".agents/switchboard/roles.json"), edits: [] } }
      : { tool_name: tool, tool_input: { notebook_path: join(dir, ".agents/switchboard/roles.json") } };
    expect(guard(input).code).toBe(2);
  });

  it.each(["roles.json is a link to another place", "the folder is a link to another place", ".agents itself is a link to another place"])(
    "a link that points out of the folder: %s",
    (name) => {
    const other = outer();
    const d = deployHarness();
    mkdirSync(join(other, "real"), { recursive: true });
    if (name.startsWith("roles")) {
      mkdirSync(join(d, ".agents/switchboard"), { recursive: true });
      symlinkSync(join(other, "real/roles.json"), join(d, ".agents/switchboard/roles.json"));
    } else if (name.startsWith("the folder")) {
      mkdirSync(join(d, ".agents"), { recursive: true });
      symlinkSync(join(other, "real"), join(d, ".agents/switchboard"));
    } else {
      symlinkSync(other, join(d, ".agents"));
    }
    const r = runHook(d, "guard-file.sh", writeTool(join(d, ".agents/switchboard/roles.json")));
    expect(r.code, r.stderr).toBe(2);
    },
  );

  it("a link that points out of .claude/hooks is still blocked", () => {
    const away = outer();
    const project = deployHarness();
    const runner = deployHarness();
    renameSync(join(project, ".claude/hooks"), join(away, "moved"));
    symlinkSync(away, join(project, ".claude/hooks"));
    const r = runHook(runner, "guard-file.sh", writeTool(join(project, ".claude/hooks/guard-file.sh")), { CLAUDE_PROJECT_DIR: project });
    expect(r.code, r.stderr).toBe(2);
  });

  it("a write through a link in .claude/skills passes", () => {
    const d = deployHarness();
    write(d, ".agents/skills/tdd/SKILL.md", "x\n");
    mkdirSync(join(d, ".claude/skills"), { recursive: true });
    symlinkSync("../../.agents/skills/tdd", join(d, ".claude/skills/tdd"));
    const r = runHook(d, "guard-file.sh", writeTool(join(d, ".claude/skills/tdd/SKILL.md")));
    expect(r.code, r.stderr).toBe(0);
  });

  it(".agents/skills/ passes as before", () => {
    expect(guard(writeTool(join(dir, ".agents/skills/x/SKILL.md"))).code).toBe(0);
    expect(guard(edit(join(dir, ".agents/skills/x/SKILL.md"))).code).toBe(0);
  });
});
