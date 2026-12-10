import { describe, it, expect, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildGatesConfig, GATES_SCHEMA_REF, driverTargetDefaults, runSettingDefaults } from "../../src/claude/gates.js";
import { DEFAULT_STAGE_PATTERN } from "../../src/shared/stage-pattern.js";
import { buildHarnessFiles } from "../../src/claude/harness.js";
import { loadRunConfig } from "../../src/run/core/config/config.js";
import { SPEC_FLOWS } from "../../src/run/core/config/spec-flow.js";
import { TS_PARAMS } from "../hooks/fixture.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = (rel: string): string => readFileSync(join(ROOT, rel), "utf-8");

interface Prop {
  type?: unknown;
  description?: string;
  default?: unknown;
  enum?: string[];
  "x-group"?: string;
  properties?: Record<string, Prop>;
  items?: Prop & { additionalProperties?: unknown };
}
interface Schema {
  additionalProperties?: unknown;
  properties: Record<string, Prop>;
}
const schema = JSON.parse(read("templates/claude/gates.schema.json")) as Schema;

const GROUPS = ["project", "commands and checks", "spec and stages", "protection", "models", "run"];
const routing = JSON.parse(read("templates/claude/_routing.json")) as Record<string, unknown>;
const built = buildGatesConfig(TS_PARAMS, routing) as unknown as Record<string, unknown>;

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]
  );
}

