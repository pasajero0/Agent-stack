import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";

// The arrows between the six folders of the runner (src/runner, guards, checks, roles, switchboard, journal) in .dependency-cruiser.cjs, proved on small temp trees.
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const CONFIG = join(REPO, ".dependency-cruiser.cjs");
const BIN = join(REPO, "node_modules", ".bin", "depcruise");

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "line-layers-"));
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

/** The names of the rules the temp tree breaks. */
function broken(): string[] {
  const res = spawnSync(BIN, ["src", "--config", CONFIG, "--output-type", "json"], { cwd: root, encoding: "utf8", timeout: 30_000 });
  if (res.error || res.signal) {
    throw new Error(`depcruise did not finish (${res.error?.message ?? ""} ${res.signal ?? ""}): ${res.stderr}`);
  }
  if (!res.stdout) throw new Error(`depcruise gave no output: ${res.stderr}`);
  const out = JSON.parse(res.stdout) as { summary: { violations: { rule: { name: string } }[] } };
  return [...new Set(out.summary.violations.map((v) => v.rule.name))];
}

const mod = (path: string): string => `/** m. */\nexport const x = 1;\n`.replace("m.", path);

/** Who may import whom, as run-time values (a type-only import is free). */
const ARROWS: Record<string, string[]> = {
  runner: ["checks", "guards", "journal", "switchboard"],
  checks: ["guards", "switchboard"],
  guards: ["switchboard"],
  roles: ["guards", "switchboard"],
  journal: ["switchboard"],
  switchboard: [],
};
const FOLDERS = Object.keys(ARROWS);

/** The name of the rule that guards the imports of one folder. */
const RULE: Record<string, string> = {
  runner: "runner-takes-checks-guards-journal-and-switchboard",
  checks: "checks-take-guards-and-switchboard",
  guards: "guards-take-switchboard",
  roles: "roles-take-guards-and-switchboard",
  journal: "journal-takes-switchboard",
  switchboard: "switchboard-takes-only-adapters-helpers-and-shared",
};

/** `from` imports the file `b` of folder `to`, as a value or as a type. */
function link(from: string, to: string, kind: "value" | "type"): void {
  put(`src/${to}/b.ts`, mod("b"));
  const imp = kind === "type" ? "import type { x }" : "import { x }";
  put(`src/${from}/a.ts`, `/** a. */\n${imp} from "../${to}/b.js";\nexport type A = typeof x;\n`);
}

describe("arrows between the folders of the runner", () => {
  const pairs = FOLDERS.flatMap((from) => FOLDERS.filter((to) => to !== from).map((to) => [from, to] as const));

  it.each(pairs.filter(([f, t]) => !ARROWS[f]!.includes(t)))("A1: %s importing %s as a value breaks its rule", (from, to) => {
    link(from, to, "value");
    expect(broken()).toContain(RULE[from]);
  });

  it.each(pairs.filter(([f, t]) => ARROWS[f]!.includes(t)))("A2: %s importing %s as a value is allowed", (from, to) => {
    link(from, to, "value");
    expect(broken()).toEqual([]);
  });

  it.each(pairs)("A3: %s importing %s as a type is always allowed", (from, to) => {
    link(from, to, "type");
    expect(broken()).toEqual([]);
  });

  it("A4: a folder importing its own files is allowed", () => {
    put("src/guards/b.ts", mod("b"));
    put("src/guards/a.ts", `/** a. */\nimport { x } from "./b.js";\nexport const a = x;\n`);
    expect(broken()).toEqual([]);
  });

  it.each(FOLDERS)("A5: %s importing src/commands as a value breaks its rule", (from) => {
    put("src/commands/c.ts", mod("c"));
    put(`src/${from}/a.ts`, `/** a. */\nimport { x } from "../commands/c.js";\nexport const a = x;\n`);
    expect(broken()).toContain(RULE[from]);
  });
});

describe("layer rules of the folders of the runner", () => {
  it("L1 AC-21: src/run/ importing a folder of the runner breaks a rule", () => {
    put("src/switchboard/a.ts", mod("a"));
    put("src/run/core/rules/r.ts", `/** r. */\nimport { x } from "../../../switchboard/a.js";\nexport const r = x;\n`);
    expect(broken()).toContain("driver-does-not-use-the-line");
  });

  it.each([
    ["src/run/flows/gates/f.ts"],
    ["src/run/blocks/gate/g.ts"],
    ["src/run/blocks/role/r.ts"],
    ["src/run/reports/stats/s.ts"],
    ["src/commands/c.ts"],
    // Neighbours of the allowed files below: the rule names files, not folders.
    ["src/run/blocks/check/frozen.ts"],
    ["src/run/blocks/check/checks-more.ts"],
    ["src/run/core/config/modes.ts"],
  ])("L1 AC-21: a folder of the runner importing %s breaks a rule", (target) => {
    put(target, mod("t"));
    const rel = target.replace(/^src\//, "").replace(/\.ts$/, ".js");
    put("src/switchboard/a.ts", `/** a. */\nimport { x } from "../${rel}";\nexport const a = x;\n`);
    expect(broken()).toContain(RULE.switchboard);
  });

  it.each([
    ["src/run/adapters/git/g.ts"],
    ["src/utils/u.ts"],
    ["src/shared/s.ts"],
    ["src/run/blocks/check/checks.ts"],
    ["src/run/blocks/check/related-files.ts"],
    ["src/run/blocks/check/test-files.ts"],
    ["src/run/core/config/allow-list.ts"],
    ["src/run/core/config/config.ts"],
    ["src/run/core/config/gates-raw.ts"],
  ])(
    "L1 AC-21: a folder of the runner importing %s is allowed",
    (target) => {
      put(target, mod("t"));
      const rel = target.replace(/^src\//, "").replace(/\.ts$/, ".js");
      put("src/switchboard/a.ts", `/** a. */\nimport { x } from "../${rel}";\nexport const a = x;\n`);
      expect(broken()).toEqual([]);
    },
  );
});
