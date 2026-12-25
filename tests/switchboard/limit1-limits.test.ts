/** limit1 AC-1, AC-8: the key `limitUsd` of a workflow and of story.json: the shape, the board, and the refusals of start, resume and story. */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startCommand } from "../../src/commands/start.js";
import { loadBoard } from "../../src/switchboard/load.js";
import { put, quiet, repo, workflows, writes, type Play } from "../runner/cycle-fixtures.js";
import { board, cleanProjects, ROLES, type Json } from "../runner/fixtures.js";
import { launch, resume } from "../runner/resume-fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "../runner/role-fixtures.js";
import { PLAN_ID, storyRepo, story, task } from "../runner/story-fixtures.js";

const made: string[] = [];

afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

const STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "commit" }];
const STORY: Json = { after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task", fixes: 1 };
const TASK_STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"] }, { step: "commit" }];
const WORKFLOWS: Json = { task: { attempts: 2, steps: TASK_STEPS }, plan: { steps: STEPS }, "story-end": { steps: [{ step: "review", role: "code-reviewer" }] } };
const INDEX: Json = { workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" };

/** A project with a workflows file and a story file, made in a temp folder. */
function withFiles(workflowsJson: Json, storyJson: Json): string {
  const dir = mkdtempSync(join(tmpdir(), "limit1-"));
  made.push(dir);
  const files: Record<string, Json> = {
    "switchboard.json": INDEX,
    "workflows.json": workflowsJson,
    "roles.json": ROLES,
    "story.json": storyJson,
  };
  for (const [name, data] of Object.entries(files)) {
    const path = join(dir, ".agents/switchboard", name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(data));
  }
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude/gates.json"), JSON.stringify({ commands: { test: "x" } }));
  return dir;
}

const withWorkflow = (limitUsd: unknown): Json => ({ ...WORKFLOWS, task: { attempts: 2, steps: TASK_STEPS, limitUsd } });

const MISTAKES: [string, unknown, string][] = [
  ["a text", "5", "must be a number"],
  ["zero", 0, "must be 0.01 or more"],
  ["a negative number", -1, "must be 0.01 or more"],
  ["0.001", 0.001, "must be 0.01 or more"],
];

describe("limit1 AC-1: limitUsd is accepted", () => {
  it("limit1 AC-1: a workflow and a story.json with limitUsd 5 pass the switchboard command, and the board holds 5", async () => {
    const dir = withFiles(withWorkflow(5), { ...STORY, limitUsd: 5 });
    const r = await board(dir);
    expect(r.code, r.text).toBe(0);
    const loaded = loadBoard(dir);
    expect(loaded.mistakes).toEqual([]);
    expect(loaded.board?.workflows.get("task")?.limitUsd).toBe(5);
    expect(loaded.board?.story?.limitUsd).toBe(5);
  });

  it("limit1 AC-1: with no key, the board has no limitUsd", () => {
    const loaded = loadBoard(withFiles(WORKFLOWS, STORY));
    expect(loaded.mistakes).toEqual([]);
    expect(loaded.board?.workflows.get("task")).not.toHaveProperty("limitUsd");
    expect(loaded.board?.story).not.toHaveProperty("limitUsd");
  });
});

describe("limit1 AC-8: a wrong limitUsd is one mistake line", () => {
  it.each(MISTAKES)("limit1 AC-8: a workflow with limitUsd as %s", async (_what, value, why) => {
    const r = await board(withFiles(withWorkflow(value), STORY));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual([`workflows.json: task.limitUsd: ${why}`]);
  });

  it.each(MISTAKES)("limit1 AC-8: a story.json with limitUsd as %s", async (_what, value, why) => {
    const r = await board(withFiles(WORKFLOWS, { ...STORY, limitUsd: value }));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual([`story.json: limitUsd: ${why}`]);
  });
});

describe("limit1 AC-8: start, resume and story refuse a wrong limitUsd", () => {
  it("limit1 AC-8: start is refused with the mistake line, and no role is called", async () => {
    const dir = roleRepo({ workflows: workflows(STEPS, { limitUsd: "5" }) });
    const f = fake([doneWith(), reviewWith()]);
    const lines: string[] = [];
    const code = await startCommand("task", "Write the work file", { verify: "grep -q good work.txt" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("workflows.json: task.limitUsd: must be a number");
    expect(f.log()).toHaveLength(0);
    expect(existsSync(join(dir, ".claude", "tmp", "workflow-runs"))).toBe(false);
  });

  it("limit1 AC-8: resume of a stopped run is refused with the mistake line, and no role is called", async () => {
    const dir = repo();
    const writing: Play = () => (put(dir, "by-reader.txt", "x\n"), { kind: "ok" });
    const first = await launch(dir, { implementer: [writes(dir)], "code-reviewer": [writing] });
    expect(first.answer.kind).toBe("stop");
    put(dir, ".agents/switchboard/workflows.json", JSON.stringify(workflows(STEPS, { limitUsd: 0 })));
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(1);
    expect(r.text).toContain("workflows.json: task.limitUsd: must be 0.01 or more");
    expect(r.calls).toHaveLength(0);
  });

  it("limit1 AC-8: story is refused with the mistake line, and no role is called", async () => {
    const dir = await storyRepo();
    put(dir, ".agents/switchboard/story.json", JSON.stringify({ ...STORY, limitUsd: -1 }));
    const r = await story(dir, [...task(1), ...task(2), reviewWith()], {}, {}, PLAN_ID);
    expect(r.code).toBe(1);
    expect(r.text).toContain("story.json: limitUsd: must be 0.01 or more");
    expect(r.log).toHaveLength(0);
  });
});
