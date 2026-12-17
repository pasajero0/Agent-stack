/** Brief 23b: what another project gets with 0.7.0 — the commands that came later, the personal harness, the folder, the role texts. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "../child-env.js";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { switchboardCommand } from "../../src/commands/switchboard.js";
import { printNextSteps } from "../../src/commands/next-steps.js";
import { laterCommandLines } from "../../src/claude/switchboard-default.js";
import { specAcIds } from "../../src/run/adapters/run/plan-file.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform();

const ROOT = join(import.meta.dirname, "..", "..");
const COLOUR = new RegExp("\\u001b\\[[0-9;]*m", "g");
const dirs: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "installed-line-"));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

let printed: string[] = [];
const said = (): string => printed.join("\n");
beforeEach(() => {
  printed = [];
  const grab = (...a: unknown[]): void => {
    printed.push(a.map(String).join(" ").replace(COLOUR, ""));
  };
  vi.spyOn(console, "log").mockImplementation(grab);
  vi.spyOn(console, "error").mockImplementation(grab);
  vi.spyOn(console, "warn").mockImplementation(grab);
});
afterEach(() => vi.restoreAllMocks());

/** Fills commands of gates.json of the project (the file is the human's: a test may write it). */
function setCommands(project: string, commands: Record<string, unknown>): void {
  const path = join(project, ".claude", "gates.json");
  const gates = JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
  gates["commands"] = { ...(gates["commands"] as Record<string, unknown>), ...commands };
  writeFileSync(path, JSON.stringify(gates, null, 2));
}

describe("item 2: a command filled after init is said, never written", () => {
  let project: string;
  beforeEach(async () => {
    project = fresh();
    vi.spyOn(process, "cwd").mockReturnValue(project);
    await generateCommand(); // an empty project: no test, lint or related command
  });

  it("no filled command that the default runs and the project does not: no line", () => {
    expect(laterCommandLines(project)).toEqual([]);
  });

  it("a filled test command: one line with the command, the workflows of the default that run it, and what to do", () => {
    setCommands(project, { test: "pnpm test" });
    const lines = laterCommandLines(project);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"test"');
    expect(lines[0]).toContain('"task"');
    expect(lines[0]).toContain('"docs"');
    expect(lines[0]).toContain("workflows.json");
  });

  it("one line for each filled command", () => {
    setCommands(project, { test: "pnpm test", lint: "eslint {file}", related: "vitest related {files}" });
    expect(laterCommandLines(project)).toHaveLength(3);
  });

  it("a command that a workflow of the project runs gets no line", () => {
    setCommands(project, { test: "pnpm test" });
    const path = join(project, ".agents/switchboard/workflows.json");
    const wf = JSON.parse(readFileSync(path, "utf-8")) as Record<string, { steps: { step: string; run?: string[] }[] }>;
    wf["task"]!.steps.splice(1, 0, { step: "checks", run: ["test"] });
    writeFileSync(path, JSON.stringify(wf));
    expect(laterCommandLines(project)).toEqual([]);
  });

  it("update prints the line and writes nothing into the switchboard", async () => {
    setCommands(project, { test: "pnpm test" });
    const before = readFileSync(join(project, ".agents/switchboard/workflows.json"), "utf-8");
    printed = [];
    await updateCommand();
    expect(said()).toContain('"test"');
    expect(said()).toContain("workflows.json");
    expect(readFileSync(join(project, ".agents/switchboard/workflows.json"), "utf-8")).toBe(before);
  });

  it("agent-stack switchboard prints the line after the workflows, and the exit code stays 0", async () => {
    setCommands(project, { test: "pnpm test" });
    const out: string[] = [];
    const code = await switchboardCommand({}, { projectDir: project, out: (l) => out.push(l) });
    expect(code).toBe(0);
    expect(out.some((l) => l.includes('"test"') && l.includes("workflows.json"))).toBe(true);
  });

  it("the diagram stays pure Mermaid text", async () => {
    setCommands(project, { test: "pnpm test" });
    const out: string[] = [];
    await switchboardCommand({ diagram: true }, { projectDir: project, out: (l) => out.push(l) });
    expect(out.some((l) => l.includes("workflows.json"))).toBe(false);
  });
});

describe("item 3 and item 1: the next steps", () => {
  it("name /.agents/ beside /.claude/ and /CLAUDE.md, and the runner", () => {
    printNextSteps();
    const text = said();
    expect(text).toContain("/.claude/");
    expect(text).toContain("/CLAUDE.md");
    expect(text).toContain("/.agents/");
    expect(text).toContain("agent-stack start");
  });
});

