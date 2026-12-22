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

const ADAPTERS_RULE = "adapters-take-only-adapters-helpers-and-shared";

describe("deps-rules (dependency-cruiser)", () => {
  it("deps-rules: helpers take nothing, the shared kernel takes only helpers, the installer avoids the driver", () => {
    put("src/utils/u.ts", "export const u = 1;\n");
    put("src/shared/s.ts", "export const s = 1;\n");
    put("src/commands/c.ts", "export const c = 1;\n");
    put("src/utils/bad.ts", 'import { s } from "../shared/s.js";\nexport const bad = s;\n');
    put("src/shared/bad.ts", 'import { c } from "../commands/c.js";\nexport const bad = c;\n');
    put("src/claude/bad.ts", 'import { c } from "../commands/c.js";\nexport const bad = c;\n');
    put("src/shared/good.ts", 'import { u } from "../utils/u.js";\nexport const good = u;\n');
    expect(cruise()).toEqual([
      { rule: "installer-does-not-use-the-commands", from: "src/claude/bad.ts", to: "src/commands/c.ts" },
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
    put("src/commands/f.ts", "export type F = 1;\nexport type G = 1;\nexport type H = 1;\n");
    put(
      "src/adapters/g/a.ts",
      'import type { F } from "../../commands/f.js";\nimport type {\n  G,\n} from "../../commands/f.js";\nexport type { H } from "../../commands/f.js";\n',
    );
    const { found, modules } = run();
    expect(depTypes(modules, "src/adapters/g/a.ts", "src/commands/f.ts")).toContain("type-only");
    expect(found).toEqual([]);
  });

  it("deps-rules: a module imported as a type and at run time by the same file is a violation", () => {
    put("src/commands/f.ts", "export type T = 1;\nexport const v = 1;\n");
    put(
      "src/adapters/g/a.ts",
      'import type { T } from "../../commands/f.js";\nimport { v } from "../../commands/f.js";\nexport const a: T = v;\n',
    );
    expect(cruise()).toEqual([{ rule: ADAPTERS_RULE, from: "src/adapters/g/a.ts", to: "src/commands/f.ts" }]);
  });

  it("deps-rules: a plain import, a re-export and a multi-line import are each checked", () => {
    put("src/commands/f1.ts", "export const F1 = 1;\n");
    put("src/commands/f2.ts", "export const F2 = 1;\n");
    put("src/commands/f3.ts", "export const F3 = 1;\n");
    put(
      "src/adapters/g/a.ts",
      'import { F1 } from "../../commands/f1.js";\nexport { F2 } from "../../commands/f2.js";\nimport {\n  F3,\n} from "../../commands/f3.js";\nexport const a = [F1, F3];\n',
    );
    const from = "src/adapters/g/a.ts";
    expect(cruise()).toEqual([
      { rule: ADAPTERS_RULE, from, to: "src/commands/f1.ts" },
      { rule: ADAPTERS_RULE, from, to: "src/commands/f2.ts" },
      { rule: ADAPTERS_RULE, from, to: "src/commands/f3.ts" },
    ]);
  });

  it("deps-rules: a dynamic import is checked", () => {
    put("src/commands/h.ts", "export const h = 1;\n");
    put("src/adapters/g/a.ts", 'export const h = await import("../../commands/h.js");\n');
    expect(cruise()).toEqual([{ rule: ADAPTERS_RULE, from: "src/adapters/g/a.ts", to: "src/commands/h.ts" }]);
  });

  it("deps-rules: an import is read by the file it resolves to, also over a path that leaves and re-enters", () => {
    put("src/commands/b.ts", "export const b = 1;\n");
    put("src/adapters/g/a.ts", 'import { b } from "../g/../../commands/b.js";\nexport const a = b;\n');
    expect(cruise()).toEqual([{ rule: ADAPTERS_RULE, from: "src/adapters/g/a.ts", to: "src/commands/b.ts" }]);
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
