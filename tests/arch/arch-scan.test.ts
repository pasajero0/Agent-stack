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
const { scan, keyOf } = (await import(scriptUrl)) as {
  scan: (root?: string) => Violation[];
  keyOf: (v: Entry) => string;
};
const baselineFile = JSON.parse(readFileSync(join(repo, "scripts/arch-baseline.json"), "utf8")) as {
  entries: Entry[];
  headerless: number;
};
const baseline = baselineFile.entries;
const { ENTRY_GUARDS } = (await import(scriptUrl)) as { ENTRY_GUARDS: { fn: string; allowed: string[] }[] };
const { countHeaderless } = (await import(new URL("../../scripts/arch/headers.mjs", import.meta.url).href)) as {
  countHeaderless: (root?: string) => number;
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
    expect(r.status).toBe(1);
  });
});

describe("arch-scan", () => {
  // The repo guards no function now, so the cases of the rule put their own two guards in the list and take them out.
  const ALLOWED = "src/checks/allowed.ts";
  const guard = (): void => {
    ENTRY_GUARDS.push({ fn: "driverCheck", allowed: [ALLOWED] }, { fn: "recordGate", allowed: [] });
  };
  afterEach(() => {
    ENTRY_GUARDS.length = 0;
  });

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

  it("ADR0019 AC-5: the repo has no entry violation", () => {
    expect(scan(repo).filter((v) => v.rule.startsWith("one entry"))).toEqual([]);
  });

  it("ADR0019 AC-6: a new file calling driverCheck is found, an allowed file is not", () => {
    const call = `import { driverCheck } from "./driver-check.js";\nawait driverCheck(ctx, "x", "y");\n`;
    guard();
    put("src/runner/new-step.ts", call);
    put(ALLOWED, call);
    const found = scan(root);
    expect(found.map((v) => [v.rule, v.file, v.line])).toEqual([
      ["one entry: driverCheck", "src/runner/new-step.ts", 1],
      ["one entry: driverCheck", "src/runner/new-step.ts", 2],
    ]);
  });

  it("T1 AC-1: an allowed file that no longer names its guarded function is a violation", () => {
    guard();
    put(ALLOWED, "export const a = 1;\n");
    const found = scan(root);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ rule: "one entry: driverCheck", file: ALLOWED });
    expect(found[0].import).toBe("allowed file no longer calls driverCheck: remove it from the list");
  });

  it("ADR0019 AC-7: a type-only import of a guarded function is not a call", () => {
    guard();
    // The allowed file of driverCheck names it, so only the files below can break the rule.
    put(ALLOWED, "driverCheck();\n");
    put(
      "src/runner/t.ts",
      `import type { recordGate } from "./gates/common.js";\nimport type {\n  driverCheck,\n} from "./driver-check.js";\nexport type { recordGate as R } from "./gates/common.js";\n`,
    );
    expect(scan(root)).toEqual([]);
    put("src/runner/u.ts", `import type { X } from "./x.js";\nfunction f() {\n  recordGate(ctx, "g", "d");\n}\n`);
    expect(scan(root).map((v) => [v.file, v.line])).toEqual([["src/runner/u.ts", 3]]);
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
