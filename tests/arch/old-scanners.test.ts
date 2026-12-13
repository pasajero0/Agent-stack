// @deprecated delete: tests of the old scanners scripts/arch/layers.mjs, clones.mjs and dead.mjs, replaced by dependency-cruiser, jscpd and knip
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Violation {
  rule: string;
  file: string;
  line: number;
  import: string;
}
interface Dead {
  file: string;
  name: string;
}

const repo = fileURLToPath(new URL("../..", import.meta.url));
const { tsFiles } = (await import(new URL("../../scripts/arch/core.mjs", import.meta.url).href)) as {
  tsFiles: (root: string, sub: string) => string[];
};
const { scanLayers } = (await import(new URL("../../scripts/arch/layers.mjs", import.meta.url).href)) as {
  scanLayers: (root: string, files: string[]) => Violation[];
};
const { scanClones } = (await import(new URL("../../scripts/arch/clones.mjs", import.meta.url).href)) as {
  scanClones: (root?: string) => { count: number; pairs: { n: number; a: string; b: string }[] };
};
const { scanDead } = (await import(new URL("../../scripts/arch/dead.mjs", import.meta.url).href)) as {
  scanDead: (root?: string) => { dead: Dead[]; testsOnly: Dead[] };
};
const scan = (root: string): Violation[] => scanLayers(root, tsFiles(root, "src"));
const baselineFile = JSON.parse(readFileSync(join(repo, "scripts/arch-baseline.json"), "utf8")) as {
  clones: number;
  dead: number;
  deadEntries: Dead[];
};

const LONG_FN = (names: string[]): string => {
  const [f, a, b, c, d, e, g] = names;
  return `function ${f}(${a}, ${b}) {
  const ${c} = ${a} + ${b};
  if (${c} > 10) { return "big"; }
  for (const ${d} of ${a}) { ${b}.push(${d} * 2); }
  while (${b}.length > 3) { ${b}.pop(); }
  try { await ${g}(${c}); } catch (${e}) { throw new Error("x"); }
  return typeof ${c} === "string" ? ${c} : null;
}
`;
};
const SHORT_FN = (names: string[]): string => {
  const [f, a, b, c, d] = names;
  return `function ${f}(${a}, ${b}) {
  const ${c} = ${a} + ${b};
  if (${c} > 10) { return "big"; }
  for (const ${d} of ${a}) { ${b}.push(${d} * 2); }
}
`;
};

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "arch-scan-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function put(file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