describe("item 5: a folder that is not the root of its repository", () => {
  const git = (cwd: string, ...args: string[]): void => void execFileSync("git", args, { cwd, stdio: "ignore" });

  it("generate in a sub-folder warns once", async () => {
    const repo = fresh();
    git(repo, "init", "-q");
    const sub = join(repo, "packages", "a");
    mkdirSync(sub, { recursive: true });
    vi.spyOn(process, "cwd").mockReturnValue(sub);
    await generateCommand();
    const lines = printed.filter((l) => l.includes("root of the repository"));
    expect(lines).toHaveLength(1);
  });

  it("generate in the root of the repository does not warn", async () => {
    const repo = fresh();
    git(repo, "init", "-q");
    vi.spyOn(process, "cwd").mockReturnValue(repo);
    await generateCommand();
    expect(said()).not.toContain("root of the repository");
  });

  it("a folder with no repository at all does not warn", async () => {
    const project = fresh();
    vi.spyOn(process, "cwd").mockReturnValue(project);
    await generateCommand();
    expect(said()).not.toContain("root of the repository");
  });
});

describe("item 9: the folder of the acceptance marks exists after generate and update", () => {
  it("generate makes .agents/accepted/", async () => {
    const project = fresh();
    vi.spyOn(process, "cwd").mockReturnValue(project);
    await generateCommand();
    expect(existsSync(join(project, ".agents/accepted"))).toBe(true);
  });

  it("update makes it for an old harness that has none", async () => {
    const project = fresh();
    vi.spyOn(process, "cwd").mockReturnValue(project);
    await generateCommand();
    rmSync(join(project, ".agents/accepted"), { recursive: true });
    await updateCommand();
    expect(existsSync(join(project, ".agents/accepted"))).toBe(true);
  });

  it("update --dry-run makes nothing", async () => {
    const project = fresh();
    vi.spyOn(process, "cwd").mockReturnValue(project);
    await generateCommand();
    rmSync(join(project, ".agents/accepted"), { recursive: true });
    await updateCommand({ dryRun: true });
    expect(existsSync(join(project, ".agents/accepted"))).toBe(false);
  });
});

describe("item 4: the implementer can tell which program calls it", () => {
  const text = readFileSync(join(ROOT, "templates/claude/agents/implementer.md"), "utf-8");
  const driverPrompt = readFileSync(join(ROOT, "src/run/adapters/prompts/prompts-task.ts"), "utf-8");
  const runnerPrompt = readFileSync(join(ROOT, "src/roles/prompt.ts"), "utf-8");

  it("has a section for the runner, and keeps the one for the old driver (the old prompt needs it)", () => {
    expect(text).toMatch(/^## Under the runner/m);
    expect(text).toMatch(/^## Under the driver[ \t]*$/m);
  });

  it("names a sentence of each prompt as the sign, and both sentences are in the prompts", () => {
    const runnerSign = "one step of a workflow that the runner runs";
    const driverSign = "The driver has created the branch";
    expect(text).toContain(`"${runnerSign}`);
    expect(text).toContain(`"${driverSign}`);
    expect(runnerPrompt).toContain(runnerSign);
    expect(driverPrompt).toContain(driverSign);
  });

  it("names the one exception with the phrase that write-rules.ts uses", () => {
    const phrase = "A human allowed you to change these old test files";
    const section = text.slice(text.indexOf("## Under the runner"));
    expect(readFileSync(join(ROOT, "src/roles/write-rules.ts"), "utf-8")).toContain(phrase);
    expect(section).toContain(`"${phrase}`);
  });

  // Facts, not wording: each name that the section uses is tied to the source that gives it.
  it("names the status that the program reads, and a workflow that the default switchboard has", () => {
    const section = text.slice(text.indexOf("## Under the runner"));
    expect(readFileSync(join(ROOT, "src/roles/answer.ts"), "utf-8")).toContain("TEST_CONFLICT");
    expect(section).toContain("TEST_CONFLICT");
    const workflows = JSON.parse(readFileSync(join(ROOT, "templates/switchboard/default/workflows.json"), "utf-8")) as Record<string, unknown>;
    expect(Object.keys(workflows)).toContain("docs");
    expect(section).toContain("`docs`");
  });
});

describe("item 7: the form of a criterion", () => {
  const lineOf = (file: string, pattern: RegExp): string => {
    const found = readFileSync(join(ROOT, "templates/claude/agents", file), "utf-8").match(pattern)?.[0];
    if (found === undefined) throw new Error(`${file} has no sample criterion line`);
    return found;
  };

  it("the sample line of spec-writer is a criterion for the program's own parser", () => {
    // The sample is the text between the first pair of backticks after "starts exactly".
    const sample = lineOf("spec-writer.md", /(?<=starts exactly `)- \*\*AC-1:\*\*(?= `)/);
    expect(specAcIds(`${sample} the outcome\n`)).toEqual(["AC-1"]);
  });

  it("the form that line-spec-reviewer names is read as a criterion, and the forms it calls no criterion are not", () => {
    const form = lineOf("line-spec-reviewer.md", /(?<=starts `)- \*\*AC-n:\*\*(?= `)/).replace("AC-n", "AC-2");
    expect(specAcIds(`${form} x\n`)).toEqual(["AC-2"]);
    expect(specAcIds("| AC-1 | x |\n# AC-1\nAC-1. x\n- AC-1: x\n")).toEqual([]);
  });
});
