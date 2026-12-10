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
const { scan, keyOf } = (await import(scriptUrl)) as {
  scan: (root?: string) => Violation[];
  keyOf: (v: Entry) => string;
};
const baseline = JSON.parse(readFileSync(join(repo, "scripts/arch-baseline.json"), "utf8")) as Entry[];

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
});
