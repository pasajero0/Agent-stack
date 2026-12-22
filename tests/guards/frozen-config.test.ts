/** driverout1: the guards' copy of the check config rules; the cases of tests/run/frozen.test.ts that pin it. */
import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { write } from "../hooks/fixture.js";
import { configChanges } from "../../src/guards/configs.js";
import { isTestFile, kindOf } from "../../src/guards/frozen-config.js";
import { based, changedPaths, cleanRepos, sh } from "./git-fixtures.js";

afterEach(() => cleanRepos());

const GLOBS = ["*.test.*", "tests/*"];
const JS = 'it("a", () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\ntest("b", () => {\n  expect(3).toBe(3);\n});\n';
const judge = (dir: string, base: string): { stops: string[]; warnings: string[] } => configChanges(dir, base, GLOBS, changedPaths(dir, base));

describe("frozen tests and check configs (AC-66)", () => {
  it("v04 AC-66: a deleted test file is gone for kindOf, and testGlobs name it a test file", () => {
    const { dir } = based({ "src/a.test.ts": JS });
    rmSync(join(dir, "src/a.test.ts"));
    expect(kindOf(join(dir, "src/a.test.ts"))).toBe("gone");
    expect(isTestFile(GLOBS, "src/a.test.ts")).toBe(true);
    expect(isTestFile(GLOBS, "src/a.ts")).toBe(false);
    expect(isTestFile([], "src/a.test.ts")).toBe(false);
  });

  it("v04 AC-66: a test file that became a folder is not a file for kindOf, not a crash", () => {
    const { dir } = based({ "tests/a.test.ts": JS });
    expect(kindOf(join(dir, "tests/a.test.ts"))).toBe("file");
    rmSync(join(dir, "tests/a.test.ts"));
    mkdirSync(join(dir, "tests/a.test.ts"));
    expect(kindOf(join(dir, "tests/a.test.ts"))).toBe("other");
  });

  it("v04 AC-66: a check config that exists at the base and changed is a change, keyed by its content", () => {
    const { dir, base } = based({ "vitest.config.ts": "export default {};\n", ".github/workflows/ci.yml": "on: push\n", "pkg/x/.eslintrc.json": "{}\n" });
    write(dir, "vitest.config.ts", "export default { test: { exclude: ['**'] } };\n");
    write(dir, ".github/workflows/ci.yml", "on: workflow_dispatch\n");
    write(dir, "pkg/x/.eslintrc.json", '{"rules":{}}\n');
    const now = (p: string): string => sh(dir, "hash-object", "--", p).slice(0, 7);
    const first = judge(dir, base).stops;
    expect(first).toEqual([
      `changed check config .github/workflows/ci.yml (now ${now(".github/workflows/ci.yml")})`,
      `changed check config pkg/x/.eslintrc.json (now ${now("pkg/x/.eslintrc.json")})`,
      `changed check config vitest.config.ts (now ${now("vitest.config.ts")})`,
    ]);
    // A later edit of the same config is a new change, so an allowed one cannot be rewritten for free.
    write(dir, "vitest.config.ts", "export default { test: { exclude: ['src/**'] } };\n");
    expect(judge(dir, base).stops[2]).not.toBe(first[2]);
  });

  it("driverout1 AC-5: tox.ini is a check config", () => {
    const { dir, base } = based({ "tox.ini": "[tox]\n" });
    write(dir, "tox.ini", "[tox]\nskipsdist = true\n");
    expect(judge(dir, base).stops).toEqual([`changed check config tox.ini (now ${sh(dir, "hash-object", "--", "tox.ini").slice(0, 7)})`]);
  });

  it("v04 AC-66: with testGlobs empty only the check configs are compared; a deleted config says so", () => {
    const { dir, base } = based({ "src/a.test.ts": JS, "vitest.config.ts": "export default {};\n" });
    rmSync(join(dir, "src/a.test.ts"));
    rmSync(join(dir, "vitest.config.ts"));
    expect(configChanges(dir, base, [], changedPaths(dir, base)).stops).toEqual(["deleted check config vitest.config.ts"]);
  });
});

