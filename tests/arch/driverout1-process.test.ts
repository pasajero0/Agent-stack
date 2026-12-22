import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";
import { homeProblems, oldPathUses, REPO } from "../helpers/moved-paths.js";

// driverout1 Task 1: the process and load adapters move to src/adapters; the layer rule of src/adapters.
const MOVES: Record<string, string> = {
  "src/run/adapters/process/process-group.ts": "src/adapters/process/process-group.ts",
  "src/run/adapters/process/proc-list.ts": "src/adapters/process/proc-list.ts",
  "src/run/adapters/process/outer-sandbox.ts": "src/adapters/process/outer-sandbox.ts",
  "src/run/adapters/load/load-source.ts": "src/adapters/load/load-source.ts",
  "tests/run/ts-loader.mjs": "tests/helpers/ts-loader.mjs",
};
const RULE = "adapters-take-only-adapters-helpers-and-shared";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "driverout1-layers-"));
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

function broken(): string[] {
  const bin = join(REPO, "node_modules", ".bin", "depcruise");
  const res = spawnSync(bin, ["src", "--config", join(REPO, ".dependency-cruiser.cjs"), "--output-type", "json"], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
  });
  if (res.error || res.signal || !res.stdout) throw new Error(`depcruise did not finish: ${res.stderr}`);
  const out = JSON.parse(res.stdout) as { summary: { violations: { rule: { name: string } }[] } };
  return [...new Set(out.summary.violations.map((v) => v.rule.name))];
}

const mod = `/** m. */\nexport const x = 1;\n`;

describe("driverout1 process and load adapters", () => {
  it("driverout1 AC-1: the process and load adapters and ts-loader.mjs are at their new homes", () => {
    expect(homeProblems(MOVES)).toEqual([]);
  });

  it("driverout1 AC-1: no import, mock, URL or config line names an old path of the process and load adapters", () => {
    expect(oldPathUses(MOVES)).toEqual([]);
  });

  it("driverout1 AC-1: src/adapters importing src/run as a value breaks the rule adapters-take-only-adapters-helpers-and-shared", () => {
    put("src/run/core/rules/r.ts", mod);
    put("src/adapters/a.ts", `/** a. */\nimport { x } from "../run/core/rules/r.js";\nexport const a = x;\n`);
    expect(broken()).toContain(RULE);
  });

  it("driverout1 AC-1: src/adapters importing src/run as a type, or src/utils and src/shared as values, is allowed", () => {
    put("src/run/core/rules/r.ts", mod);
    put("src/utils/u.ts", mod);
    put("src/shared/s.ts", mod);
    put(
      "src/adapters/a.ts",
      `/** a. */\nimport type { x as t } from "../run/core/rules/r.js";\nimport { x as u } from "../utils/u.js";\nimport { x as s } from "../shared/s.js";\nexport type A = typeof t;\nexport const a = [u, s];\n`,
    );
    expect(broken()).not.toContain(RULE);
  });

  it("driverout1 AC-1: a folder of the runner importing src/adapters as a value is allowed", () => {
    put("src/adapters/a.ts", mod);
    put("src/switchboard/b.ts", `/** b. */\nimport { x } from "../adapters/a.js";\nexport const b = x;\n`);
    expect(broken()).toEqual([]);
  });
});
