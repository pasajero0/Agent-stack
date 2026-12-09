import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
const readme = readFileSync(resolve(root, "README.md"), "utf8");
const start = readme.indexOf("## Limits — read before trusting it");
const section = readme.slice(start, readme.indexOf("\n## ", start + 1));
const schema = JSON.parse(readFileSync(resolve(root, "templates/claude/gates.schema.json"), "utf8")) as {
  properties: Record<string, { properties?: Record<string, unknown> }>;
};

describe("limits1 README limits section facts", () => {
  it("limits1 AC-1: each gates.json key the section names is in the schema", () => {
    const top = ["protectedGlobs", "codeBy", "sandbox"];
    for (const k of top) {
      expect(section, k).toContain(k);
      expect(schema.properties[k], k).toBeDefined();
    }
    expect(schema.properties.sandbox?.properties?.allowedDomains).toBeDefined();
    const commands = schema.properties.commands?.properties ?? {};
    expect(commands.related).toBeDefined();
    expect(section).toContain("commands.related");
  });

  it("limits1 AC-2: each harness file path the section names exists", () => {
    const paths = [
      "templates/claude/hooks/guard-file.sh",
      "templates/claude/hooks/stop-flag-reflect.sh",
      "templates/claude/bin/allowed",
      "templates/claude/bin/verify",
      "templates/claude/gates.schema.json",
    ];
    for (const p of paths) expect(existsSync(resolve(root, p)), p).toBe(true);
    for (const n of ["stop-flag-reflect", "guard-file", ".claude/bin/allowed"]) expect(section, n).toContain(n);
  });

  it("limits1 AC-3: guard-file blocks CLAUDE.md, as the section says", () => {
    const hook = readFileSync(resolve(root, "templates/claude/hooks/guard-file.sh"), "utf8");
    expect(hook).toMatch(/claude\.md\|\*\/claude\.md/);
    expect(section).not.toContain("but not for `CLAUDE.md`");
  });

  it("limits1 AC-4: the section names the three 0.6.12 limits", () => {
    expect(section).toContain("related check is narrow");
    expect(section).toContain("falls back for non-JS files");
    expect(section).toContain("cannot delete or rename");
  });
});
