/** driverout1: the guards' copy of the manifest rules; the cases of tests/run/frozen.test.ts that pin it. */
import { afterEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { write } from "../hooks/fixture.js";
import { configChanges } from "../../src/guards/configs.js";
import { isManifest, manifestChanges, named } from "../../src/guards/frozen-manifest.js";
import { based, changedPaths, cleanRepos, sh } from "./git-fixtures.js";

afterEach(() => cleanRepos());

const GLOBS = ["*.test.*", "tests/*"];
const changes = (dir: string, base: string): string[] => changedPaths(dir, base).filter(isManifest).flatMap((p) => manifestChanges(dir, base, p));

describe("frozen tests and check configs (AC-66)", () => {
  it("v04 AC-66: a weakened or removed script in package.json is a change; a new script is not", () => {
    const pkg = (scripts: Record<string, string>): string => `${JSON.stringify({ name: "x", scripts }, null, 2)}\n`;
    const { dir, base } = based({ "package.json": pkg({ test: "node --test", lint: "eslint ." }) });
    write(dir, "package.json", pkg({ test: "node --test || true", count: "node scripts/count.js" }));
    expect(changes(dir, base)).toEqual([
      "changed script test in package.json (now: node --test || true)",
      "deleted script lint in package.json",
    ]);
  });

  it("v04 AC-66: a new or changed dependency is a change, in a nested and in a new package.json too; a removed one is not", () => {
    const { dir, base } = based({
      "package.json": `${JSON.stringify({ dependencies: { a: "^1.0.0", gone: "^1.0.0" }, devDependencies: { vitest: "^2.0.0" } })}\n`,
    });
    write(dir, "package.json", `${JSON.stringify({ dependencies: { a: "^1.0.0", "left-pad": "^1.3.0" }, devDependencies: { vitest: "^3.0.0" }, pnpm: { overrides: { b: "1.0.0" } } })}\n`);
    write(dir, "packages/web/package.json", `${JSON.stringify({ name: "web", dependencies: { react: "^19.0.0" } })}\n`);
    expect(changes(dir, base)).toEqual([
      "new dependency left-pad in package.json (dependencies: ^1.3.0)",
      "changed dependency vitest in package.json (devDependencies: ^2.0.0 → ^3.0.0)",
      "new dependency b in package.json (pnpm.overrides: 1.0.0)",
      "new dependency react in packages/web/package.json (dependencies: ^19.0.0)",
    ]);
  });

  it("v04 AC-66: a package.json that is no longer JSON is a change, keyed by content; a long script value is cut and hashed", () => {
    const { dir, base } = based({ "package.json": `${JSON.stringify({ scripts: { test: "vitest run" } })}\n` });
    write(dir, "package.json", "{ not json\n");
    const now = sh(dir, "hash-object", "--", "package.json").slice(0, 7);
    expect(changes(dir, base)).toEqual([`package.json is not valid JSON (now ${now})`]);
    const long = `vitest run ${"--reporter=dot ".repeat(10)}|| true`;
    write(dir, "package.json", `${JSON.stringify({ scripts: { test: long } })}\n`);
    const [line] = changes(dir, base);
    expect(line).toMatch(/^changed script test in package\.json \(now: vitest run --reporter=dot .{50,}… [0-9a-f]{7}\)$/);
    expect(line?.length).toBeLessThan(150);
    write(dir, "package.json", `${JSON.stringify({ scripts: { test: `${long} ` } })}\n`);
    expect(changes(dir, base)).not.toEqual([line]);
    // A newline would break the gate list: it is replaced, and the hash keeps the line keyed by content.
    write(dir, "package.json", `${JSON.stringify({ scripts: { test: "vitest\nrun" } })}\n`);
    expect(changes(dir, base)).toEqual([expect.stringMatching(/^changed script test in package\.json \(now: vitest run… [0-9a-f]{7}\)$/)]);
  });

  it("v04 AC-66: check settings inside package.json and pnpm-workspace.yaml are compared", () => {
    const { dir, base } = based({
      "package.json": `${JSON.stringify({ jest: { testMatch: ["**/*.test.js"] }, eslintConfig: { rules: {} } })}\n`,
      "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    });
    write(dir, "package.json", `${JSON.stringify({ jest: { testPathIgnorePatterns: ["/"] }, mocha: { spec: "none" } })}\n`);
    write(dir, "pnpm-workspace.yaml", "packages:\n  - apps/*\ncatalog:\n  react: 19.0.0\n");
    const changes = configChanges(dir, base, GLOBS, changedPaths(dir, base)).stops;
    expect(changes).toContain(`changed check config pnpm-workspace.yaml (now ${sh(dir, "hash-object", "--", "pnpm-workspace.yaml").slice(0, 7)})`);
    expect(changes).toContainEqual(expect.stringMatching(/^changed setting jest in package\.json \(now [0-9a-f]{7}\)$/));
    expect(changes).toContain("deleted setting eslintConfig in package.json");
    expect(changes).toContainEqual(expect.stringMatching(/^changed setting mocha in package\.json \(now [0-9a-f]{7}\)$/));
  });

  it("v04 AC-66: a control character in a dependency name cannot hide a line; a deleted package.json lists its scripts", () => {
    const { dir, base } = based({ "package.json": `${JSON.stringify({ scripts: { test: "vitest run" } })}\n`, "web/package.json": "{}\n" });
    write(dir, "web/package.json", `${JSON.stringify({ dependencies: { "a\u001b[1A\u001b[2Kb": "1.0.0" } })}\n`);
    rmSync(join(dir, "package.json"));
    const found = changes(dir, base);
    expect(found).toContain("deleted script test in package.json");
    expect(found).toContainEqual(expect.stringMatching(/^new dependency a \[1A \[2Kb… [0-9a-f]{7} in web\/package\.json \(dependencies: 1\.0\.0\)$/));
    expect(found.join("\n")).not.toContain("\u001b");
  });

  it("v04 AC-66: package.json with only a version bump or a new field is no change", () => {
    const { dir, base } = based({ "package.json": `${JSON.stringify({ version: "1.0.0", scripts: { test: "x" }, dependencies: { a: "1" } })}\n` });
    write(dir, "package.json", `${JSON.stringify({ version: "1.1.0", description: "d", scripts: { test: "x" }, dependencies: { a: "1" } }, null, 2)}\n`);
    expect(changes(dir, base)).toEqual([]);
  });

  it("driverout1 AC-5: a new peer dependency is a change", () => {
    const { dir, base } = based({ "package.json": "{}\n" });
    write(dir, "package.json", `${JSON.stringify({ peerDependencies: { react: "^19.0.0" } })}\n`);
    expect(changes(dir, base)).toEqual(["new dependency react in package.json (peerDependencies: ^19.0.0)"]);
  });

  it("driverout1 AC-5: a manifest is a package.json in any folder; a name in a change line is cleaned and never cut", () => {
    expect(["package.json", "a/b/package.json", "package-lock.json"].map(isManifest)).toEqual([true, true, false]);
    const long = "x".repeat(200);
    expect(named(long)).toBe(long);
    expect(named("a\nb")).toMatch(/^a b… [0-9a-f]{7}$/);
  });
});