describe("a test runner config that lists new test files only (Q1, defect 58)", () => {
  const CONFIG = 'export default {\n  test: {\n    include: [\n      "tests/a.test.ts",\n    ],\n  },\n};\n';
  /** CONFIG with `lines` added after the listed test file. */
  const withLines = (...lines: string[]): string => CONFIG.replace('"tests/a.test.ts",\n', `"tests/a.test.ts",\n${lines.map((l) => `${l}\n`).join("")}`);
  const start = (): { dir: string; base: string } => based({ "vitest.config.ts": CONFIG, "tests/a.test.ts": JS });
  const stopped = (dir: string, base: string): void => {
    const now = sh(dir, "hash-object", "--", "vitest.config.ts").slice(0, 7);
    expect(judge(dir, base).stops).toEqual([`changed check config vitest.config.ts (now ${now})`]);
    expect(judge(dir, base).warnings).toEqual([]);
  };

  it("Q1: a new test file path added to a list passes without a change and is reported as passed", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "tests/b.test.ts",', "      'tests/c.test.ts'"));
    write(dir, "tests/b.test.ts", JS);
    write(dir, "tests/c.test.ts", JS);
    expect(judge(dir, base).stops).toEqual([]);
    expect(judge(dir, base).warnings).toEqual(["test config change passed: vitest.config.ts lists new test file(s) tests/b.test.ts, tests/c.test.ts"]);
  });

  it("Q1: a nested config lists paths relative to its folder", () => {
    const { dir, base } = based({ "pkg/web/vitest.config.ts": CONFIG, "pkg/web/tests/a.test.ts": JS });
    write(dir, "pkg/web/vitest.config.ts", withLines('      "tests/b.test.ts",'));
    write(dir, "pkg/web/tests/b.test.ts", JS);
    expect(judge(dir, base).stops).toEqual([]);
    expect(judge(dir, base).warnings).toEqual(["test config change passed: pkg/web/vitest.config.ts lists new test file(s) pkg/web/tests/b.test.ts"]);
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

  it("driverout1 AC-5: an entry with a glob character stops, also when a file with that name exists", () => {
    const { dir, base } = start();
    write(dir, "vitest.config.ts", withLines('      "tests/[id].test.ts",'));
    write(dir, "tests/[id].test.ts", JS);
    stopped(dir, base);
  });

  it("driverout1 AC-5: an entry that leaves the repository with ../ stops, also when the file exists", () => {
    const { dir, base } = start();
    const outside = `${basename(dir)}.test.ts`;
    try {
      write(dir, `../${outside}`, JS);
      write(dir, "vitest.config.ts", withLines(`      "../${outside}",`));
      stopped(dir, base);
    } finally {
      rmSync(join(dir, "..", outside), { force: true });
    }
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
  /** Base `before`, now `after` with tests/b.test.ts new: configChanges stops or passes. */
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
    expect(judge(dir, base).stops).toEqual([]);
    expect(judge(dir, base).warnings).toEqual(passed);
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
    expect(judge(dir, base).stops).toEqual([]);
    expect(judge(dir, base).warnings).toEqual(passed);
  });

  /** This repo's vitest.config.ts shape: a top-level const list, used as `uses`. */
  const constList = (uses: string, extra: string): string =>
    `const SLOW = [\n  "tests/a.test.ts",\n${extra}];\n\nexport default {\n  test: {\n${uses}  },\n};\n`;
  const B = '  "tests/b.test.ts",\n';

  it("Q1: a line added in a const list used only as include and exclude passes", () => {
    const uses = '    workspace: [\n      { test: { name: "fast", include: ["tests/**/*.test.ts"], exclude: SLOW } },\n      { test: { name: "slow", include: SLOW, pool: "forks" } },\n    ],\n';
    const { dir, base } = listed(constList(uses, ""), constList(uses, B));
    expect(judge(dir, base).stops).toEqual([]);
    expect(judge(dir, base).warnings).toEqual(passed);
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
    expect(judge(dir, base).stops).toEqual([`changed check config .github/workflows/ci.yml (now ${now})`]);
    expect(judge(dir, base).warnings).toEqual([]);
  });
});