describe("old scanners", () => {
  it("ADR0019 AC-3: a new wrong import is found with its rule, file and line", () => {
    put("src/utils/a.ts", `import fs from "node:fs";\nimport { x } from "../run/y.js";\n`);
    const found = scan(root);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ rule: "helpers take nothing", file: "src/utils/a.ts", line: 2 });
  });

  it("ADR0019 AC-4: a type-only import is not found, a re-export is", () => {
    put(
      "src/utils/b.ts",
      `import type { X } from "../run/y.js";\nexport type { Z } from "../run/z.js";\nimport type {\n  Q,\n} from "../run/q.js";\nexport { W } from "../run/w.js";\n`,
    );
    const found = scan(root);
    expect(found.map((v) => v.line)).toEqual([6]);
  });

  it("ADR0019 AC-8: the repo clone count equals the baseline; if lower, lower the baseline", () => {
    const { count } = scanClones(repo);
    if (count < baselineFile.clones) {
      throw new Error(`lower "clones" in scripts/arch-baseline.json to ${count}`);
    }
    expect(count).toBe(baselineFile.clones);
  });

  it("ADR0019 AC-9: a copied function gives one pair, also with other identifiers", () => {
    put("src/run/a.ts", LONG_FN(["f", "a", "b", "c", "d", "e", "g"]));
    put("src/run/b.ts", LONG_FN(["alpha", "x", "y", "z", "w", "err", "load"]));
    const { count, pairs } = scanClones(root);
    expect(count).toBe(1);
    expect(pairs[0].n).toBeGreaterThanOrEqual(70);
    expect(pairs[0].a).toContain("src/run/a.ts");
  });

  it("ADR0019 AC-10: a short copy does not count, and a comment or other file place does not matter", () => {
    put("src/run/a.ts", `// one\n${SHORT_FN(["f", "a", "b", "c", "d"])}`);
    put("src/run/b.ts", SHORT_FN(["g", "p", "q", "r", "s"]));
    put("src/other/c.ts", LONG_FN(["f", "a", "b", "c", "d", "e", "g"]));
    put("src/other/d.ts", LONG_FN(["f", "a", "b", "c", "d", "e", "g"]));
    expect(scanClones(root).count).toBe(0);
  });

  it("fix-1 AC-11: overlapping windows of one copied 120-token block count as one pair", () => {
    const tail = (n: string[]) =>
      `function t(${n[1]}) {\n  switch (${n[1]}.kind) {\n    case "a": return ${n[2]}.map((${n[3]}) => ${n[3]} + 1);\n    case "b": throw new Error("b");\n    default: break;\n  }\n  let ${n[4]} = 0;\n  do { ${n[4]}++; } while (${n[4]} < 5);\n  return [${n[4]}, ${n[5]}, ${n[6]}];\n}\n`;
    const block = (n: string[]) => LONG_FN(n) + tail(n);
    put("src/run/a.ts", block(["f", "a", "b", "c", "d", "e", "g"]));
    put("src/run/b.ts", block(["q", "w", "x", "y", "z", "u", "v"]));
    const { count, pairs } = scanClones(root);
    expect(count).toBe(1);
    expect(pairs[0].n).toBeGreaterThanOrEqual(120);
  });

  it("fix-1 AC-12: a repeated row region shifted against itself counts as one pair", () => {
    const rows = Array.from({ length: 8 }, () => `  { id: "x", to: ["y"], on: 1, off: 2 },\n`).join("");
    put("src/run/a.ts", `export const T = [\n${rows}];\n`);
    put("src/run/b.ts", `export const U = [\n${rows}];\n`);
    // a-b, a-a, b-b: one region pair each, not one per shift
    expect(scanClones(root).count).toBeLessThanOrEqual(3);
  });

  it("fix-1 AC-13: a file in DATA_FILES adds no pair", () => {
    put("src/run/core/rules/transitions.ts", LONG_FN(["f", "a", "b", "c", "d", "e", "g"]).repeat(2));
    put("src/run/c.ts", LONG_FN(["f", "a", "b", "c", "d", "e", "g"]));
    expect(scanClones(root).count).toBe(0);
  });

  const deadNames = (r: string): string[] => scanDead(r).dead.map((d) => `${d.file}:${d.name}`);

  it("ADR0019 AC-14: the repo dead exports equal the baseline; if fewer, remove the fixed entries", () => {
    const { dead } = scanDead(repo);
    const key = (d: Dead): string => `${d.file}:${d.name}`;
    const known = new Set(baselineFile.deadEntries.map(key));
    const fresh = dead.filter((d) => !known.has(key(d)));
    if (fresh.length > 0) {
      throw new Error(`new dead exports (remove them, or use them):\n${fresh.map((d) => JSON.stringify(d)).join(",\n")}`);
    }
    const found = new Set(dead.map(key));
    const fixed = baselineFile.deadEntries.filter((d) => !found.has(key(d)));
    if (fixed.length > 0) {
      throw new Error(`remove the fixed entries from "deadEntries" in scripts/arch-baseline.json: ${fixed.map(key).join(", ")}`);
    }
    expect(baselineFile.dead).toBe(dead.length);
  });

  it("ADR0019 AC-15: an export nobody imports is found, an export another file imports is not", () => {
    put("src/a.ts", `export const used = 1;\nexport function lonely() {}\nexport interface Shape {}\n`);
    put("src/b.ts", `import { used } from "./a.js";\nexport const top = used;\n`);
    expect(deadNames(root)).toEqual(["src/a.ts:Shape", "src/a.ts:lonely", "src/b.ts:top"]);
  });

  it("ADR0019 AC-16: a type-only import counts as a use", () => {
    put("src/a.ts", `export interface Shape {}\nexport type Id = string;\n`);
    put("src/b.ts", `import type { Shape } from "./a.js";\nimport { type Id } from "./a.js";\nexport type B = Shape | Id;\n`);
    expect(deadNames(root)).toEqual(["src/b.ts:B"]);
  });

  it("ADR0019 AC-17: a re-export counts as a use", () => {
    put("src/a.ts", `export const x = 1;\nexport const y = 2;\nexport const z = 3;\n`);
    put("src/sub/index.ts", `export { x } from "../a.js";\nexport * from "./c.js";\n`);
    put("src/c.ts", `export const q = 1;\n`);
    put("src/sub/c.ts", `export const w = 1;\n`);
    put("src/d.ts", `import { x } from "./sub/index.js";\nexport const dd = x;\n`);
    expect(deadNames(root)).toEqual(["src/a.ts:y", "src/a.ts:z", "src/c.ts:q", "src/d.ts:dd"]);
  });

  it("ADR0019 AC-18: a name that only tests import is listed apart and still dead; the package entry is skipped", () => {
    put("src/a.ts", `export const t = 1;\nexport const n = 2;\n`);
    put("src/index.ts", `export const entry = 1;\n`);
    put("src/cli.ts", `import { t as tt } from "./a.js";\nexport const program = tt;\n`);
    put("tests/a.test.ts", `import { n } from "../src/a.js";\nconsole.log(n);\n`);
    const r = scanDead(root);
    expect(r.dead.map((d) => d.name)).toEqual(["n"]);
    expect(r.testsOnly.map((d) => d.name)).toEqual(["n"]);
  });
});
