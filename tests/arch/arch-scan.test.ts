import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";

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
interface Dead {
  file: string;
  name: string;
}
const { scan, keyOf, scanClones, scanDead } = (await import(scriptUrl)) as {
  scan: (root?: string) => Violation[];
  keyOf: (v: Entry) => string;
  scanDead: (root?: string) => { dead: Dead[]; testsOnly: Dead[] };
  scanClones: (root?: string) => { count: number; pairs: { n: number; a: string; b: string }[] };
};
const baselineFile = JSON.parse(readFileSync(join(repo, "scripts/arch-baseline.json"), "utf8")) as {
  entries: Entry[];
  clones: number;
  headerless: number;
  dead: number;
  deadEntries: Dead[];
};
const baseline = baselineFile.entries;
const { countHeaderless } = (await import(new URL("../../scripts/arch/headers.mjs", import.meta.url).href)) as {
  countHeaderless: (root?: string) => number;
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

describe("arch-scan headers", () => {
  it("ADR0019 AC-19: a .ts file without a header is counted, one with a header is not", () => {
    put("src/a.ts", 'import fs from "node:fs";\nexport const a = fs;\n');
    expect(countHeaderless(root)).toBe(1);
    put("src/b.ts", '/** Holds b. */\nimport fs from "node:fs";\nexport const b = fs;\n');
    expect(countHeaderless(root)).toBe(1);
    put("src/a.ts", '/** Holds a. */\nexport const a = 1;\n');
    expect(countHeaderless(root)).toBe(0);
  });

  it("ADR0019 AC-20: the repo has no file without a header; the baseline says so", () => {
    expect(baselineFile.headerless).toBe(0);
    expect(countHeaderless(repo)).toBe(baselineFile.headerless);
  });

  it("ADR0019 AC-21: pnpm arch-scan reports a headerless file in a folder and fails", () => {
    put("src/a.ts", "const a = 1;\nvoid a;\n");
    const r = spawnSync(process.execPath, [fileURLToPath(scriptUrl), root], { encoding: "utf8" });
    expect(r.stdout).toContain("files without a header in src: 1");
    expect(r.stdout).toContain("dead exports in src: 0 ");
    expect(r.status).toBe(1);
  });
});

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
    put("src/run/flows/planner/steps-spec.ts", call);
    const found = scan(root);
    expect(found.map((v) => [v.rule, v.file, v.line])).toEqual([
      ["one entry: driverCheck", "src/run/engine/new-step.ts", 1],
      ["one entry: driverCheck", "src/run/engine/new-step.ts", 2],
    ]);
  });

  it("T1 AC-1: an allowed file that no longer names its guarded function is a violation", () => {
    put("src/run/flows/planner/steps-spec.ts", "export const a = 1;\n");
    const found = scan(root);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ rule: "one entry: driverCheck", file: "src/run/flows/planner/steps-spec.ts" });
    expect(found[0].import).toBe("allowed file no longer calls driverCheck: remove it from the list");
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

describe("arch-scan tests rule", () => {
  // Built from pieces so this file itself holds no repo-root .claude/ path for the scanner to count.
  const J = "jo" + "in";
  const readClaude = (base: string): string =>
    `import { readFileSync } from "node:fs";\nreadFileSync(${J}(${base}, ".claude", "gates.json"), "utf8");\n`;
  type Found = { claude: string[]; tmp: string[] };
  const load = async (): Promise<(r?: string) => Found> =>
    ((await import(new URL("../../scripts/arch/tests.mjs", import.meta.url).href)) as { scanTests: (r?: string) => Found })
      .scanTests;

  it("tests1 AC-1: a test file that reads .claude/ from the repo root is counted, one that reads it from a temp folder is not", async () => {
    put("tests/a.test.ts", readClaude("ROOT"));
    put("tests/b.test.ts", readClaude("tmp"));
    expect((await load())(root).claude).toEqual(["tests/a.test.ts"]);
  });

  it("tests1 AC-2: a file with mkdtempSync and no rmSync is counted, with both it is not", async () => {
    put("tests/a.test.ts", 'const d = mkdtempSync(join(tmpdir(), "x-"));\n');
    put("tests/b.test.ts", 'const d = mkdtempSync(join(tmpdir(), "x-"));\nrmSync(d, { recursive: true });\n');
    expect((await load())(root).tmp).toEqual(["tests/a.test.ts"]);
  });

  it("tests1 AC-3: the baseline lists exactly the counted files of the repo, so a fixed file must leave it", async () => {
    const file = JSON.parse(readFileSync(join(repo, "scripts/arch-baseline.json"), "utf8")) as {
      testsReadClaude: string[];
      testsLeakTemp: string[];
    };
    const found = (await load())(repo);
    expect(found.claude).toEqual(file.testsReadClaude);
    expect(found.tmp).toEqual(file.testsLeakTemp);
  });

  it("gen1 AC-4: a test file that reads docs/metrics/runs.csv from the repo root is counted, one that reads it from a temp folder is not", async () => {
    const read = (base: string): string =>
      `import { readFileSync } from "node:fs";\nreadFileSync(${J}(${base}, "docs/metrics/runs.csv"), "utf8");\n`;
    put("tests/a.test.ts", read("ROOT"));
    put("tests/b.test.ts", read("tmp"));
    const found = (await load())(root) as Found & { metrics: string[] };
    expect(found.metrics).toEqual(["tests/a.test.ts"]);
  });

  it("tests1 AC-4: pnpm arch-scan prints both counts", () => {
    put("tests/a.test.ts", 'const d = mkdtempSync(join(tmpdir(), "x-"));\n');
    const r = spawnSync(process.execPath, [fileURLToPath(scriptUrl), root], { encoding: "utf8" });
    expect(r.stdout).toMatch(/read the repo's own \.claude\/: 0 \(baseline \d+\)/);
    expect(r.stdout).toMatch(/never remove it: 1 \(baseline \d+\)/);
    expect(r.status).toBe(1);
  });
});
