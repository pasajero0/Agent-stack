import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanDeprecatedCommand } from "../../src/commands/clean-deprecated.js";
import { cannotAnalyse, directImporters, relatedCommand } from "../../src/run/blocks/check/related-files.js";
import { markedFiles, stillImported } from "../../src/run/adapters/env/deprecated.js";

const root = resolve(__dirname, "../..");
const read = (p: string): string => readFileSync(resolve(root, p), "utf8");
const readme = read("README.md");
const start = readme.indexOf("## Limits — read before trusting it");
const section = readme.slice(start, readme.indexOf("\n## ", start + 1));
const schema = JSON.parse(read("templates/claude/gates.schema.json")) as {
  properties: Record<string, { properties?: Record<string, unknown> }>;
};

describe("README limits section facts", () => {
  it("each gates.json key the section names is in the schema", () => {
    for (const k of ["protectedGlobs", "codeBy", "sandbox"]) {
      expect(section, k).toContain(k);
      expect(schema.properties[k], k).toBeDefined();
    }
    expect(schema.properties.sandbox?.properties?.allowedDomains).toBeDefined();
    expect(schema.properties.commands?.properties?.related).toBeDefined();
  });

  it("each harness file the section names exists", () => {
    const paths = [
      "templates/claude/hooks/guard-file.sh",
      "templates/claude/hooks/stop-flag-reflect.sh",
      "templates/claude/hooks/spec-gate.sh",
      "templates/claude/bin/allowed",
      "templates/claude/bin/verify",
      "templates/claude/gates.schema.json",
    ];
    for (const p of paths) expect(existsSync(resolve(root, p)), p).toBe(true);
  });

  it("guard-file protects CLAUDE.md and spec-gate reads codeBy", () => {
    expect(read("templates/claude/hooks/guard-file.sh")).toMatch(/claude\.md\|\*\/claude\.md/);
    expect(read("templates/claude/hooks/spec-gate.sh")).toContain("gate_get '.codeBy'");
  });

  it("the code the 0.6.12 limits name exists", () => {
    for (const f of [cannotAnalyse, directImporters, relatedCommand, markedFiles, stillImported, cleanDeprecatedCommand]) {
      expect(typeof f).toBe("function");
    }
    expect(read("src/cli.ts")).toContain("clean-deprecated");
  });
});
