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
interface Entry {
  file: string;
  import: string;
}

const repo = fileURLToPath(new URL("../..", import.meta.url));
const scriptUrl = new URL("../../scripts/arch-scan.mjs", import.meta.url).href;
const { scan, keyOf, scanClones } = (await import(scriptUrl)) as {
  scan: (root?: string) => Violation[];
  keyOf: (v: Entry) => string;
  scanClones: (root?: string) => { count: number; pairs: { n: number; a: string; b: string }[] };
};
const baselineFile = JSON.parse(readFileSync(join(repo, "scripts/arch-baseline.json"), "utf8")) as {
  entries: Entry[];
  clones: number;
};
const baseline = baselineFile.entries;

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

describe("arch-scan", () => {
  it("ADR0019 AC-1: the repo scan finds only baseline entries", () => {
    const known = new Set(baseline.map(keyOf));
    const fresh = scan(repo).filter((v) => !known.has(keyOf(v)));
    expect(fresh).toEqual([]);
  });

  it("ADR0019 AC-2: every baseline entry still exists, so a fixed one must leave the baseline", () => {
    const found = new Set(scan(repo).map(keyOf));
    const gone = baseline.filter((e) => !found.has(keyOf(e)));
    expect(gone).toEqual([]);
    expect(baseline.length).toBeLessThanOrEqual(20);
  });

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

  it("ADR0019 AC-5: the repo has no entry violation", () => {
    expect(scan(repo).filter((v) => v.rule.startsWith("one entry"))).toEqual([]);
  });

  it("ADR0019 AC-6: a new file calling driverCheck is found, an allowed file is not", () => {
    const call = `import { driverCheck } from "./driver-check.js";\nawait driverCheck(ctx, "x", "y");\n`;
    put("src/run/engine/new-step.ts", call);
    put("src/run/engine/steps-common.ts", call);
    const found = scan(root);
    expect(found.map((v) => [v.rule, v.file, v.line])).toEqual([
      ["one entry: driverCheck", "src/run/engine/new-step.ts", 1],
      ["one entry: driverCheck", "src/run/engine/new-step.ts", 2],
    ]);
  });

  it("ADR0019 AC-7: a type-only import of a guarded function is not a call", () => {
    put(
      "src/run/engine/t.ts",
      `import type { recordGate } from "./gates/common.js";\nimport type {\n  driverCheck,\n} from "./driver-check.js";\nexport type { recordGate as R } from "./gates/common.js";\n`,
    );
    expect(scan(root)).toEqual([]);
    put("src/run/engine/u.ts", `import type { X } from "./x.js";\nfunction f() {\n  recordGate(ctx, "g", "d");\n}\n`);
    expect(scan(root).map((v) => [v.file, v.line])).toEqual([["src/run/engine/u.ts", 3]]);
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
    put("src/run/engine/transitions.ts", LONG_FN(["f", "a", "b", "c", "d", "e", "g"]).repeat(2));
    put("src/run/c.ts", LONG_FN(["f", "a", "b", "c", "d", "e", "g"]));
    expect(scanClones(root).count).toBe(0);
  });
});
