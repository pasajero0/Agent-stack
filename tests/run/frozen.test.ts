import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { passedConfigChanges, testChanges } from "../../src/run/blocks/check/frozen.js";
import { repo, sh } from "./engine-fixture.js";

afterEach(() => cleanupProjects());

const GLOBS = ["*.test.*", "tests/*"];
const JS = 'it("a", () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\ntest("b", () => {\n  expect(3).toBe(3);\n});\n';

/** A repo whose base commit holds `files`; returns the dir and the base sha. */
function based(files: Record<string, string>): { dir: string; base: string } {
  const { dir } = repo();
  for (const [p, c] of Object.entries(files)) write(dir, p, c);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "test: base");
  return { dir, base: sh(dir, "rev-parse", "HEAD") };
}

describe("frozen tests and check configs (AC-66)", () => {
  it("v04 AC-66: a deleted test file is a change", () => {
    const { dir, base } = based({ "src/a.test.ts": JS });
    rmSync(join(dir, "src/a.test.ts"));
    expect(testChanges(dir, base, GLOBS)).toEqual(["deleted test file src/a.test.ts"]);
  });

  it("v04 AC-66: fewer tests, fewer assertions and more skip marks are changes", () => {
    const { dir, base } = based({ "src/a.test.ts": JS });
    write(dir, "src/a.test.ts", 'it.skip("a", () => {\n  expect(1).toBe(1);\n});\n');
    expect(testChanges(dir, base, GLOBS)).toEqual([
      "src/a.test.ts: tests 2 → 1",
      "src/a.test.ts: assertions 3 → 1",
      "src/a.test.ts: skip marks 0 → 1",
    ]);
  });

  it("v04 AC-66: Python tests and asserts are counted too", () => {
    const { dir, base } = based({ "tests/test_a.py": "def test_a():\n    assert 1 == 1\n    assert 2 == 2\n" });
    write(dir, "tests/test_a.py", "def test_a():\n    assert 1 == 1\n");
    expect(testChanges(dir, base, GLOBS)).toEqual(["tests/test_a.py: assertions 2 → 1"]);
  });

  it("v04 AC-66: added tests, a new test file, a code change and `re.test(` are no change", () => {
    const { dir, base } = based({ "src/a.test.ts": JS, "src/a.ts": "export const a = /x/.test('x');\n" });
    write(dir, "src/a.test.ts", `${JS}it("c", () => {\n  expect(4).toBe(4);\n});\n`);
    write(dir, "src/b.test.ts", JS);
    write(dir, "src/a.ts", "export const a = 2;\n");
    expect(testChanges(dir, base, GLOBS)).toEqual([]);
  });

  it("v04 AC-66: a check config that exists at the base and changed is a change, keyed by its content; a new one is not", () => {
    const { dir, base } = based({ "vitest.config.ts": "export default {};\n", ".github/workflows/ci.yml": "on: push\n", "pkg/x/.eslintrc.json": "{}\n" });
    write(dir, "vitest.config.ts", "export default { test: { exclude: ['**'] } };\n");
    write(dir, ".github/workflows/ci.yml", "on: workflow_dispatch\n");
    write(dir, "pkg/x/.eslintrc.json", '{"rules":{}}\n');
    write(dir, "jest.config.js", "module.exports = {};\n");
    const now = (p: string): string => sh(dir, "hash-object", "--", p).slice(0, 7);
    const first = testChanges(dir, base, GLOBS);
    expect(first).toEqual([
      `changed check config .github/workflows/ci.yml (now ${now(".github/workflows/ci.yml")})`,
      `changed check config pkg/x/.eslintrc.json (now ${now("pkg/x/.eslintrc.json")})`,
      `changed check config vitest.config.ts (now ${now("vitest.config.ts")})`,
    ]);
    // A later edit of the same config is a new change, so an allowed one cannot be rewritten for free.
    write(dir, "vitest.config.ts", "export default { test: { exclude: ['src/**'] } };\n");
    expect(testChanges(dir, base, GLOBS)[2]).not.toBe(first[2]);
  });

  it("v04 AC-66: with testGlobs empty only the check configs are compared; a deleted config says so", () => {
    const { dir, base } = based({ "src/a.test.ts": JS, "vitest.config.ts": "export default {};\n" });
    rmSync(join(dir, "src/a.test.ts"));
    rmSync(join(dir, "vitest.config.ts"));
    expect(testChanges(dir, base, [])).toEqual(["deleted check config vitest.config.ts"]);
  });

  it("v04 AC-66: .skip in code that is not a test call is no skip mark; describe.skipIf, this.skip and @unittest.skip are", () => {
    const { dir, base } = based({ "src/a.test.ts": JS, "tests/lib.rs": "fn f() { v.iter().skip(1); }\n", "tests/test_b.py": "def test_b():\n    assert 1\n" });
    write(dir, "src/a.test.ts", `${JS.replace('it("a"', 'it.skipIf(ci)("a"')}// cursor.skip(1); state.todo\n`);
    write(dir, "tests/lib.rs", "fn f() { v.iter().skip(1).skip(2); }\n");
    write(dir, "tests/test_b.py", "@unittest.skip\ndef test_b():\n    assert 1\n");
    expect(testChanges(dir, base, GLOBS)).toEqual(["src/a.test.ts: skip marks 0 → 1", "tests/test_b.py: skip marks 0 → 1"]);
  });

  it("v04 AC-66: Rust assert!, debug_assert! and unittest assertEqual are assertions", () => {
    const rs = "#[test]\nfn a() {\n    assert!(x);\n    debug_assert!(y);\n    assert_eq!(1, 1);\n}\n";
    const py = "def test_a(self):\n    self.assertEqual(1, 1)\n    self.assertTrue(x)\n";
    const { dir, base } = based({ "tests/a.rs": rs, "tests/test_a.py": py });
    write(dir, "tests/a.rs", "#[test]\nfn a() {\n    assert_eq!(1, 1);\n}\n");
    write(dir, "tests/test_a.py", "def test_a(self):\n    pass\n");
    expect(testChanges(dir, base, GLOBS)).toEqual(["tests/a.rs: assertions 3 → 1", "tests/test_a.py: assertions 2 → 0"]);
  });

  it("v04 AC-66: a weakened or removed script in package.json is a change; a new script is not", () => {
    const pkg = (scripts: Record<string, string>): string => `${JSON.stringify({ name: "x", scripts }, null, 2)}\n`;
    const { dir, base } = based({ "package.json": pkg({ test: "node --test", lint: "eslint ." }) });
    write(dir, "package.json", pkg({ test: "node --test || true", count: "node scripts/count.js" }));
    expect(testChanges(dir, base, GLOBS)).toEqual([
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
    expect(testChanges(dir, base, GLOBS)).toEqual([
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
    expect(testChanges(dir, base, GLOBS)).toEqual([`package.json is not valid JSON (now ${now})`]);
    const long = `vitest run ${"--reporter=dot ".repeat(10)}|| true`;
    write(dir, "package.json", `${JSON.stringify({ scripts: { test: long } })}\n`);
    const [line] = testChanges(dir, base, GLOBS);
    expect(line).toMatch(/^changed script test in package\.json \(now: vitest run --reporter=dot .{50,}… [0-9a-f]{7}\)$/);
    expect(line?.length).toBeLessThan(150);
    write(dir, "package.json", `${JSON.stringify({ scripts: { test: `${long} ` } })}\n`);
    expect(testChanges(dir, base, GLOBS)).not.toEqual([line]);
    // A newline would break the gate list: it is replaced, and the hash keeps the line keyed by content.
    write(dir, "package.json", `${JSON.stringify({ scripts: { test: "vitest\nrun" } })}\n`);
    expect(testChanges(dir, base, GLOBS)).toEqual([expect.stringMatching(/^changed script test in package\.json \(now: vitest run… [0-9a-f]{7}\)$/)]);
  });

  it("v04 AC-66: check settings inside package.json and pnpm-workspace.yaml are compared", () => {
    const { dir, base } = based({
      "package.json": `${JSON.stringify({ jest: { testMatch: ["**/*.test.js"] }, eslintConfig: { rules: {} } })}\n`,
      "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    });
    write(dir, "package.json", `${JSON.stringify({ jest: { testPathIgnorePatterns: ["/"] }, mocha: { spec: "none" } })}\n`);
    write(dir, "pnpm-workspace.yaml", "packages:\n  - apps/*\ncatalog:\n  react: 19.0.0\n");
    const changes = testChanges(dir, base, GLOBS);
    expect(changes).toContain(`changed check config pnpm-workspace.yaml (now ${sh(dir, "hash-object", "--", "pnpm-workspace.yaml").slice(0, 7)})`);
    expect(changes).toContainEqual(expect.stringMatching(/^changed setting jest in package\.json \(now [0-9a-f]{7}\)$/));
    expect(changes).toContain("deleted setting eslintConfig in package.json");
    expect(changes).toContainEqual(expect.stringMatching(/^changed setting mocha in package\.json \(now [0-9a-f]{7}\)$/));
  });

  it("v04 AC-66: a control character in a dependency name cannot hide a line; a deleted package.json lists its scripts", () => {
    const { dir, base } = based({ "package.json": `${JSON.stringify({ scripts: { test: "vitest run" } })}\n`, "web/package.json": "{}\n" });
    write(dir, "web/package.json", `${JSON.stringify({ dependencies: { "a\u001b[1A\u001b[2Kb": "1.0.0" } })}\n`);
    rmSync(join(dir, "package.json"));
    const changes = testChanges(dir, base, GLOBS);
    expect(changes).toContain("deleted script test in package.json");
    expect(changes).toContainEqual(expect.stringMatching(/^new dependency a \[1A \[2Kb… [0-9a-f]{7} in web\/package\.json \(dependencies: 1\.0\.0\)$/));
    expect(changes.join("\n")).not.toContain("\u001b");
  });

  it("v04 AC-66: package.json with only a version bump or a new field is no change", () => {
    const { dir, base } = based({ "package.json": `${JSON.stringify({ version: "1.0.0", scripts: { test: "x" }, dependencies: { a: "1" } })}\n` });
    write(dir, "package.json", `${JSON.stringify({ version: "1.1.0", description: "d", scripts: { test: "x" }, dependencies: { a: "1" } }, null, 2)}\n`);
    expect(testChanges(dir, base, GLOBS)).toEqual([]);
  });

  it("v04 AC-66: a test file that became a folder is replaced, not a crash; a file with a NUL byte is not counted", () => {
    const { dir, base } = based({ "tests/a.test.ts": JS, "tests/blob.bin": "a\0expect(1)\n" });
    rmSync(join(dir, "tests/a.test.ts"));
    mkdirSync(join(dir, "tests/a.test.ts"));
    write(dir, "tests/a.test.ts/x.txt", "x\n");
    write(dir, "tests/blob.bin", "b\0\n");
    expect(testChanges(dir, base, GLOBS)).toEqual(["replaced test file tests/a.test.ts"]);
  });
});

describe("a test runner config that lists new test files only (Q1, defect 58)", () => {
  const CONFIG = 'export default {\n  test: {\n    include: [\n      "tests/a.test.ts",\n    ],\n  },\n};\n';
  /** CONFIG with `lines` added after the listed test file. */
  const withLines = (...lines: string[]): string => CONFIG.replace('"tests/a.test.ts",\n', `"tests/a.test.ts",\n${lines.map((l) => `${l}\n`).join("")}`);
  const start = (): { dir: string; base: string } => based({ "vitest.config.ts": CONFIG, "tests/a.test.ts": JS });
  const stopped = (dir: string, base: string): void => {
    const now = sh(dir, "hash-object", "--", "vitest.config.ts").slice(0, 7);
    expect(testChanges(dir, base, GLOBS)).toEqual([`changed check config vitest.config.ts (now ${now})`]);
    expect(passedConfigChanges(dir, base, GLOBS)).toEqual([]);
  };

  it("Q1: a new test file path added to a list passes without a change and is reported as passed", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "tests/b.test.ts",', "      'tests/c.test.ts'"));
    write(dir, "tests/b.test.ts", JS);
    write(dir, "tests/c.test.ts", JS);
    expect(testChanges(dir, base, GLOBS)).toEqual([]);
    expect(passedConfigChanges(dir, base, GLOBS)).toEqual(["test config change passed: vitest.config.ts lists new test file(s) tests/b.test.ts, tests/c.test.ts"]);
  });

  it("Q1: a nested config lists paths relative to its folder", () => {
    const { dir, base } = based({ "pkg/web/vitest.config.ts": CONFIG, "pkg/web/tests/a.test.ts": JS });
    write(dir, "pkg/web/vitest.config.ts", withLines('      "tests/b.test.ts",'));
    write(dir, "pkg/web/tests/b.test.ts", JS);
    expect(testChanges(dir, base, GLOBS)).toEqual([]);
    expect(passedConfigChanges(dir, base, GLOBS)).toEqual(["test config change passed: pkg/web/vitest.config.ts lists new test file(s) pkg/web/tests/b.test.ts"]);
  });

  it("Q1: a removed line stops", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "tests/b.test.ts",').replace('      "tests/a.test.ts",\n', ""));
    write(dir, "tests/b.test.ts", JS);
    stopped(dir, base);
  });

  it("Q1: a changed line stops", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "tests/b.test.ts",').replace("include", "exclude"));
    write(dir, "tests/b.test.ts", JS);
    stopped(dir, base);
  });

  it("Q1: a glob stops", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "tests/*.test.ts",'));
    write(dir, "tests/b.test.ts", JS);
    stopped(dir, base);
  });

  it("Q1: a path that existed at the base stops", () => {
    const { dir, base } = based({ "vitest.config.ts": CONFIG, "tests/a.test.ts": JS, "tests/old.test.ts": JS });
    write(dir, "vitest.config.ts", withLines('      "tests/old.test.ts",'));
    stopped(dir, base);
  });

  it("Q1: a path that does not exist stops", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "tests/b.test.ts",'));
    stopped(dir, base);
  });

  it("Q1: a path that is not a test file stops", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "src/b.ts",'));
    write(dir, "src/b.ts", "export const b = 1;\n");
    stopped(dir, base);
  });

  it("Q1: a line with two quoted strings stops", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "tests/b.test.ts", "tests/c.test.ts",'));
    write(dir, "tests/b.test.ts", JS);
    write(dir, "tests/c.test.ts", JS);
    stopped(dir, base);
  });

  it("Q1: a line that is not a string stops", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines("      bail: 1,"));
    stopped(dir, base);
  });

  /** A config whose list under `key` holds tests/a.test.ts, and the same config with tests/b.test.ts added to it. */
  const keyed = (key: string): [string, string] => {
    const config = (extra: string): string =>
      `export default {\n  test: {\n    include: [\n      "tests/x.test.ts",\n    ],\n    ${key}: [\n      "tests/a.test.ts",\n${extra}    ],\n  },\n};\n`;
    return [config(""), config('      "tests/b.test.ts",\n')];
  };
  /** Base `before`, now `after` with tests/b.test.ts new: testChanges stops or passes. */
  const listed = (before: string, after: string): { dir: string; base: string } => {
    const { dir, base } = based({ "vitest.config.ts": before, "tests/a.test.ts": JS });
    write(dir, "vitest.config.ts", after);
    write(dir, "tests/b.test.ts", JS);
    return { dir, base };
  };
  const passed = ["test config change passed: vitest.config.ts lists new test file(s) tests/b.test.ts"];

  it("Q1: a line added under setupFiles stops", () => {
    const { dir, base } = listed(...keyed("setupFiles"));
    stopped(dir, base);
  });

  it("Q1: a line added under globalSetup stops", () => {
    const { dir, base } = listed(...keyed("globalSetup"));
    stopped(dir, base);
  });

  it("Q1: a line added under include passes, also below a closed list of another key", () => {
    const [before, after] = keyed("include");
    const { dir, base } = listed(before.replace("include: [\n      \"tests/x", "setupFiles: [\n      \"tests/x"), after.replace("include: [\n      \"tests/x", "setupFiles: [\n      \"tests/x"));
    expect(testChanges(dir, base, GLOBS)).toEqual([]);
    expect(passedConfigChanges(dir, base, GLOBS)).toEqual(passed);
  });

  it("Q1: a line added in an object closed inside setupFiles stops", () => {
    const config = (extra: string): string =>
      `export default {\n  test: {\n    setupFiles: [\n      {\n        include: [\n          "tests/x.test.ts",\n        ],\n      },\n${extra}    ],\n  },\n};\n`;
    const { dir, base } = listed(config(""), config('      "tests/b.test.ts",\n'));
    stopped(dir, base);
  });

  it('Q1: a base line "], setupFiles: [" above the added line stops', () => {
    const config = (extra: string): string =>
      `export default {\n  test: {\n    include: [\n      "tests/x.test.ts",\n    ], setupFiles: [\n      "tests/a.test.ts",\n${extra}    ],\n  },\n};\n`;
    const { dir, base } = listed(config(""), config('      "tests/b.test.ts",\n'));
    stopped(dir, base);
  });

  it("Q1: a comment line between the opening line and the added line stops", () => {
    const config = (extra: string): string =>
      `export default {\n  test: {\n    include: [\n      // the slow ones\n      "tests/a.test.ts",\n${extra}    ],\n  },\n};\n`;
    const { dir, base } = listed(config(""), config('      "tests/b.test.ts",\n'));
    stopped(dir, base);
  });

  it('Q1: an opening line "test: { include: [" stops (text before the key)', () => {
    const config = (extra: string): string =>
      `export default {\n  test: { include: [\n      "tests/a.test.ts",\n${extra}    ],\n  },\n};\n`;
    const { dir, base } = listed(config(""), config('      "tests/b.test.ts",\n'));
    stopped(dir, base);
  });

  it("Q1: a blank line between the opening line and the added line stops", () => {
    const config = (extra: string): string =>
      `export default {\n  test: {\n    include: [\n\n      "tests/a.test.ts",\n${extra}    ],\n  },\n};\n`;
    const { dir, base } = listed(config(""), config('      "tests/b.test.ts",\n'));
    stopped(dir, base);
  });

  it("Q1: a plain include list passes", () => {
    const config = (extra: string): string => `export default {\n  test: {\n    include: [\n      "tests/a.test.ts",\n${extra}    ],\n  },\n};\n`;
    const { dir, base } = listed(config(""), config('      "tests/b.test.ts",\n'));
    expect(testChanges(dir, base, GLOBS)).toEqual([]);
    expect(passedConfigChanges(dir, base, GLOBS)).toEqual(passed);
  });

  /** This repo's vitest.config.ts shape: a top-level const list, used as `uses`. */
  const constList = (uses: string, extra: string): string =>
    `const SLOW = [\n  "tests/a.test.ts",\n${extra}];\n\nexport default {\n  test: {\n${uses}  },\n};\n`;
  const B = '  "tests/b.test.ts",\n';

  it("Q1: a line added in a const list used only as include and exclude passes", () => {
    const uses = '    workspace: [\n      { test: { name: "fast", include: ["tests/**/*.test.ts"], exclude: SLOW } },\n      { test: { name: "slow", include: SLOW, pool: "forks" } },\n    ],\n';
    const { dir, base } = listed(constList(uses, ""), constList(uses, B));
    expect(testChanges(dir, base, GLOBS)).toEqual([]);
    expect(passedConfigChanges(dir, base, GLOBS)).toEqual(passed);
  });

  it("Q1: a line added in a const list that is also spread into setupFiles stops", () => {
    const uses = "    include: SLOW,\n    setupFiles: [...SLOW],\n";
    const { dir, base } = listed(constList(uses, ""), constList(uses, B));
    stopped(dir, base);
  });

  it("Q1: a line added in a const list that is never used stops", () => {
    const uses = '    include: ["tests/**/*.test.ts"],\n';
    const { dir, base } = listed(constList(uses, ""), constList(uses, B));
    stopped(dir, base);
  });

  it("Q1: the same addition in .github/workflows stops", () => {
    const yml = "on: push\njobs:\n  t:\n    steps:\n      - run: pnpm test\n";
    const { dir, base } = based({ ".github/workflows/ci.yml": yml });
    write(dir, ".github/workflows/ci.yml", `${yml}      "tests/b.test.ts",\n`);
    write(dir, "tests/b.test.ts", JS);
    const now = sh(dir, "hash-object", "--", ".github/workflows/ci.yml").slice(0, 7);
    expect(testChanges(dir, base, GLOBS)).toEqual([`changed check config .github/workflows/ci.yml (now ${now})`]);
    expect(passedConfigChanges(dir, base, GLOBS)).toEqual([]);
  });
});
