// @deprecated delete: tests the old layer scanner scripts/arch/layers.mjs, replaced by dependency-cruiser (tests/arch/deps-rules.test.ts)
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Violation {
  rule: string;
  file: string;
  line: number;
  import: string;
}

const { tsFiles } = (await import(new URL("../../scripts/arch/core.mjs", import.meta.url).href)) as {
  tsFiles: (root: string, sub: string) => string[];
};
const { LAYERS, scanLayers } = (await import(new URL("../../scripts/arch/layers.mjs", import.meta.url).href)) as {
  scanLayers: (root: string, files: string[]) => Violation[];
  LAYERS: { name: string; files: string[] }[];
};

const scan = (root: string): Violation[] => scanLayers(root, tsFiles(root, "src"));

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "arch-layers-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function put(file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

const HELPERS = "helpers take nothing";

describe("arch-scan driver layers", () => {
  it("driver layers: a type-only import is not checked, also over many lines", () => {
    put(
      "src/utils/a.ts",
      'import type { F } from "../commands/f.js";\nimport type {\n  G,\n} from "../commands/g.js";\nexport type { H } from "../commands/h.js";\n',
    );
    expect(scan(root)).toEqual([]);
  });

  it("driver layers: a re-export, a multi-line import and a dynamic import are checked", () => {
    put(
      "src/utils/a.ts",
      'export { F } from "../commands/f.js";\nimport {\n  G,\n} from "../commands/g.js";\nconst h = await import("../commands/h.js");\n',
    );
    expect(scan(root).map((v) => [v.rule, v.line])).toEqual([
      [HELPERS, 1],
      [HELPERS, 4],
      [HELPERS, 5],
    ]);
  });

  it("driver layers: the old driver folders are gone from the rules", () => {
    const globs = LAYERS.flatMap((l) => l.files);
    expect(globs.filter((g) => g.startsWith("src/run/"))).toEqual([]);
  });
});
