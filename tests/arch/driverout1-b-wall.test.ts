/** driverout1 Task 10: the wall around the driver, and the table "Where a new thing goes" of CODEMAP.md. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";
import { REMOVED, UNTIL_REMOVAL } from "../helpers/removal-files.js";
import { runImports } from "../helpers/run-imports.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));

/** The only files outside the driver's folders that may import it; each is gone or edited at the removal. */
const MAY_IMPORT = new Set([
  "src/cli.ts",
  "src/commands/run.ts",
  "src/commands/metrics.ts",
  "src/commands/metrics-end.ts",
  ...REMOVED,
  ...UNTIL_REMOVAL,
]);

/** One file of each kind that a folder of the runner could import before the wall. */
const DRIVER_TARGETS = [
  "run/adapters/git/g",
  "run/blocks/check/checks",
  "run/core/config/config",
  "run/core/rules/schemas",
  "run/core/run-file/store",
];

let root = "";
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = "";
});

function put(file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

/** The imports of the temp tree that break a rule, as `<from> -> <to>`. */
function refused(): string[] {
  const bin = join(REPO, "node_modules", ".bin", "depcruise");
  const config = join(REPO, ".dependency-cruiser.cjs");
  const res = spawnSync(bin, ["src", "--config", config, "--output-type", "json"], { cwd: root, encoding: "utf8", timeout: 30_000 });
  if (res.error || res.signal || !res.stdout) throw new Error(`depcruise did not finish (${res.error?.message ?? res.signal ?? ""}): ${res.stderr}`);
  const out = JSON.parse(res.stdout) as { summary: { violations: { from: string; to: string }[] } };
  return out.summary.violations.map((v) => `${v.from} -> ${v.to}`).sort();
}

describe("driverout1 Task 10", () => {
  it("driverout1 AC-3: outside src/run and tests/run only cli.ts, run.ts, metrics.ts and metrics-end.ts, metrics2-readme.test.ts and the test files of the removal import driver code", () => {
    const left = runImports(["src", "tests"]).filter((line) => {
      const file = line.slice(0, line.indexOf(":"));
      return !file.startsWith("src/run/") && !file.startsWith("tests/run/") && !MAY_IMPORT.has(file);
    });
    expect(left).toEqual([]);
  });

  it.each(["runner", "checks", "guards", "roles", "journal", "switchboard"])(
    "driverout1 AC-3: a runner folder that imports src/run as a value breaks the layer check (%s)",
    (folder) => {
      root = mkdtempSync(join(tmpdir(), "wall-"));
      put("tsconfig.json", JSON.stringify({ compilerOptions: { module: "ESNext", moduleResolution: "bundler", target: "ES2022" } }));
      for (const target of DRIVER_TARGETS) put(`src/${target}.ts`, "/** t. */\nexport const x = 1;\n");
      const imports = DRIVER_TARGETS.map((target, i) => `import { x as x${i} } from "../${target}.js";\n`);
      put(`src/${folder}/a.ts`, `/** a. */\n${imports.join("")}export const a = [${DRIVER_TARGETS.map((_, i) => `x${i}`).join(", ")}];\n`);
      expect(refused()).toEqual(DRIVER_TARGETS.map((target) => `src/${folder}/a.ts -> src/${target}.ts`).sort());
    },
  );

  it("driverout1 AC-4: each path in the rows of \"Where a new thing goes\" exists and none is under src/run", () => {
    const map = readFileSync(join(REPO, "CODEMAP.md"), "utf8");
    const table = map.split("### Where a new thing goes")[1]?.split("### Blocks and entry functions")[0] ?? "";
    const paths = [...table.matchAll(/`([^`]+)`/g)].map((m) => m[1]!).filter((t) => t.includes("/"));
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.filter((p) => !existsSync(join(REPO, p)))).toEqual([]);
    expect(paths.filter((p) => p === "src/run" || p.startsWith("src/run/"))).toEqual([]);
  });
});
