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
});
