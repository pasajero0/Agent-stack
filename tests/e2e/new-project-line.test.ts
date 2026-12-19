/** Brief 18b: a project that `generate` just set up passes its own checks and starts the runner, with no linter and no generator. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { switchboardCommand } from "../../src/commands/switchboard.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer } from "../../src/runner/types.js";
import { git, put, ok } from "../runner/cycle-fixtures.js";
import { pinPlatform } from "../claude/pin-platform.js";

pinPlatform();

const dirs: string[] = [];
let dir: string;

/** A fresh project of its own for each test: no test depends on the run of another. */
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "new-project-line-"));
  dirs.push(dir);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "fresh", scripts: {} }));
  writeFileSync(join(dir, ".gitignore"), ".agents/\n.claude/\n");
  git(dir, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git(dir, "config", k!, v!);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: start");
  await generateCommand(); // on main: the base branch it detects is main
  git(dir, "checkout", "-q", "-b", "feat/x");
  git(dir, "add", "-A"); // CLAUDE.md and CODEMAP.md are the project's: a human commits them before a run
  git(dir, "commit", "-q", "-m", "chore: agent-stack");
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** One run of the runner with a fake implementer that writes the work file. */
async function start(): Promise<{ answer: Answer; calls: string[] }> {
  const calls: string[] = [];
  const answer = await runWorkflow(
    { projectDir: dir, workflow: "task", task: { id: "t1", text: "Write the work file", verify: "grep -q good work.txt" } },
    {
      callRole: async (call) => {
        calls.push(call.name);
        if (call.name === "implementer") {
          put(dir, "work.txt", "good\n");
          return { kind: "ok", commit: { type: "feat", subject: "add the work" } };
        }
        return ok;
      },
    },
  );
  return { answer, calls };
}

describe("a new project: no linter, no generator", () => {
  it("agent-stack switchboard exits 0", async () => {
    const lines: string[] = [];
    const code = await switchboardCommand({}, { projectDir: dir, out: (l) => lines.push(l) });
    expect(lines.join("\n")).not.toContain("empty");
    expect(code).toBe(0);
  });

  it("the start of the runner is not refused for an empty command: the fake role is called", async () => {
    const { answer, calls } = await start();
    expect(answer.kind, JSON.stringify(answer)).toBe("done");
    expect(calls).toContain("implementer");
  });

  it("the schema folder is there, and neither the check nor the copy of its own run reads it as a switchboard file", async () => {
    expect(readdirSync(join(dir, ".agents/switchboard/schema")).sort()).toEqual([
      "gates.schema.json",
      "roles.schema.json",
      "story.schema.json",
      "switchboard.schema.json",
      "workflows.schema.json",
    ]);
    const { answer } = await start();
    expect(answer.kind, JSON.stringify(answer)).toBe("done");
    expect(readdirSync(join(dir, ".claude/tmp/workflow-runs/t1/switchboard")).sort()).toEqual([
      "gates.json",
      "roles.json",
      "story.json",
      "switchboard.json",
      "workflows.json",
    ]);
  });
});
