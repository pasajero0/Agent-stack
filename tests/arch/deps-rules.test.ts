import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";

// The layer rules and the cycle rule of .dependency-cruiser.cjs, proved on small temp trees.
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const CONFIG = join(REPO, ".dependency-cruiser.cjs");
const BIN = join(REPO, "node_modules", ".bin", "depcruise");

interface Found {
  rule: string;
  from: string;
  to: string;
}

interface Module {
  source: string;
  dependencies: { resolved: string; dependencyTypes: string[] }[];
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

const byFromRule = (a: Found, b: Found): number => (a.from + a.rule + a.to).localeCompare(b.from + b.rule + b.to);

/** Runs dependency-cruiser on `src` of the temp tree; returns the violations (sorted) and the modules it read. */
function run(): { found: Found[]; modules: Module[] } {
  const res = spawnSync(BIN, ["src", "--config", CONFIG, "--output-type", "json"], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
  });
  if (res.error || res.signal) {
    throw new Error(`depcruise did not finish (${res.error?.message ?? ""} ${res.signal ?? ""}): ${res.stderr}`);
  }
  if (!res.stdout) throw new Error(`depcruise gave no output: ${res.stderr}`);
  const out = JSON.parse(res.stdout) as {
    modules: Module[];
    summary: { violations: { rule: { name: string }; from: string; to: string }[] };
  };
  const found = out.summary.violations
    .map((v) => ({ rule: v.rule.name, from: v.from, to: v.to }))
    .sort(byFromRule);
  return { found, modules: out.modules };
}

/** The dependency types depcruise read for the import `from` -> `to`; undefined when it never saw it. */
function depTypes(modules: Module[], from: string, to: string): string[] | undefined {
  return modules.find((m) => m.source === from)?.dependencies.find((d) => d.resolved === to)?.dependencyTypes;
}

