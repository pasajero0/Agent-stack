import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { seedCardTree } from "./card-tree.js";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const scriptUrl = new URL("../../scripts/codemap.mjs", import.meta.url).href;
const { buildCodemap, docLine, runtimeImports, layerRules } = (await import(scriptUrl)) as {
  layerRules: (config?: object) => { name: string; from: RegExp }[];
  buildCodemap: (root?: string) => string;
  docLine: (src: string) => string;
  runtimeImports: (src: string) => string[];
};

let tmp = "";
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

describe("codemap", () => {
  it("codemap1 AC-1: CODEMAP.md equals what scripts/codemap.mjs writes now", () => {
    const now = buildCodemap(repo);
    const file = readFileSync(join(repo, "CODEMAP.md"), "utf8");
    expect(file, "CODEMAP.md is out of date: run pnpm codemap").toBe(now);
  });

  it("codemap1 AC-2: a new file shows in its folder section with its doc line, a file without one shows a dash", () => {
    tmp = mkdtempSync(join(tmpdir(), "codemap-"));
    seedCardTree(tmp);
    mkdirSync(join(tmp, "src", "utils"), { recursive: true });
    mkdirSync(join(tmp, "src", "run"), { recursive: true });
    writeFileSync(join(tmp, "src", "utils", "a.ts"), "/**\n * Adds things. More text.\n */\nexport const a = 1;\n");
    writeFileSync(join(tmp, "src", "utils", "b.ts"), "export const b = 2;\n");
    writeFileSync(join(tmp, "src", "run", "c.ts"), 'import { a } from "../utils/a.js";\nexport const c = a;\n');
    const text = buildCodemap(tmp);
    const section = text.split("### src/utils")[1]?.split("###")[0] ?? "";
    expect(section).toContain("- `a.ts` — Adds things.");
    expect(section).not.toContain("More text");
    expect(section).toContain("- `b.ts` — —");
    expect(section).toContain("Layer: helpers take nothing");
    expect(text).toContain("- src/run → src/utils: 1");
    expect(buildCodemap(tmp)).toBe(text);
  });

  it("codemap1 AC-3: type-only imports are not edges", () => {
    expect(runtimeImports('import type { A } from "./a.js";\nexport type { B } from "./b.js";\n')).toEqual([]);
    expect(runtimeImports('import { A } from "./a.js";\nexport { B } from "../b.js";\nimport "./c.js";\n')).toEqual([
      "./a.js",
      "../b.js",
      "./c.js",
    ]);
    expect(docLine("// no doc\nexport const x = 1;")).toBe("");
  });

  it("codemap1 AC-5: a doc comment above a function is not a file header, the line is a dash", () => {
    expect(docLine('import { a } from "./a.js";\n\n/** Does a thing. */\nexport function f() {}\n')).toBe("");
    expect(docLine("export const x = 1;\n/** Describes y. */\nexport const y = 2;\n")).toBe("");
    expect(docLine("#!/usr/bin/env node\n// note\n/** The header. More. */\nimport a from './a.js';\n")).toBe("The header.");
    tmp = mkdtempSync(join(tmpdir(), "codemap-"));
    seedCardTree(tmp);
    mkdirSync(join(tmp, "src", "utils"), { recursive: true });
    writeFileSync(join(tmp, "src", "utils", "d.ts"), 'import "./a.js";\n/** Only on f. */\nexport function f() {}\n');
    const section = buildCodemap(tmp).split("### src/utils")[1]?.split("###")[0] ?? "";
    expect(section).toContain("- `d.ts` — —");
    expect(section).not.toContain("Only on f");
  });

  it("codemap1 AC-4: the map has the Blocks section with the guards and the counts", () => {
    const text = buildCodemap(repo);
    expect(text).toContain("Files allowed to call `driverCheck`:");
    expect(text).toContain("Files allowed to call `recordGate`:");
    const blocks = text.split("\n## Blocks\n")[1]?.split("## Other folders")[0] ?? "";
    expect(blocks).toMatch(/- one-entry violations: \d+/);
    expect(blocks).toMatch(/- files without a header: \d+/);
    expect(blocks).toMatch(/- duplicate rule list pairs: \d+/);
    expect(blocks).toMatch(/- blocks without a test that names them: \d+/);
  });

  it("codemap1 AC-6: a module of scripts/arch marked for deletion is left out of the scripts row", () => {
    tmp = mkdtempSync(join(tmpdir(), "codemap-"));
    seedCardTree(tmp);
    writeFileSync(join(tmp, "scripts", "arch", "live.mjs"), "// a live module\n");
    writeFileSync(join(tmp, "scripts", "arch", "old.mjs"), "// @deprecated delete: replaced by a tool\n");
    writeFileSync(join(tmp, "scripts", "arch", "old-bang.mjs"), "#!/usr/bin/env node\n// @deprecated delete: replaced by a tool\n");
    const text = buildCodemap(tmp);
    expect(text).toContain("`live`");
    expect(text).not.toContain("`old`");
    expect(text).not.toContain("`old-bang`");
  });

  it("codemap1 AC-7: a folder of the driver shows its own layer only, the card keeps every rule", () => {
    tmp = mkdtempSync(join(tmpdir(), "codemap-"));
    seedCardTree(tmp);
    mkdirSync(join(tmp, "src", "run", "core", "types"), { recursive: true });
    writeFileSync(join(tmp, "src", "run", "core", "types", "a.ts"), "/** A. */\n");
    const text = buildCodemap(tmp);
    const section = text.split("### src/run/core/types")[1]?.split("###")[0] ?? "";
    expect(section).toContain("Layer: driver core imports core only\n");
    expect(section).not.toContain("does not use the installer");
    expect(text.split("### Where a new thing goes")[0]).toContain("- driver does not use the installer or the entry");
  });

  it("codemap1 AC-8: a layer rule whose from.path is an array matches each part", () => {
    const rules = layerRules({
      forbidden: [{ name: "r", comment: "two parts: a and b", from: { path: ["^a/", "^b/"] } }, { name: "no-circular", from: {} }],
    });
    expect(rules).toHaveLength(1);
    expect(rules[0].name).toBe("two parts");
    expect(rules[0].from.test("a/x.ts")).toBe(true);
    expect(rules[0].from.test("b/x.ts")).toBe(true);
    expect(rules[0].from.test("c/x.ts")).toBe(false);
  });

  it("codemap1 AC-9: a layer rule without a comment throws and names the rule", () => {
    expect(() => layerRules({ forbidden: [{ name: "rule-without-words", from: { path: "^a/" } }] })).toThrow(/rule-without-words/);
  });
});
