import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The layer rules and the cycle rule of .dependency-cruiser.cjs, proved on small temp trees.
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const CONFIG = join(REPO, ".dependency-cruiser.cjs");
const BIN = join(REPO, "node_modules", ".bin", "depcruise");

interface Found {
  rule: string;
  from: string;
}

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "deps-rules-"));
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { module: "ESNext", moduleResolution: "bundler", target: "ES2022" } }),
  );
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function put(file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

/** Runs dependency-cruiser on `src` of the temp tree; returns the violations as [rule, importing file], sorted. */
function cruise(): Found[] {
  const res = spawnSync(BIN, ["src", "--config", CONFIG, "--output-type", "json"], {
    cwd: root,
    encoding: "utf8",
  });
  if (!res.stdout) throw new Error(`depcruise gave no output: ${res.stderr}`);
  const out = JSON.parse(res.stdout) as { summary: { violations: { rule: { name: string }; from: string }[] } };
  return out.summary.violations
    .map((v) => ({ rule: v.rule.name, from: v.from }))
    .sort((a, b) => (a.from + a.rule).localeCompare(b.from + b.rule));
}

const LAYERS = ["core", "adapters", "blocks", "flows", "reports"] as const;
const ALLOWED: Record<(typeof LAYERS)[number], string[]> = {
  core: ["core"],
  adapters: ["core", "adapters"],
  blocks: ["core", "adapters"],
  flows: ["core", "adapters", "blocks", "flows"],
  reports: ["core", "reports"],
};
const RULE_OF: Record<(typeof LAYERS)[number], string> = {
  core: "driver-core-imports-core-only",
  adapters: "driver-adapters-import-core-and-adapters",
  blocks: "driver-blocks-import-core-adapters-and-own-block",
  flows: "driver-flows-import-core-adapters-blocks-and-flows",
  reports: "driver-reports-import-core-and-reports",
};
const OUTSIDE_RULE = "driver-does-not-use-the-installer-or-the-entry";

describe("deps-rules (dependency-cruiser)", () => {
  it("deps-rules: each driver layer imports another group of each layer only where allowed", () => {
    const expected: Found[] = [];
    for (const to of LAYERS) put(`src/run/${to}/g2/b.ts`, "export const b = 1;\n");
    for (const from of LAYERS) {
      for (const to of LAYERS) {
        const file = `src/run/${from}/from_${to}/a.ts`;
        put(file, `import { b } from "../../${to}/g2/b.js";\nexport const a = b;\n`);
        if (!ALLOWED[from].includes(to)) expected.push({ rule: RULE_OF[from], from: file });
      }
    }
    expected.sort((a, b) => (a.from + a.rule).localeCompare(b.from + b.rule));
    expect(cruise()).toEqual(expected);
  });

  it("deps-rules: a block imports its own group, never another group of blocks", () => {
    put("src/run/blocks/check/b.ts", "export const b = 1;\n");
    put("src/run/blocks/check/a.ts", 'import { b } from "./b.js";\nexport const a = b;\n');
    put("src/run/blocks/gate/c.ts", 'import { b } from "../check/b.js";\nexport const c = b;\n');
    expect(cruise()).toEqual([
      { rule: RULE_OF.blocks, from: "src/run/blocks/gate/c.ts" },
    ]);
  });

  it("deps-rules: core and reports may import another group of their own layer", () => {
    put("src/run/core/types/t.ts", "export const t = 1;\n");
    put("src/run/core/rules/r.ts", 'import { t } from "../types/t.js";\nexport const r = t;\n');
    put("src/run/reports/stats/s.ts", "export const s = 1;\n");
    put("src/run/reports/metrics/m.ts", 'import { s } from "../stats/s.js";\nexport const m = s;\n');
    expect(cruise()).toEqual([]);
  });

  it("deps-rules: no driver layer imports commands, claude, detect, mcp or usage", () => {
    const expected: Found[] = [];
    for (const outside of ["commands", "claude", "detect", "mcp", "usage"]) {
      put(`src/${outside}/x.ts`, "export const x = 1;\n");
      for (const layer of LAYERS) {
        const file = `src/run/${layer}/g_${outside}/a.ts`;
        put(file, `import { x } from "../../../${outside}/x.js";\nexport const a = x;\n`);
        expected.push({ rule: OUTSIDE_RULE, from: file });
      }
    }
    expected.sort((a, b) => (a.from + a.rule).localeCompare(b.from + b.rule));
    expect(cruise()).toEqual(expected);
  });

  it("deps-rules: every driver layer may import src/utils and src/shared", () => {
    put("src/utils/u.ts", "export const u = 1;\n");
    put("src/shared/s.ts", 'import { u } from "../utils/u.js";\nexport const s = u;\n');
    for (const layer of LAYERS) {
      put(
        `src/run/${layer}/g/a.ts`,
        'import { u } from "../../../utils/u.js";\nimport { s } from "../../../shared/s.js";\nexport const a = u + s;\n',
      );
    }
    expect(cruise()).toEqual([]);
  });

  it("deps-rules: helpers take nothing, the shared kernel takes only helpers, the installer avoids the driver", () => {
    put("src/utils/u.ts", "export const u = 1;\n");
    put("src/shared/s.ts", "export const s = 1;\n");
    put("src/commands/c.ts", "export const c = 1;\n");
    put("src/run/core/g/r.ts", "export const r = 1;\n");
    put("src/utils/bad.ts", 'import { s } from "../shared/s.js";\nexport const bad = s;\n');
    put("src/shared/bad.ts", 'import { c } from "../commands/c.js";\nexport const bad = c;\n');
    put("src/claude/bad.ts", 'import { c } from "../commands/c.js";\nexport const bad = c;\n');
    put("src/mcp/bad.ts", 'import { r } from "../run/core/g/r.js";\nexport const bad = r;\n');
    put("src/shared/good.ts", 'import { u } from "../utils/u.js";\nexport const good = u;\n');
    expect(cruise()).toEqual([
      { rule: "installer-does-not-use-the-driver", from: "src/claude/bad.ts" },
      { rule: "installer-does-not-use-the-driver", from: "src/mcp/bad.ts" },
      { rule: "shared-kernel-takes-only-helpers", from: "src/shared/bad.ts" },
      { rule: "helpers-take-nothing", from: "src/utils/bad.ts" },
    ]);
  });

  it("deps-rules: a type-only import is not checked, also over many lines", () => {
    put("src/run/flows/runner/f.ts", "export type F = 1;\nexport type G = 1;\nexport type H = 1;\n");
    put(
      "src/run/core/types/a.ts",
      'import type { F } from "../../flows/runner/f.js";\nimport type {\n  G,\n} from "../../flows/runner/f.js";\nexport type { H } from "../../flows/runner/f.js";\n',
    );
    expect(cruise()).toEqual([]);
  });

  it("deps-rules: a re-export, a multi-line import and a dynamic import are checked", () => {
    put("src/run/flows/runner/f.ts", "export const F = 1;\nexport const G = 1;\n");
    put("src/run/reports/stats/h.ts", "export const h = 1;\n");
    put(
      "src/run/core/types/a.ts",
      'export { F } from "../../flows/runner/f.js";\nimport {\n  G,\n} from "../../flows/runner/f.js";\nconst h = await import("../../reports/stats/h.js");\n',
    );
    const found = cruise();
    expect(found).toEqual([{ rule: RULE_OF.core, from: "src/run/core/types/a.ts" }, { rule: RULE_OF.core, from: "src/run/core/types/a.ts" }]);
  });

  it("deps-rules: an import is read by the file it resolves to, also over a path that leaves and re-enters", () => {
    put("src/run/blocks/check/b.ts", "export const b = 1;\n");
    put("src/run/blocks/gate/a.ts", 'import { b } from "../gate/../check/b.js";\nexport const a = b;\n');
    expect(cruise()).toEqual([{ rule: RULE_OF.blocks, from: "src/run/blocks/gate/a.ts" }]);
  });

  it("deps-rules: a file outside the five layer folders is not checked by the driver rules", () => {
    put("src/commands/x.ts", "export const x = 1;\n");
    put("src/run/engine/a.ts", 'import { x } from "../../commands/x.js";\nexport const a = x;\n');
    expect(cruise()).toEqual([]);
  });

  it("deps-rules: an import cycle fires no-circular, a cycle of type-only imports does not", () => {
    put("src/utils/a.ts", 'import { b } from "./b.js";\nexport const a = 1 + b;\n');
    put("src/utils/b.ts", 'import { a } from "./a.js";\nexport const b = a;\n');
    put("src/utils/t1.ts", 'import type { T2 } from "./t2.js";\nexport type T1 = T2 | 1;\n');
    put("src/utils/t2.ts", 'import type { T1 } from "./t1.js";\nexport type T2 = T1 | 2;\n');
    const found = cruise();
    expect(found.length).toBeGreaterThan(0);
    expect(new Set(found.map((v) => v.rule))).toEqual(new Set(["no-circular"]));
    // One violation per cycle, on one of its files; never on the type-only pair.
    expect(found.every((v) => v.from === "src/utils/a.ts" || v.from === "src/utils/b.ts")).toBe(true);
  });
});
