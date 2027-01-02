/** Brief 18b: the default switchboard and the role texts of the runner are installed by generate, init and update. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultFiles, installSwitchboard, writeSchemas } from "../../src/claude/switchboard-default.js";
import { unnamedLines } from "../../src/claude/switchboard-missing.js";
import { loadBoard } from "../../src/switchboard/load.js";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform();

const ROOT = join(import.meta.dirname, "..", "..");
const ROLE_TEXTS = ["doc-writer", "spec-writer", "line-spec-reviewer", "plan-writer", "plan-reviewer"];
const BOARD_FILES = ["switchboard.json", "workflows.json", "roles.json", "gates.json"];
/** The files of the default: the four of this repo's own switchboard, and the story file, which this repo's folder does not hold yet. */
const DEFAULT_FILES = [...BOARD_FILES, "story.json"];
const STORY_LINE = "switchboard: the default has a story file (the key story, with the workflow story-end); your switchboard.json names none — add it by hand if you want it";

type Steps = { step: string; run?: string[]; role?: string; onRed?: string }[];
const stepsOf = (p: unknown, name: string): Steps => (p as Record<string, { steps: Steps }>)[name]!.steps;
const defaultWorkflows = (): unknown => JSON.parse(readFileSync(join(ROOT, "templates/switchboard/default/workflows.json"), "utf-8"));

describe("the role texts of the runner", () => {
  it.each(ROLE_TEXTS)("%s: the template is a role text with a name, a model and an effort", (name) => {
    const text = readFileSync(join(ROOT, "templates/claude/agents", `${name}.md`), "utf-8");
    expect(/^name: (.+)$/m.exec(text)![1]).toBe(name);
    expect(text).toMatch(/^model: (opus|sonnet)$/m);
    expect(text).toMatch(/^effort: (medium|high)$/m);
  });
});

