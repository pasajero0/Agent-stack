/** driverout1 Task 15a: the layer rules, the clone check, the scanners and the code map no longer know the driver. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const read = (file: string): string => readFileSync(join(REPO, file), "utf8");

interface Rule {
  name: string;
  comment?: string;
  from: object;
  to: object;
}
const { forbidden } = createRequire(import.meta.url)("../../.dependency-cruiser.cjs") as { forbidden: Rule[] };

/** A folder of the driver: written whole, as one choice of a group, or as the parts of a path.join. */
const DRIVER_PATH = /(?:src|tests)\/run\/|(?:src|tests)\/\([^)]*\brun[|)]|["'](?:src|tests)["'],\s*["']run["']/;

const files = (path: string): string[] =>
  statSync(join(REPO, path)).isDirectory() ? readdirSync(join(REPO, path)).flatMap((n) => files(`${path}/${n}`)) : [path];

describe("driverout1 Task 15a", () => {
  it("driverout1 AC-2: no rule of .dependency-cruiser.cjs names src/run", () => {
    const named = forbidden.filter((r) => {
      const text = JSON.stringify([r.name, r.comment, r.from, r.to]);
      return DRIVER_PATH.test(text) || /driver/i.test(text);
    });
    expect(named.map((r) => r.name)).toEqual([]);
  });

  it("driverout1 AC-3: .dependency-cruiser.cjs, .jscpd.json, knip.json, .knip-suppressions.json, vitest.config.ts, package.json and scripts/arch name no path under src/run or tests/run", () => {
    const list = [
      ".dependency-cruiser.cjs",
      ".jscpd.json",
      "knip.json",
      ".knip-suppressions.json",
      "vitest.config.ts",
      "package.json",
      ...files("scripts/arch"),
    ];
    const hits = list.flatMap((file) =>
      read(file)
        .split("\n")
        .flatMap((line, i) => (DRIVER_PATH.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : [])),
    );
    expect(hits).toEqual([]);
  });

  it("driverout1 AC-3: the clone check reads src/adapters and the six runner folders, and each path exists", () => {
    const { path } = JSON.parse(read(".jscpd.json")) as { path: string[] };
    const folders = ["adapters", "runner", "guards", "checks", "roles", "switchboard", "journal"].map((n) => `src/${n}`);
    expect([...path].sort()).toEqual(folders.sort());
    expect(path.filter((p) => !existsSync(join(REPO, p)))).toEqual([]);
  });

  it("driverout1 AC-4: each path of the whole card in CODEMAP.md exists and none is under src/run", () => {
    const card = read("CODEMAP.md").split("## Architecture card")[1]?.split("\n## ")[0] ?? "";
    const paths = [...card.matchAll(/(?:\.agents|src|templates|scripts)\/[\w./-]*\w/g)].map((m) => m[0]);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.filter((p) => !existsSync(join(REPO, p)))).toEqual([]);
    expect(paths.filter((p) => p === "src/run" || p.startsWith("src/run/"))).toEqual([]);
  });
});