/** Keys the code reads, found in the code itself: src/run/core/config/config.ts, src/run/core/config/targets.ts, scripts/preflight.mjs and the hooks and bin scripts. */
function readKeys(): { top: Set<string>; run: Set<string>; commands: Set<string> } {
  const top = new Set<string>();
  const run = new Set<string>();
  const commands = new Set<string>();
  const config = read("src/run/core/config/config.ts") + "\n" + read("src/run/core/config/targets.ts");
  for (const m of config.matchAll(/\((parsed|run|cmds),\s*"(\w+)"/g)) {
    (m[1] === "parsed" ? top : m[1] === "run" ? run : commands).add(m[2]!);
  }
  for (const m of config.matchAll(/\b(?:parsed|o)\["(\w+)"\]/g)) top.add(m[1]!);
  for (const m of read("scripts/preflight.mjs").matchAll(/\b(?:parsed|config)\.(\w+)/g)) top.add(m[1]!);
  for (const f of files("templates/claude/hooks").concat(files("templates/claude/bin"))) {
    for (const m of read(f).matchAll(/gate_(?:get|list) ["']\.(\w+)/g)) top.add(m[1]!);
  }
  top.add("glossary"); // trace reads it with jq, not gate_get
  return { top, run, commands };
}

describe("Q1 gates.json schema", () => {
  it("Q1 AC-1: generate deploys the schema and gates.json points to it", () => {
    const out = buildHarnessFiles(TS_PARAMS);
    const gatesFile = out.find((f) => f.path === ".claude/gates.json")!;
    const schemaFile = out.find((f) => f.path === ".claude/gates.schema.json");
    expect(schemaFile).toBeDefined();
    expect(JSON.parse(gatesFile.content).$schema).toBe(GATES_SCHEMA_REF);
    expect(GATES_SCHEMA_REF).toBe("./gates.schema.json");
    expect(Object.keys(JSON.parse(gatesFile.content))[0]).toBe("$schema");
  });

  it("Q1 AC-2: every key has a description and a group, and it allows unknown keys", () => {
    expect(schema.additionalProperties).not.toBe(false);
    for (const [key, p] of Object.entries(schema.properties)) {
      if (key === "$schema") continue;
      expect(p.description, key).toMatch(/\S/);
      expect(p["x-group"], key).toBeDefined();
      expect(GROUPS, key).toContain(p["x-group"]);
      expect(p.type ?? p.enum, key).toBeDefined();
    }
    expect(new Set(Object.values(schema.properties).map((p) => p["x-group"]).filter(Boolean))).toEqual(new Set(GROUPS));
  });

  it("Q1 AC-2: fixed value sets and defaults match the code", () => {
    const p = schema.properties;
    expect(p.codeBy!.enum).toEqual(["driver", "anyone"]);
    expect(p.specGate!.enum).toEqual(["strict", "stage", "off"]);
    expect(p.mode!.enum).toEqual(["interactive", "autonomous"]);
    expect(p.specFlow!.enum).toEqual([...SPEC_FLOWS]);
    expect(p.stagePattern!.default).toBe(DEFAULT_STAGE_PATTERN);
    for (const k of ["mode", "specGate", "codeBy", "cheatGuard"]) expect(p[k]!.default, k).toEqual(built[k]);
    expect(p.run!.properties!.fuse!.default).toEqual(runSettingDefaults().fuse);
    for (const [k, v] of Object.entries(runSettingDefaults())) expect(p.run!.properties![k]!.default, k).toEqual(v);
  });

  it("Q1 AC-3: each driverTargets schema default equals driverTargetDefaults()", () => {
    const props = schema.properties.driverTargets!.properties!;
    const defaults = driverTargetDefaults();
    expect(Object.keys(props).sort()).toEqual(Object.keys(defaults).sort());
    for (const [k, v] of Object.entries(defaults)) expect(props[k]!.default, k).toBe(v);
  });

  it("Q1 AC-4: every key the generator writes or the code reads is in the schema, and nothing else", () => {
    const read = readKeys();
    const expected = new Set([...Object.keys(built), ...read.top]);
    expected.delete("$schema");
    const named = new Set(Object.keys(schema.properties));
    named.delete("$schema");
    expect([...named].sort()).toEqual([...expected].sort());
    expect(schema.properties.$schema).toBeDefined();
  });

  it("Q1 AC-4: the run and commands settings are the ones the code reads", () => {
    const read = readKeys();
    const runKeys = new Set([...Object.keys(runSettingDefaults()), ...read.run, "allowedCommands"]);
    expect(readFileSync(join(ROOT, "src/run/core/config/allow-list.ts"), "utf-8")).toContain("allowedCommands");
    expect(Object.keys(schema.properties.run!.properties!).sort()).toEqual([...runKeys].sort());
    const cmdKeys = new Set([...Object.keys(built.commands as object), ...read.commands]);
    expect(Object.keys(schema.properties.commands!.properties!).sort()).toEqual([...cmdKeys].sort());
  });

  it("Q1 AC-3: the driver ignores the $schema key", () => {
    const dir = mkdtempSync(join(tmpdir(), "q1-schema-"));
    dirs.push(dir);
    mkdirSync(join(dir, ".claude"));
    const withRef = { ...built, $schema: GATES_SCHEMA_REF };
    writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify(withRef));
    const a = loadRunConfig(dir);
    const { $schema: _ignored, ...without } = withRef;
    writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify(without));
    expect(a).toEqual(loadRunConfig(dir));
  });

  it("preflight1 AC-13: the schema describes preflight, and generate writes no preflight key", () => {
    const preflight = schema.properties.preflight!;
    expect(preflight).toMatchObject({
      type: "array",
      "x-group": "commands and checks",
      items: {
        type: "object",
        required: ["name", "command"],
        properties: {
          name: { type: "string", minLength: 1 },
          command: { type: "string", minLength: 1 },
          scope: { enum: ["all", "release"], default: "all" },
          slow: { type: "boolean", default: false },
        },
      },
    });
    expect(preflight.items!.additionalProperties).not.toBe(false);
    expect(preflight.description).toContain("the harness does not run");
    expect(schema.properties.baseBranch!.description).toContain("the base of {base} in preflight");

    const gatesFile = buildHarnessFiles(TS_PARAMS).find((f) => f.path === ".claude/gates.json")!;
    expect(JSON.parse(gatesFile.content)).not.toHaveProperty("preflight");
    expect(built).not.toHaveProperty("preflight");
  });

  it("Q1 AC-5: the README table of settings uses the schema descriptions", () => {
    const readme = read("README.md");
    for (const [key, p] of Object.entries(schema.properties)) {
      if (key === "$schema") continue;
      expect(readme, key).toContain(p.description!);
    }
  });
});

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