const made: string[] = [];
afterAll(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** The workflows that `defaultFiles` makes from a default folder whose workflows file is `workflows`, for the commands given. */
function adaptWorkflows(workflows: unknown, commands: Record<string, unknown>): unknown {
  const dir = mkdtempSync(join(tmpdir(), "board-default-"));
  made.push(dir);
  for (const n of DEFAULT_FILES) writeFileSync(join(dir, n), readFileSync(join(ROOT, "templates/switchboard/default", n)));
  writeFileSync(join(dir, "workflows.json"), JSON.stringify(workflows));
  const file = defaultFiles(commands, dir).find((f) => f.path.endsWith("/workflows.json"))!;
  return JSON.parse(file.content);
}

describe("the default switchboard in the templates", () => {
  const parsed = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;

  it.each(BOARD_FILES)("%s is the same as in this repo, but for its $schema key", (name) => {
    // This repository leaves the full tests to CI, so its `story-end` differs on purpose: the key `story` and the workflow `story-end`
    // are left out on both sides. The test is green before and after they are added to this repository's own switchboard.
    // In workflows.json the key `limitUsd` of a workflow and the name `test` in the checks step of `task` are left out on both sides too.
    // The trial of speed of 25/12 adds three more, left out on both sides: the key `attempts` of `task`, the step `related` of `task`,
    // and the name `test` in the checks step of `docs`.
    const withoutTest = (steps: Steps): Steps => steps.map((s) => (s.step === "checks" && s.run ? { ...s, run: s.run.filter((r) => r !== "test") } : s));
    const leaveWorkflow = (name: string, { limitUsd: _l, ...wf }: Record<string, unknown>): Record<string, unknown> => {
      if (name === "docs") return { ...wf, steps: withoutTest(wf["steps"] as Steps) };
      if (name !== "task") return wf;
      const { attempts: _a, ...task } = wf;
      return { ...task, steps: withoutTest((task["steps"] as Steps).filter((s) => s.step !== "related")) };
    };
    // In roles.json the role `acceptance-writer` is left out on both sides: this repository has it for the hidden step of its own `story-end`.
    const leave = ({ $schema: _s, story: _story, "story-end": _end, ...rest }: Record<string, unknown>): Record<string, unknown> =>
      name === "roles.json" ? Object.fromEntries(Object.entries(rest).filter(([n]) => n !== "acceptance-writer")) : name !== "workflows.json" ? rest : Object.fromEntries(Object.entries(rest).map(([n, wf]) => [n, leaveWorkflow(n, wf as Record<string, unknown>)]));
    expect(leave(parsed(join(ROOT, "templates/switchboard/default", name)))).toEqual(leave(parsed(join(ROOT, ".agents/switchboard", name))));
  });

  it.each(BOARD_FILES)("%s has $schema as its first key, pointing into the schema folder", (name) => {
    const file = parsed(join(ROOT, "templates/switchboard/default", name));
    expect(Object.keys(file)[0]).toBe("$schema");
    expect(file["$schema"]).toBe(`./schema/${name.replace(".json", "")}.schema.json`);
  });
});

describe("the order of the checks in the default workflows", () => {
  it("the full test is the last name of its step: the runner stops at the first red command, so lint and task-verify must be tried before the long test", () => {
    for (const [name, wf] of Object.entries(defaultWorkflows() as Record<string, { steps: Steps }>)) {
      if (name === "$schema") continue;
      for (const s of wf.steps) {
        if (s.run?.includes("test")) expect(s.run[s.run.length - 1], `${name}/${s.step}`).toBe("test");
      }
    }
  });
});

describe("adaptWorkflows: a name whose command is empty or missing leaves the run list", () => {
  const full = { test: "t", lint: "l {file}", generate: ["g"], related: "r {files}" };

  it("all commands set: nothing changes", () => {
    expect(adaptWorkflows(defaultWorkflows(), full)).toEqual(defaultWorkflows());
  });

  it("no lint, no generate, no related: only test and task-verify stay, the empty steps go", () => {
    const out = adaptWorkflows(defaultWorkflows(), { test: "t" });
    expect(stepsOf(out, "task").map((s) => s.step)).toEqual(["code", "checks", "norms", "review", "commit"]);
    expect(stepsOf(out, "task")[1]!.run).toEqual(["task-verify", "test"]);
  });

  it("an empty text, a list of empty texts and an empty list count as empty", () => {
    const out = adaptWorkflows(defaultWorkflows(), { test: "  ", lint: [], generate: ["", " "], related: "" });
    expect(stepsOf(out, "task")[1]!.run).toEqual(["task-verify"]);
    expect(stepsOf(out, "docs")[1]!.run).toEqual(["task-verify"]);
  });

  it("task-verify always stays, even when no command is set", () => {
    const out = adaptWorkflows(defaultWorkflows(), {});
    expect(stepsOf(out, "docs")[1]).toEqual({ step: "checks", run: ["task-verify"], onRed: "write" });
  });

  it("an onRed that names a removed step points to the role step before it", () => {
    const workflows = {
      p: { attempts: 2, steps: [
        { step: "code", role: "implementer" },
        { step: "gen", run: ["generate"], onRed: "code" },
        { step: "review", role: "code-reviewer", onRed: "gen" },
        { step: "commit" },
      ] },
    };
    const out = adaptWorkflows(workflows, {});
    expect(stepsOf(out, "p")).toEqual([
      { step: "code", role: "implementer" },
      { step: "review", role: "code-reviewer", onRed: "code" },
      { step: "commit" },
    ]);
  });

  it("an onRed to a removed step with no role step before it is dropped", () => {
    const workflows = { p: { steps: [{ step: "gen", run: ["generate"] }, { step: "check", run: ["test"], onRed: "gen" }, { step: "commit" }] } };
    const out = adaptWorkflows(workflows, { test: "t" });
    expect(stepsOf(out, "p")).toEqual([{ step: "check", run: ["test"] }, { step: "commit" }]);
  });

  it("W4: the target is the nearest kept role step before the removed step, not before the step that names it", () => {
    const workflows = {
      p: { steps: [
        { step: "code", role: "implementer" },
        { step: "gen", run: ["generate"] },
        { step: "review", role: "code-reviewer" },
        { step: "check", run: ["test"], onRed: "gen" },
        { step: "commit" },
      ] },
    };
    const out = adaptWorkflows(workflows, { test: "t" });
    expect(stepsOf(out, "p").find((s) => s.step === "check")!.onRed).toBe("code");
  });

  it("the input is not changed", () => {
    const dir = mkdtempSync(join(tmpdir(), "board-default-"));
    made.push(dir);
    for (const n of DEFAULT_FILES) writeFileSync(join(dir, n), readFileSync(join(ROOT, "templates/switchboard/default", n)));
    const before = readFileSync(join(dir, "workflows.json"), "utf-8");
    defaultFiles({}, dir);
    expect(readFileSync(join(dir, "workflows.json"), "utf-8")).toBe(before);
  });
});

describe("defaultFiles", () => {
  it("names the five files under .agents/switchboard, with the adapted workflows", () => {
    const files = defaultFiles({ test: "t" });
    expect(files.map((f) => f.path).sort()).toEqual(DEFAULT_FILES.map((n) => `.agents/switchboard/${n}`).sort());
    const workflows = files.find((f) => f.path.endsWith("workflows.json"))!;
    expect(stepsOf(JSON.parse(workflows.content), "task").map((s) => s.step)).toEqual(["code", "checks", "norms", "review", "commit"]);
  });
});

describe("unnamedLines: a file of the default that the index of the project does not name", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function withIndex(text: string | null): string {
    const dir = mkdtempSync(join(tmpdir(), "board-index-"));
    dirs.push(dir);
    mkdirSync(join(dir, ".agents/switchboard"), { recursive: true });
    if (text !== null) writeFileSync(join(dir, ".agents/switchboard/switchboard.json"), text);
    return dir;
  }

  const SCHEMA_LINE = "schema: .agents/switchboard/schema/ — read it to see every field";

  it("an index with no gates: the line of the brief, then the schema line", () => {
    const dir = withIndex('{"workflows": "./workflows.json", "roles": "./roles.json"}');
    expect(unnamedLines(dir)).toEqual([
      "switchboard: the default has a gates file (plan after spec); your switchboard.json names none — add it by hand if you want it",
      STORY_LINE,
      SCHEMA_LINE,
    ]);
  });

  it("an index that names all three, files not readable: no line", () => {
    const dir = withIndex('{"workflows": "./a.json", "roles": "./b.json", "gates": "./c.json", "story": "./d.json"}');
    expect(unnamedLines(dir)).toEqual([]);
  });

  it("an index that cannot be read: no line (the switchboard command tells)", () => {
    expect(unnamedLines(withIndex("{"))).toEqual([]);
    expect(unnamedLines(withIndex(null))).toEqual([]);
  });

  function withFiles(files: Record<string, string>): string {
    const dir = withIndex('{"workflows": "./workflows.json", "roles": "./roles.json", "gates": "./gates.json", "story": "./story.json"}');
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, ".agents/switchboard", name), text);
    return dir;
  }

  it("a workflow, a role and a gate of the default that the files of the project lack: one line each", () => {
    const dir = withFiles({
      "workflows.json": '{"$schema": "./schema/workflows.schema.json", "task": {"steps": []}}',
      "roles.json": '{"implementer": {"agent": "claude-code", "model": "sonnet", "writes": []}}',
      "gates.json": "{}",
    });
    const lines = unnamedLines(dir);
    expect(lines).toContain(
      'switchboard: the default has workflow "docs" (write→checks→review→commit); yours has none — add it by hand if you want it',
    );
    expect(lines).toContain('switchboard: the default has role "plan-writer" (opus); yours has none — add it by hand if you want it');
    // the project has no workflow "spec", which the gate names: the line names what the gate needs
    expect(lines).toContain(
      'switchboard: the default has gate "plan" (after spec); it needs workflow "spec", which yours does not have (or under another name) — add it by hand if you want it',
    );
    expect(lines.some((l) => l.includes('workflow "task"'))).toBe(false);
    expect(lines.some((l) => l.includes('role "implementer"'))).toBe(false);
    expect(lines.filter((l) => l === SCHEMA_LINE)).toHaveLength(1);
    expect(lines[lines.length - 1]).toBe(SCHEMA_LINE);
  });

  it("S3: a gate whose workflows the project has gets the plain line", () => {
    const dir = withFiles({
      "workflows.json": JSON.stringify(defaultJson("workflows.json")),
      "roles.json": JSON.stringify(defaultJson("roles.json")),
      "gates.json": "{}",
    });
    expect(unnamedLines(dir)).toEqual([
      'switchboard: the default has gate "plan" (after spec); yours has none — add it by hand if you want it',
      SCHEMA_LINE,
    ]);
  });

  it("S4: an index path with .. is not read and gives no line", () => {
    const dir = withIndex('{"workflows": "../outside.json", "roles": "./roles.json", "gates": "./gates.json", "story": "./story.json"}');
    writeFileSync(join(dir, ".agents/outside.json"), "{}");
    expect(unnamedLines(dir)).toEqual([]);
  });

  it("a file that cannot be parsed gives no line for it, and never throws", () => {
    const dir = withFiles({ "workflows.json": "{", "roles.json": "[1, 2]", "gates.json": '"x"' });
    expect(unnamedLines(dir)).toEqual([]);
  });

  it("nothing missing: no line, no schema line", () => {
    const dir = withFiles({
      "workflows.json": JSON.stringify(defaultJson("workflows.json")),
      "roles.json": JSON.stringify(defaultJson("roles.json")),
      "gates.json": JSON.stringify(defaultJson("gates.json")),
    });
    expect(unnamedLines(dir)).toEqual([]);
  });
});

