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
const { LAYERS, DRIVER_OUTSIDE, resolveImport, scanLayers } = (await import(
  new URL("../../scripts/arch/layers.mjs", import.meta.url).href
)) as {
  scanLayers: (root: string, files: string[]) => Violation[];
  LAYERS: { name: string; files: string[] }[];
  DRIVER_OUTSIDE: string;
  resolveImport: (file: string, spec: string) => string;
};

const scan = (root: string): Violation[] => scanLayers(root, tsFiles(root, "src"));

const ruleOf =(layer: string): string => {
  const rule = LAYERS.find((l) => l.files.includes(`src/run/${layer}/*/*`));
  if (!rule) throw new Error(`no driver rule for ${layer}`);
  return rule.name;
};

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

/** One importer `src/run/<from>/g1/a.ts` that imports `src/run/<to>/g2/b.ts`; returns the rules it breaks. */
function importFrom(from: string, to: string): string[] {
  put(`src/run/${to}/g2/b.ts`, "/** b. */\nexport const b = 1;\n");
  put(`src/run/${from}/g1/a.ts`, `/** a. */\nimport { b } from "../../${to}/g2/b.js";\nexport const a = b;\n`);
  return scan(root).map((v) => v.rule);
}

const LAYER_NAMES = ["core", "adapters", "blocks", "flows", "reports"] as const;
const ALLOWED: Record<(typeof LAYER_NAMES)[number], string[]> = {
  core: ["core"],
  adapters: ["core", "adapters"],
  blocks: ["core", "adapters"],
  flows: ["core", "adapters", "blocks", "flows"],
  reports: ["core", "reports"],
};

describe("arch-scan driver layers", () => {
  for (const from of LAYER_NAMES) {
    for (const to of LAYER_NAMES) {
      const allowed = ALLOWED[from].includes(to);
      it(`driver layers: ${from} -> ${to} (another group) is ${allowed ? "allowed" : "a violation"}`, () => {
        expect(importFrom(from, to)).toEqual(allowed ? [] : [ruleOf(from)]);
      });
    }
  }

  it("driver layers: a block imports its own group, never another group of blocks", () => {
    put("src/run/blocks/check/b.ts", "export const b = 1;\n");
    put("src/run/blocks/check/a.ts", 'import { b } from "./b.js";\nexport const a = b;\n');
    put("src/run/blocks/gate/c.ts", 'import { b } from "../check/b.js";\nexport const c = b;\n');
    expect(scan(root)).toEqual([
      {
        rule: ruleOf("blocks"),
        file: "src/run/blocks/gate/c.ts",
        line: 1,
        import: 'import { b } from "../check/b.js";',
      },
    ]);
  });

  it("driver layers: core and reports may import another group of their own layer", () => {
    put("src/run/core/types/t.ts", "export const t = 1;\n");
    put("src/run/core/rules/r.ts", 'import { t } from "../types/t.js";\nexport const r = t;\n');
    put("src/run/reports/stats/s.ts", "export const s = 1;\n");
    put("src/run/reports/metrics/m.ts", 'import { s } from "../stats/s.js";\nexport const m = s;\n');
    expect(scan(root)).toEqual([]);
  });

  for (const outside of ["commands", "claude", "detect", "mcp", "usage"]) {
    it(`driver layers: no driver layer imports src/${outside}`, () => {
      put(`src/${outside}/x.ts`, "export const x = 1;\n");
      for (const layer of LAYER_NAMES) {
        put(`src/run/${layer}/g/a.ts`, `import { x } from "../../../${outside}/x.js";\nexport const a = x;\n`);
      }
      const found = scan(root);
      expect(found.map((v) => [v.rule, v.file])).toEqual(
        LAYER_NAMES.map((layer) => [DRIVER_OUTSIDE, `src/run/${layer}/g/a.ts`]),
      );
    });
  }

  it("driver layers: every driver layer may import src/utils and src/shared", () => {
    put("src/utils/u.ts", "export const u = 1;\n");
    put("src/shared/s.ts", "export const s = 1;\n");
    for (const layer of LAYER_NAMES) {
      put(
        `src/run/${layer}/g/a.ts`,
        'import { u } from "../../../utils/u.js";\nimport { s } from "../../../shared/s.js";\nexport const a = u + s;\n',
      );
    }
    expect(scan(root)).toEqual([]);
  });

  it("driver layers: a type-only import is not checked, also over many lines", () => {
    put(
      "src/run/core/types/a.ts",
      'import type { F } from "../../flows/runner/f.js";\nimport type {\n  G,\n} from "../../flows/runner/g.js";\nexport type { H } from "../../flows/runner/h.js";\n',
    );
    expect(scan(root)).toEqual([]);
  });

  it("driver layers: a re-export, a multi-line import and a dynamic import are checked", () => {
    put(
      "src/run/core/types/a.ts",
      'export { F } from "../../flows/runner/f.js";\nimport {\n  G,\n} from "../../flows/runner/g.js";\nconst h = await import("../../reports/stats/h.js");\n',
    );
    expect(scan(root).map((v) => [v.rule, v.line])).toEqual([
      [ruleOf("core"), 1],
      [ruleOf("core"), 4],
      [ruleOf("core"), 5],
    ]);
  });

  it("driver layers: an import is read by the file it resolves to, not by its text", () => {
    expect(resolveImport("src/run/flows/runner/a.ts", "../../core/types/t.js")).toBe("src/run/core/types/t.ts");
    expect(resolveImport("src/run/blocks/gate/a.ts", "./b.js")).toBe("src/run/blocks/gate/b.ts");
    expect(resolveImport("src/run/core/rules/a.ts", "../../../commands/run.js")).toBe("src/commands/run.ts");
    // A path that leaves and re-enters its own folder still resolves to the other group.
    put("src/run/blocks/check/b.ts", "export const b = 1;\n");
    put("src/run/blocks/gate/a.ts", 'import { b } from "../gate/../check/b.js";\nexport const a = b;\n');
    expect(scan(root).map((v) => v.rule)).toEqual([ruleOf("blocks")]);
  });

  it("driver layers: a file outside the five layer folders is not checked by the driver rules", () => {
    put("src/run/engine/a.ts", 'import { x } from "../../commands/x.js";\nexport const a = x;\n');
    expect(scan(root)).toEqual([]);
  });

  it("driver layers: the old driver folders are gone from the rules", () => {
    const globs = LAYERS.flatMap((l) => l.files);
    for (const old of ["src/run/*", "src/run/engine/*", "src/run/stats/*", "src/run/metrics/*"]) {
      expect(globs).not.toContain(old);
    }
  });
});
