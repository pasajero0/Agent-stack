/** limit1: `generate` and `init` write the default money limits into a new project's switchboard. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { initCommand } from "../../src/commands/init.js";
import { switchboardCommand } from "../../src/commands/switchboard.js";
import { pinPlatform } from "./pin-platform.js";

vi.mock("@inquirer/prompts", () => ({
  checkbox: vi.fn(async () => []),
  input: vi.fn(async () => ""),
  confirm: vi.fn(async () => false),
}));
vi.mock("../../src/claude/provider.js", () => ({
  detect: vi.fn(async () => ({ installed: true, displayName: "Claude Code", version: "test" })),
  install: vi.fn(async () => undefined),
}));

pinPlatform();

const LIMITS = { task: 5, docs: 2, spec: 10, plan: 10, epic: 10, "story-end": 5 };
const dirs: string[] = [];
let project: string;

const readBoard = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(project, ".agents", "switchboard", name), "utf-8")) as Record<string, unknown>;

function limitsOf(workflows: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(LIMITS).map((n) => [n, (workflows[n] as Record<string, unknown>)["limitUsd"]]));
}

async function printedBySwitchboard(): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const code = await switchboardCommand({}, { projectDir: project, out: (l) => lines.push(l) });
  return { code, lines };
}

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "limit1-defaults-"));
  dirs.push(project);
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("limit1: the default money limits", () => {
  it("limit1 AC-1: generate writes the six limits into workflows.json and 40 into story.json", async () => {
    await generateCommand();
    expect(limitsOf(readBoard("workflows.json"))).toEqual(LIMITS);
    expect(readBoard("story.json")["limitUsd"]).toBe(40);
  });

  it("limit1 AC-1: init writes the six limits into workflows.json and 40 into story.json", async () => {
    await initCommand();
    expect(limitsOf(readBoard("workflows.json"))).toEqual(LIMITS);
    expect(readBoard("story.json")["limitUsd"]).toBe(40);
  });

  it("limit1 AC-1: agent-stack switchboard on a generated project exits 0 and prints no `no limitUsd` line", async () => {
    await generateCommand();
    const { code, lines } = await printedBySwitchboard();
    expect(code).toBe(0);
    expect(lines.filter((l) => l.includes("no limitUsd"))).toEqual([]);
  });
});