function defaultJson(name: string): unknown {
  return JSON.parse(readFileSync(join(ROOT, "templates/switchboard/default", name), "utf-8"));
}

describe("the schema files beside the switchboard", () => {
  const SCHEMAS = ["switchboard", "workflows", "roles", "gates", "story"];
  const dirs: string[] = [];
  let project: string;
  const schema = (n: string): string => join(project, ".agents/switchboard/schema", `${n}.schema.json`);
  let printed: string[] = [];
  const COLOUR = new RegExp("\\u001b\\[[0-9;]*m", "g");
  const said = (): string => printed.join("\n");

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "board-schema-"));
    dirs.push(project);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    printed = [];
    const grab = (...a: unknown[]): void => {
      printed.push(a.map(String).join(" ").replace(COLOUR, ""));
    };
    vi.spyOn(console, "log").mockImplementation(grab);
    vi.spyOn(console, "error").mockImplementation(grab);
    vi.spyOn(console, "warn").mockImplementation(grab);
  });

  /** The numbers of the line `Harness updated: A added, C changed, R removed, U unchanged`. */
  function counts(): { added: number; changed: number; unchanged: number } {
    const m = /Harness updated: (\d+) added, (\d+) changed, \d+ removed, (\d+) unchanged/.exec(said());
    if (m === null) throw new Error(`no summary line in: ${said()}`);
    return { added: Number(m[1]), changed: Number(m[2]), unchanged: Number(m[3]) };
  }

  it("S1: update writes a schema file only when its bytes differ, and says so only for those", async () => {
    await generateCommand();
    printed = [];
    await updateCommand();
    expect(said()).not.toContain("schema/");
    const clean = counts();
    rmSync(schema("roles"));
    writeFileSync(schema("gates"), "{}");
    printed = [];
    await updateCommand();
    expect(said()).toContain(".agents/switchboard/schema/roles.schema.json");
    expect(said()).toContain(".agents/switchboard/schema/gates.schema.json");
    expect(said()).not.toContain("schema/workflows.schema.json");
    expect(counts()).toEqual({ added: clean.added + 1, changed: clean.changed + 1, unchanged: clean.unchanged - 2 });
  });

  it("S1: the dry run lists the schema files it would write, and writes none", async () => {
    await generateCommand();
    rmSync(schema("roles"));
    writeFileSync(schema("gates"), "{}");
    printed = [];
    await updateCommand({ dryRun: true });
    expect(printed).toContain("  + .agents/switchboard/schema/roles.schema.json");
    expect(printed).toContain("  ~ .agents/switchboard/schema/gates.schema.json");
    expect(printed.some((l) => l.includes("schema/workflows.schema.json"))).toBe(false);
    expect(existsSync(schema("roles"))).toBe(false);
  });

  it("W3: a schema folder that is a link is not written through, and one line names it", async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), "board-elsewhere-"));
    dirs.push(elsewhere);
    mkdirSync(join(project, ".agents/switchboard"), { recursive: true });
    symlinkSync(elsewhere, join(project, ".agents/switchboard/schema"));
    await writeSchemas(project);
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(printed.filter((l) => l.includes(".agents/switchboard/schema") && l.includes("link"))).toHaveLength(1);
  });

  it("W3: a schema file that is a link is skipped, the others are written", async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), "board-elsewhere-"));
    dirs.push(elsewhere);
    mkdirSync(join(project, ".agents/switchboard/schema"), { recursive: true });
    writeFileSync(join(elsewhere, "target.json"), "mine");
    symlinkSync(join(elsewhere, "target.json"), schema("roles"));
    await writeSchemas(project);
    expect(readFileSync(join(elsewhere, "target.json"), "utf-8")).toBe("mine");
    expect(existsSync(schema("gates"))).toBe(true);
    expect(said()).toContain("roles.schema.json");
  });

  it("W3: .agents that is a link: the default is not installed through it", async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), "board-elsewhere-"));
    dirs.push(elsewhere);
    symlinkSync(elsewhere, join(project, ".agents"));
    expect(await installSwitchboard(project)).toEqual([]);
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(said()).toContain(".agents");
  });

  it("W6: a workflows.json of the human is never touched by update, with or without --force", async () => {
    await generateCommand();
    const mine = '{ "my-workflow": { "steps": [ { "step": "commit" } ] } }\n';
    writeFileSync(join(project, ".agents/switchboard/workflows.json"), mine);
    await updateCommand();
    expect(readFileSync(join(project, ".agents/switchboard/workflows.json"), "utf-8")).toBe(mine);
    await updateCommand({ force: true });
    expect(readFileSync(join(project, ".agents/switchboard/workflows.json"), "utf-8")).toBe(mine);
  });

  it("S5: an index that names a file under schema/ gets one message", async () => {
    await generateCommand();
    writeFileSync(join(project, ".agents/switchboard/switchboard.json"), '{"workflows": "./schema/workflows.schema.json", "roles": "./roles.json"}');
    const { mistakes } = loadBoard(project);
    expect(mistakes.join("\n")).toContain("schema/ is the package's folder; put the file elsewhere");
  });

  it("W5: each role of the default roles file has its text in the templates, with the same model", () => {
    const roles = defaultJson("roles.json") as Record<string, { model: string }>;
    for (const [name, role] of Object.entries(roles)) {
      if (name === "$schema") continue;
      const text = readFileSync(join(ROOT, "templates/claude/agents", `${name}.md`), "utf-8");
      expect(/^model: (.+)$/m.exec(text)![1], name).toBe(role.model);
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it.each(SCHEMAS)("generate writes schema/%s.schema.json, the same bytes as the template", async (n) => {
    await generateCommand();
    expect(readFileSync(schema(n))).toEqual(readFileSync(join(ROOT, "templates/switchboard", `${n}.schema.json`)));
  });

  it("update writes them again also when the folder of the switchboard exists: a missing one, and a changed one", async () => {
    await generateCommand();
    rmSync(schema("roles"));
    writeFileSync(schema("gates"), "{}");
    await updateCommand();
    expect(existsSync(schema("roles"))).toBe(true);
    expect(readFileSync(schema("gates"), "utf-8")).toBe(readFileSync(join(ROOT, "templates/switchboard/gates.schema.json"), "utf-8"));
  });

  it("update --dry-run writes none", async () => {
    await generateCommand();
    rmSync(schema("roles"));
    await updateCommand({ dryRun: true });
    expect(existsSync(schema("roles"))).toBe(false);
  });

  it("the installed default loads: $schema is no workflow, no role and no gate", async () => {
    await generateCommand();
    const { board, mistakes } = loadBoard(project);
    expect(mistakes).toEqual([]);
    expect([...board!.workflows.keys()]).not.toContain("$schema");
    expect([...board!.roles.keys()]).not.toContain("$schema");
  });
});

describe("generate and update, by folder", () => {
  const dirs: string[] = [];
  let project: string;
  let printed: string[];
  const board = (rel = ""): string => join(project, ".agents/switchboard", rel);

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "board-seed-"));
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

  it("generate writes the four files, and the role texts", async () => {
    await generateCommand();
    for (const n of DEFAULT_FILES) expect(existsSync(board(n)), n).toBe(true);
    for (const n of ROLE_TEXTS) expect(existsSync(join(project, ".claude/agents", `${n}.md`)), n).toBe(true);
  });

  it("generate --force into an existing folder writes nothing into it", async () => {
    mkdirSync(board(), { recursive: true });
    writeFileSync(board("switchboard.json"), '{"workflows": "./p.json", "roles": "./r.json"}');
    await generateCommand({ force: true });
    expect(readdirNames()).toEqual(["schema", "switchboard.json"]); // schema/ is written every time, the switchboard files never
  });

  it("update with the folder missing writes the whole default", async () => {
    await generateCommand();
    rmSync(board(), { recursive: true, force: true });
    await updateCommand();
    for (const n of DEFAULT_FILES) expect(existsSync(board(n)), n).toBe(true);
  });

  it("update with the folder there never writes into it, and prints one line for the gates it does not name", async () => {
    await generateCommand();
    writeFileSync(board("switchboard.json"), '{"workflows": "./workflows.json", "roles": "./roles.json", "story": "./story.json"}');
    rmSync(board("gates.json"));
    printed = [];
    await updateCommand();
    expect(existsSync(board("gates.json"))).toBe(false);
    const lines = printed.filter((l) => l.includes("switchboard: the default has"));
    expect(lines).toHaveLength(1);
  });

  it("update --dry-run writes nothing", async () => {
    await generateCommand();
    rmSync(board(), { recursive: true, force: true });
    await updateCommand({ dryRun: true });
    expect(existsSync(board())).toBe(false);
  });

  function readdirNames(): string[] {
    return readdirSync(board());
  }
});
