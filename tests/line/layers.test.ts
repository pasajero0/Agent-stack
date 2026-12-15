import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";

// The layer rules of src/line/ in .dependency-cruiser.cjs, proved on small temp trees.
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

describe("layer rules of src/line/", () => {
  it("L1 AC-21: src/run/ importing src/line/ breaks a rule", () => {
    put("src/line/switchboard/a.ts", mod("a"));
    put("src/run/core/rules/r.ts", `/** r. */\nimport { x } from "../../../line/switchboard/a.js";\nexport const r = x;\n`);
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
  ])("L1 AC-21: src/line/ importing %s breaks a rule", (target) => {
    put(target, mod("t"));
    const rel = target.replace(/^src\//, "").replace(/\.ts$/, ".js");
    put("src/line/switchboard/a.ts", `/** a. */\nimport { x } from "../../${rel}";\nexport const a = x;\n`);
    expect(broken()).toContain("line-takes-only-adapters-helpers-and-shared");
  });

  it.each([
    ["src/run/adapters/git/g.ts"],
    ["src/utils/u.ts"],
    ["src/shared/s.ts"],
    ["src/line/other/o.ts"],
    ["src/run/blocks/check/checks.ts"],
    ["src/run/blocks/check/related-files.ts"],
    ["src/run/blocks/check/test-files.ts"],
    ["src/run/core/config/allow-list.ts"],
    ["src/run/core/config/config.ts"],
    ["src/run/core/config/gates-raw.ts"],
  ])(
    "L1 AC-21: src/line/ importing %s is allowed",
    (target) => {
      put(target, mod("t"));
      const rel = target.replace(/^src\//, "").replace(/\.ts$/, ".js");
      put("src/line/switchboard/a.ts", `/** a. */\nimport { x } from "../../${rel}";\nexport const a = x;\n`);
      expect(broken()).toEqual([]);
    },
  );
});
