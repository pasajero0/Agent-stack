/** story1 AC-4: `generate`, `init` and `update` and the story file of the default switchboard. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installSwitchboard } from "../../src/claude/switchboard-default.js";
import { unnamedLines } from "../../src/claude/switchboard-missing.js";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { onlyVerifySteps } from "../../src/checks/step-commands.js";
import { loadBoard } from "../../src/switchboard/load.js";
import { checkRules } from "../../src/switchboard/rules.js";
import { snapshot } from "../runner/fixtures.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform();

const ROOT = join(import.meta.dirname, "..", "..");
const dirs: string[] = [];
let project: string;
let printed: string[];
const board = (rel = ""): string => join(project, ".agents/switchboard", rel);
const json = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "story-default-"));
  dirs.push(project);
  vi.spyOn(process, "cwd").mockReturnValue(project);
  printed = [];
  const grab = (...a: unknown[]): void => {
    printed.push(a.map(String).join(" "));
  };
  vi.spyOn(console, "log").mockImplementation(grab);
  vi.spyOn(console, "error").mockImplementation(grab);
  vi.spyOn(console, "warn").mockImplementation(grab);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A project whose `.claude/gates.json` has these commands, as `init` would find them. */
function withCommands(commands: Record<string, unknown>): void {
  mkdirSync(join(project, ".claude"), { recursive: true });
  writeFileSync(join(project, ".claude/gates.json"), JSON.stringify({ commands }));
}

describe("story1 AC-4: generate and init write the story file", () => {
  it("story1 AC-4: generate writes story.json, the key `story` of the index, the workflow story-end and the schema", async () => {
    await generateCommand();
    expect(json(board("switchboard.json"))["story"]).toBe("./story.json");
    expect(Object.keys(json(board("story.json")))[0]).toBe("$schema");
    expect(json(board("story.json"))["$schema"]).toBe("./schema/story.schema.json");
    expect(Object.keys(json(board("workflows.json")))).toContain("story-end");
    expect(readFileSync(board("schema/story.schema.json"))).toEqual(readFileSync(join(ROOT, "templates/switchboard/story.schema.json")));
  });

  it("story1 AC-4: the default story-end is review by code-reviewer, then checks with test; no onRed, no commit", async () => {
    withCommands({ test: "t" });
    await installSwitchboard(project);
    const steps = (json(board("workflows.json"))["story-end"] as { steps: unknown[] }).steps;
    expect(steps).toEqual([{ step: "review", role: "code-reviewer" }, { step: "checks", run: ["test"] }]);
  });

  it("story1 AC-4: what generate writes is a switchboard with no mistake and no warning", async () => {
    await generateCommand();
    const { board: loaded, mistakes } = loadBoard(project);
    expect(mistakes).toEqual([]);
    expect(checkRules(loaded!)).toEqual({ mistakes: [], warnings: [] });
  });

  it("story1 AC-4: a command that is empty in the project is left out of atEnd and of story-end", async () => {
    withCommands({ lint: "l", test: "  " });
    await installSwitchboard(project);
    const story = json(board("story.json"));
    expect(story["atEnd"]).toEqual([]);
    const steps = (json(board("workflows.json"))["story-end"] as { steps: { step: string }[] }).steps;
    expect(steps.map((s) => s.step)).toEqual(["review"]);
    const { board: loaded, mistakes } = loadBoard(project);
    expect(mistakes).toEqual([]);
    expect(checkRules(loaded!)).toEqual({ mistakes: [], warnings: [] });
  });

  it("story1 AC-4: with a filled test command, atEnd keeps `test`", async () => {
    withCommands({ test: "t" });
    await installSwitchboard(project);
    expect(json(board("story.json"))["atEnd"]).toEqual(["test"]);
  });
});

describe("story1 AC-4: update", () => {
  /** A switchboard of an older version: the four files, no key `story`, no workflow `story-end`. */
  async function oldBoard(): Promise<void> {
    await generateCommand();
    const index = json(board("switchboard.json"));
    delete index["story"];
    writeFileSync(board("switchboard.json"), JSON.stringify(index, null, 2) + "\n");
    const workflows = json(board("workflows.json"));
    delete workflows["story-end"];
    writeFileSync(board("workflows.json"), JSON.stringify(workflows, null, 2) + "\n");
    rmSync(board("story.json"));
    rmSync(board("schema/story.schema.json"));
  }

  it("story1 AC-4: update changes no file of an existing switchboard but schema/, and names the key and the workflow", async () => {
    await oldBoard();
    const before = snapshot(board());
    printed = [];
    await updateCommand();
    const after = snapshot(board());
    const changed = Object.keys(after).filter((k) => before[k] !== after[k]);
    expect(changed).toEqual(["schema/story.schema.json"]);
    expect(existsSync(board("story.json"))).toBe(false);
    const said = printed.join("\n");
    expect(said).toContain("the default has a story file (the key story, with the workflow story-end); your switchboard.json names none");
    expect(said).toContain('the default has workflow "story-end" (review→checks); yours has none');
  });

  it("story1 AC-4: unnamedLines names the missing key and the missing workflow, each once", async () => {
    await oldBoard();
    const lines = unnamedLines(project);
    expect(lines.filter((l) => l.includes("story file"))).toHaveLength(1);
    expect(lines.filter((l) => l.includes('workflow "story-end"'))).toHaveLength(1);
  });

  it("story1 AC-4: a switchboard that has the key and the workflow gets no line about them", async () => {
    await generateCommand();
    expect(unnamedLines(project)).toEqual([]);
  });
});

describe("story1 AC-10: the default switchboard is not refused for its fix workflow", () => {
  it("story1 AC-10: the board that generate and update write for a project with a test command has no step in the fix workflow that runs only task-verify, with the commands of atEnd left out", async () => {
    withCommands({ test: "pnpm test" });
    await installSwitchboard(project);
    const loaded = loadBoard(project).board;
    expect(loaded?.story).not.toBeNull();
    const story = loaded!.story!;
    const fix = loaded!.workflows.get(story.fix)!;
    expect(onlyVerifySteps(fix, { leaveOut: story.atEnd, task: { verify: "" } })).toEqual([]);
    expect(checkRules(loaded!).mistakes).toEqual([]);
  });

  it("story1 AC-10: the board of this repository, when it has a story, is not refused either", () => {
    const loaded = loadBoard(ROOT).board;
    if (loaded?.story === null || loaded === null) return;
    const fix = loaded.workflows.get(loaded.story.fix)!;
    expect(onlyVerifySteps(fix, { leaveOut: loaded.story.atEnd, task: { verify: "" } })).toEqual([]);
  });
});