function cruise(): Found[] {
  return run().found;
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
        if (!ALLOWED[from].includes(to)) expected.push({ rule: RULE_OF[from], from: file, to: `src/run/${to}/g2/b.ts` });
      }
    }
    expected.sort(byFromRule);
    expect(cruise()).toEqual(expected);
  });

  it("deps-rules: a block imports its own group, never another group of blocks", () => {
    put("src/run/blocks/check/b.ts", "export const b = 1;\n");
    put("src/run/blocks/check/a.ts", 'import { b } from "./b.js";\nexport const a = b;\n');
    put("src/run/blocks/gate/c.ts", 'import { b } from "../check/b.js";\nexport const c = b;\n');
    expect(cruise()).toEqual([
      { rule: RULE_OF.blocks, from: "src/run/blocks/gate/c.ts", to: "src/run/blocks/check/b.ts" },
    ]);
  });

  it("deps-rules: core and reports may import another group of their own layer", () => {
    put("src/run/core/types/t.ts", "export const t = 1;\n");
    put("src/run/core/rules/r.ts", 'import { t } from "../types/t.js";\nexport const r = t;\n');
    put("src/run/reports/stats/s.ts", "export const s = 1;\n");
    put("src/run/reports/metrics/m.ts", 'import { s } from "../stats/s.js";\nexport const m = s;\n');
    const { found, modules } = run();
    expect(depTypes(modules, "src/run/core/rules/r.ts", "src/run/core/types/t.ts")).toBeDefined();
    expect(depTypes(modules, "src/run/reports/metrics/m.ts", "src/run/reports/stats/s.ts")).toBeDefined();
    expect(found).toEqual([]);
  });

  it("deps-rules: driver core takes no run-time import from src/adapters, a type-only import is fine", () => {
    put("src/adapters/x/x.ts", "export const x = 1;\nexport type T = number;\n");
    put("src/run/core/g/a.ts", 'import { x } from "../../../adapters/x/x.js";\nexport const a = x;\n');
    put("src/run/core/g/b.ts", 'import type { T } from "../../../adapters/x/x.js";\nexport const b: T = 1;\n');
    expect(cruise()).toEqual([
      { rule: "driver-core-imports-core-only", from: "src/run/core/g/a.ts", to: "src/adapters/x/x.ts" },
    ]);
  });

  it("deps-rules: no driver layer imports commands, claude, detect, mcp or usage", () => {
    const expected: Found[] = [];
    for (const outside of ["commands", "claude", "detect", "mcp", "usage"]) {
      put(`src/${outside}/x.ts`, "export const x = 1;\n");
      for (const layer of LAYERS) {
        const file = `src/run/${layer}/g_${outside}/a.ts`;
        put(file, `import { x } from "../../../${outside}/x.js";\nexport const a = x;\n`);
        expected.push({ rule: OUTSIDE_RULE, from: file, to: `src/${outside}/x.ts` });
      }
    }
    expected.sort(byFromRule);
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
    const { found, modules } = run();
    for (const layer of LAYERS) {
      expect(depTypes(modules, `src/run/${layer}/g/a.ts`, "src/utils/u.ts")).toBeDefined();
      expect(depTypes(modules, `src/run/${layer}/g/a.ts`, "src/shared/s.ts")).toBeDefined();
    }
    expect(found).toEqual([]);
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
      { rule: "installer-does-not-use-the-driver", from: "src/claude/bad.ts", to: "src/commands/c.ts" },
      { rule: "installer-does-not-use-the-driver", from: "src/mcp/bad.ts", to: "src/run/core/g/r.ts" },
      { rule: "shared-kernel-takes-only-helpers", from: "src/shared/bad.ts", to: "src/commands/c.ts" },
      { rule: "helpers-take-nothing", from: "src/utils/bad.ts", to: "src/shared/s.ts" },
    ]);
  });

  it("deps-rules: a helper takes no file outside src, nor another folder of src; a sub-folder of helpers is fine", () => {
    put("package.json", "{}\n");
    put("src/claude/x.ts", "export const x = 1;\n");
    put("src/utils/sub/x.ts", "export const x = 1;\n");
    put("src/utils/ok.ts", 'import { x } from "./sub/x.js";\nimport { readFileSync } from "node:fs";\nexport const ok = [x, readFileSync];\n');
    put("src/utils/out.ts", 'import pkg from "../../package.json";\nexport const out = pkg;\n');
    put("src/utils/other.ts", 'import { x } from "../claude/x.js";\nexport const other = x;\n');
    const { found, modules } = run();
    expect(depTypes(modules, "src/utils/ok.ts", "src/utils/sub/x.ts")).toBeDefined();
    expect(found).toEqual([
      { rule: "helpers-take-nothing", from: "src/utils/other.ts", to: "src/claude/x.ts" },
      { rule: "helpers-take-nothing", from: "src/utils/out.ts", to: "package.json" },
    ]);
  });

  it("deps-rules: a shared-kernel file takes no file outside src and no other folder of src", () => {
    put("package.json", "{}\n");
    put("src/utils/u.ts", "export const u = 1;\n");
    put("src/shared/s.ts", "export const s = 1;\n");
    put("src/commands/c.ts", "export const c = 1;\n");
    put("src/shared/ok.ts", 'import { u } from "../utils/u.js";\nimport { s } from "./s.js";\nexport const ok = u + s;\n');
    put("src/shared/out.ts", 'import pkg from "../../package.json";\nexport const out = pkg;\n');
    const { found, modules } = run();
    expect(depTypes(modules, "src/shared/ok.ts", "src/utils/u.ts")).toBeDefined();
    expect(found).toEqual([{ rule: "shared-kernel-takes-only-helpers", from: "src/shared/out.ts", to: "package.json" }]);
  });

  it("deps-rules: a type-only import is not checked, also over many lines", () => {
    put("src/run/flows/runner/f.ts", "export type F = 1;\nexport type G = 1;\nexport type H = 1;\n");
    put(
      "src/run/core/types/a.ts",
      'import type { F } from "../../flows/runner/f.js";\nimport type {\n  G,\n} from "../../flows/runner/f.js";\nexport type { H } from "../../flows/runner/f.js";\n',
    );
    const { found, modules } = run();
    expect(depTypes(modules, "src/run/core/types/a.ts", "src/run/flows/runner/f.ts")).toContain("type-only");
    expect(found).toEqual([]);
  });

  it("deps-rules: a module imported as a type and at run time by the same file is a violation", () => {
    put("src/run/flows/runner/f.ts", "export type T = 1;\nexport const v = 1;\n");
    put(
      "src/run/core/types/a.ts",
      'import type { T } from "../../flows/runner/f.js";\nimport { v } from "../../flows/runner/f.js";\nexport const a: T = v;\n',
    );
    expect(cruise()).toEqual([
      { rule: RULE_OF.core, from: "src/run/core/types/a.ts", to: "src/run/flows/runner/f.ts" },
    ]);
  });

  it("deps-rules: a plain import, a re-export and a multi-line import are each checked", () => {
    put("src/run/flows/runner/f1.ts", "export const F1 = 1;\n");
    put("src/run/flows/runner/f2.ts", "export const F2 = 1;\n");
    put("src/run/flows/runner/f3.ts", "export const F3 = 1;\n");
    put(
      "src/run/core/types/a.ts",
      'import { F1 } from "../../flows/runner/f1.js";\nexport { F2 } from "../../flows/runner/f2.js";\nimport {\n  F3,\n} from "../../flows/runner/f3.js";\nexport const a = [F1, F3];\n',
    );
    const from = "src/run/core/types/a.ts";
    expect(cruise()).toEqual([
      { rule: RULE_OF.core, from, to: "src/run/flows/runner/f1.ts" },
      { rule: RULE_OF.core, from, to: "src/run/flows/runner/f2.ts" },
      { rule: RULE_OF.core, from, to: "src/run/flows/runner/f3.ts" },
    ]);
  });

  it("deps-rules: a dynamic import is checked", () => {
    put("src/run/reports/stats/h.ts", "export const h = 1;\n");
    put("src/run/core/types/a.ts", 'export const h = await import("../../reports/stats/h.js");\n');
    expect(cruise()).toEqual([
      { rule: RULE_OF.core, from: "src/run/core/types/a.ts", to: "src/run/reports/stats/h.ts" },
    ]);
  });

  it("deps-rules: an import is read by the file it resolves to, also over a path that leaves and re-enters", () => {
    put("src/run/blocks/check/b.ts", "export const b = 1;\n");
    put("src/run/blocks/gate/a.ts", 'import { b } from "../gate/../check/b.js";\nexport const a = b;\n');
    expect(cruise()).toEqual([
      { rule: RULE_OF.blocks, from: "src/run/blocks/gate/a.ts", to: "src/run/blocks/check/b.ts" },
    ]);
  });

  it("deps-rules: a file outside the five layer folders is not checked by the driver rules", () => {
    put("src/commands/x.ts", "export const x = 1;\n");
    put("src/run/engine/a.ts", 'import { x } from "../../commands/x.js";\nexport const a = x;\n');
    const { found, modules } = run();
    expect(depTypes(modules, "src/run/engine/a.ts", "src/commands/x.ts")).toBeDefined();
    expect(found).toEqual([]);
  });

  it("deps-rules: a cycle of two run-time imports fires no-circular", () => {
    put("src/utils/a.ts", 'import { b } from "./b.js";\nexport const a = 1 + b;\n');
    put("src/utils/b.ts", 'import { a } from "./a.js";\nexport const b = a;\n');
    const found = cruise();
    expect(found.length).toBeGreaterThan(0);
    expect(new Set(found.map((v) => v.rule))).toEqual(new Set(["no-circular"]));
    expect(found.every((v) => v.from === "src/utils/a.ts" || v.from === "src/utils/b.ts")).toBe(true);
  });

  it("deps-rules: a cycle closed by one type-only import is not a run-time cycle", () => {
    put("src/utils/m1.ts", 'import { x } from "./m2.js";\nexport const y = x;\n');
    put("src/utils/m2.ts", 'import type { y } from "./m1.js";\nexport const x = 1;\nexport type Z = typeof y;\n');
    const { found, modules } = run();
    expect(depTypes(modules, "src/utils/m2.ts", "src/utils/m1.ts")).toContain("type-only");
    expect(found).toEqual([]);
  });

  it("deps-rules: a cycle of two type-only imports is not counted", () => {
    put("src/utils/t1.ts", 'import type { T2 } from "./t2.js";\nexport type T1 = T2 | 1;\n');
    put("src/utils/t2.ts", 'import type { T1 } from "./t1.js";\nexport type T2 = T1 | 2;\n');
    const { found, modules } = run();
    expect(depTypes(modules, "src/utils/t1.ts", "src/utils/t2.ts")).toContain("type-only");
    expect(depTypes(modules, "src/utils/t2.ts", "src/utils/t1.ts")).toContain("type-only");
    expect(found).toEqual([]);
  });
});
