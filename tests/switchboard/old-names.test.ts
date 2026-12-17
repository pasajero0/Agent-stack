import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";
import { unnamedLines } from "../../src/claude/switchboard-missing.js";
import { startCommand } from "../../src/commands/start.js";
import { loadBoard } from "../../src/switchboard/load.js";
import { board, cleanProjects, project, ROLES, WORKFLOWS } from "../runner/fixtures.js";

afterEach(cleanProjects);

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A project with an old switchboard: the file `pipelines.json`, and an index that has the old key or names the old file. */
function oldBoard(index: object, oldFile = true): string {
  const dir = mkdtempSync(join(tmpdir(), "old-board-"));
  made.push(dir);
  mkdirSync(join(dir, ".agents/switchboard"), { recursive: true });
  writeFileSync(join(dir, ".agents/switchboard/switchboard.json"), JSON.stringify(index));
  if (oldFile) writeFileSync(join(dir, ".agents/switchboard/pipelines.json"), JSON.stringify(WORKFLOWS));
  writeFileSync(join(dir, ".agents/switchboard/roles.json"), JSON.stringify(ROLES));
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"]]) {
    spawnSync("git", args, { cwd: dir });
  }
  return dir;
}

const OLD_KEY = { pipelines: "./pipelines.json", roles: "./roles.json" };
const OLD_FILE = { workflows: "./pipelines.json", roles: "./roles.json" };
const RENAME = /rename/;

describe("an old switchboard is refused with one line that says what to rename (point 6)", () => {
  it.each([
    ["the old key", OLD_KEY, 'the key "pipelines" is now "workflows"'],
    ["the old file", OLD_FILE, 'the file "pipelines.json" is now "workflows.json"'],
  ])("loadBoard: %s gives one mistake and no board", (_what, index, text) => {
    const { board: b, mistakes } = loadBoard(oldBoard(index));
    expect(b).toBeNull();
    expect(mistakes).toHaveLength(1);
    expect(mistakes[0]).toContain(text);
    expect(mistakes[0]).toMatch(RENAME);
  });

  it("agent-stack switchboard: exit 1 and that one line", async () => {
    const r = await board(oldBoard(OLD_KEY));
    expect(r.code).toBe(1);
    expect(r.lines.filter((l) => RENAME.test(l))).toHaveLength(1);
  });

  it("agent-stack start: refused before any role is called, with that line", async () => {
    const lines: string[] = [];
    const code = await startCommand("task", "x", {}, { projectDir: oldBoard(OLD_KEY), out: (l) => lines.push(l) });
    expect(code).toBe(1);
    expect(lines.join("\n")).toMatch(RENAME);
    expect(lines.join("\n")).toContain('the key "pipelines" is now "workflows"');
  });

  it("agent-stack update: the same line, once, in the lines about the switchboard", () => {
    const lines = unnamedLines(oldBoard(OLD_KEY));
    expect(lines.filter((l) => RENAME.test(l))).toHaveLength(1);
    expect(lines[0]).toContain('the key "pipelines" is now "workflows"');
  });

  it("the index names workflows.json, the file is missing and pipelines.json lies there: one rename line, nothing else", () => {
    const dir = oldBoard({ workflows: "./workflows.json", roles: "./roles.json" });
    const { board: b, mistakes } = loadBoard(dir);
    expect(b).toBeNull();
    expect(mistakes).toHaveLength(1);
    expect(mistakes[0]).toContain('the file "pipelines.json" is now "workflows.json"');
    expect(unnamedLines(dir)).toEqual(mistakes);
  });

  it("the index names workflows.json, the file is missing and no old file lies there: the plain missing-file line stays", () => {
    const dir = oldBoard({ workflows: "./workflows.json", roles: "./roles.json" }, false);
    expect(loadBoard(dir).mistakes.join("\n")).toMatch(/workflows.json.*(missing|not exist|no such)/i);
  });

  it("a new switchboard is not refused", () => {
    const { board: b, mistakes } = loadBoard(project());
    expect(mistakes).toEqual([]);
    expect(b).not.toBeNull();
  });
});
