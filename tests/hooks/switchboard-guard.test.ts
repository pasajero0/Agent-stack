/**
 * The switchboard (`.agents/switchboard/`) is changed only by a human (piece B2).
 * guard-file blocks Edit and Write there, on the resolved path and in lower case, like `.claude/hooks`.
 * Brief 11, point 3: the zone "line" (role texts, skills, AGENTS.md) is closed the same way; `.claude/rules/` and `.claude/tmp/` stay open.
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

  it("a write through a link in .claude/skills is blocked by the resolved path, as the link points into .agents/skills", () => {
    const d = deployHarness();
    write(d, ".agents/skills/tdd/SKILL.md", "x\n");
    mkdirSync(join(d, ".claude/skills"), { recursive: true });
    symlinkSync("../../.agents/skills/tdd", join(d, ".claude/skills/tdd"));
    const r = runHook(d, "guard-file.sh", writeTool(join(d, ".claude/skills/tdd/SKILL.md")));
    expect(r.code, r.stderr).toBe(2);
  });

  it(".agents/skills/ is blocked: only a human changes a skill", () => {
    expect(guard(writeTool(join(dir, ".agents/skills/x/SKILL.md"))).code).toBe(2);
    expect(guard(edit(join(dir, ".agents/skills/x/SKILL.md"))).code).toBe(2);
  });
});

describe("guard-file: the zone line is changed only by a human (brief 11, point 3)", () => {
  it.each([
    ".claude/agents/implementer.md",
    ".agents/skills/new/SKILL.md",
    ".claude/skills/own/SKILL.md",
    ".claude/skills",
    "packages/a/.claude/skills/x/SKILL.md",
    ".Claude/Skills/X/SKILL.md",
    "src/../.claude/skills/x/SKILL.md",
    "AGENTS.md",
    "Agents.md",
    "packages/a/AGENTS.md",
    "docs/AGENTS.md",
    "packages/a/.claude/agents/x.md",
    "packages/a/.agents/skills/x/SKILL.md",
    ".Claude/Agents/X.md",
    "agents.md",
    "AGENTS.MD",
    "src/../.claude/agents/x.md",
  ])("blocks Edit and Write of %s", (rel) => {
    for (const input of [edit(join(dir, rel)), writeTool(join(dir, rel))]) {
      const r = guard(input);
      expect(r.code, `${rel}: ${r.stderr}`).toBe(2);
    }
  });

  it("the message says a human changes it, and to put the proposal in the chat as a block", () => {
    const r = guard(writeTool(join(dir, ".claude/agents/x.md")));
    expect(r.stderr).toContain("only a human");
    expect(r.stderr).toMatch(/chat as a block/);
    expect(r.stderr).not.toContain("zone");
  });

  it.each([".claude/rules/new.md", ".claude/tmp/x/notes.md", "docs/AGENTS-notes.md", "docs/agents.md", "packages/a/agents.md", "docs/Agents.md", "src/agents.ts", ".claude/agents-list.txt", "templates/claude/skills/x/SKILL.md", ".claude/skills-list.txt"])(
    "passes %s",
    (rel) => {
      expect(guard(writeTool(join(dir, rel))).code).toBe(0);
    },
  );

  it("Read of a skill is not blocked", () => {
    for (const rel of [".agents/skills/x/SKILL.md", ".claude/skills/own/SKILL.md"]) {
      expect(guard({ tool_name: "Read", tool_input: { file_path: join(dir, rel) } }).code).toBe(0);
    }
  });

  it.each(["MultiEdit", "NotebookEdit"])("blocks %s of a skill in .claude/skills", (tool) => {
    const file = join(dir, ".claude/skills/own/SKILL.md");
    const input = tool === "MultiEdit"
      ? { tool_name: tool, tool_input: { file_path: file, edits: [] } }
      : { tool_name: tool, tool_input: { notebook_path: file } };
    expect(guard(input).code).toBe(2);
  });

  it("the message for a skill names both folders", () => {
    const r = guard(writeTool(join(dir, ".claude/skills/own/SKILL.md")));
    expect(r.code).toBe(2);
    expect(r.stderr).toContain(".claude/skills/");
    expect(r.stderr).toContain(".agents/skills/");
  });
});
