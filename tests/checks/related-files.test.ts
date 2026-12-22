/** The cases of tests/run/q1-related.test.ts that pin src/checks/related-files.ts. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cannotAnalyse, directImporters, relatedCommand, relatedSources } from "../../src/checks/related-files.js";
import { git, write } from "../hooks/fixture.js";

describe("Q1: relatedSources and relatedCommand", () => {
  const globs = ["tests/*"];
  it("Q1: the source files are the changed code files; test files, documents and config files are left out", () => {
    expect(relatedSources(["src/a.ts", "tests/a.test.ts", "my file.ts", "README.md"], globs)).toEqual(["src/a.ts", "my file.ts"]);
    expect(relatedSources(["vitest.config.ts", "sub/tsup.config.mjs", "commitlint.config.js"], globs)).toEqual([]);
  });

  it("Q1: {files} becomes the quoted files", () => {
    expect(relatedCommand("pnpm vitest related --run {files}", ["tests/a.test.ts", "my file.test.ts"])).toBe(
      "pnpm vitest related --run './tests/a.test.ts' './my file.test.ts'"
    );
  });

  it("Q1: no command, or no file, gives an empty command", () => {
    expect(relatedCommand(undefined, ["tests/a.test.ts"])).toBe("");
    expect(relatedCommand("  ", ["tests/a.test.ts"])).toBe("");
    expect(relatedCommand("x {files}", [])).toBe("");
  });
});

describe("Q1: directImporters", () => {
  let dir: string;
  const globs = ["tests/*"];
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "q1-importers-"));
    git(dir, "init", "-q");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("Q1: finds the tests with a static import, re-export or require of the file's path", () => {
    write(dir, "tests/static.test.ts", 'import { a } from "../src/a.js";\n');
    write(dir, "tests/lines.test.ts", 'import {\n  a, // don\'t (reorder)\n} from "../src/a";\n');
    write(dir, "tests/bare.test.ts", "import '../src/a.ts';\n");
    write(dir, "tests/again.test.ts", 'export * from "../src/a.js";\n');
    write(dir, "tests/cjs.test.cjs", 'const a = require("../src/a");\n');
    write(dir, "tests/deep/index.test.ts", 'import { b } from "../../src/b";\n');
    expect(directImporters(dir, ["src/a.ts", "src/b/index.ts"], globs)).toEqual([
      "tests/again.test.ts",
      "tests/bare.test.ts",
      "tests/cjs.test.cjs",
      "tests/deep/index.test.ts",
      "tests/lines.test.ts",
      "tests/static.test.ts",
    ]);
  });

  it("Q1: a dynamic import, another file, a package name and an import through another module do not count", () => {
    write(dir, "src/mid.ts", 'import "./a.js";\n');
    write(dir, "tests/dynamic.test.ts", 'await import("../src/a.js");\n');
    write(dir, "tests/other.test.ts", 'import "../src/ab.js";\nimport "a";\n');
    write(dir, "tests/through.test.ts", 'import "../src/mid.js";\n');
    expect(directImporters(dir, ["src/a.ts"], globs)).toEqual([]);
  });

  it("Q1: a helper that other tests import is not passed on, it would pull in all of them", () => {
    write(dir, "tests/fixture.ts", 'import "../src/a.js";\n');
    write(dir, "tests/uses.test.ts", 'import "./fixture.js";\n');
    write(dir, "tests/direct.test.ts", 'import "../src/a.js";\nimport "./fixture.js";\n');
    expect(directImporters(dir, ["src/a.ts"], globs)).toEqual(["tests/direct.test.ts"]);
  });

  it("Q1: an ignored file and a deleted tracked test are left out", () => {
    write(dir, ".gitignore", "tests/ignored.test.ts\n");
    write(dir, "tests/ignored.test.ts", 'import "../src/a.js";\n');
    write(dir, "tests/gone.test.ts", 'import "../src/a.js";\n');
    git(dir, "add", "-A");
    rmSync(join(dir, "tests/gone.test.ts"));
    expect(directImporters(dir, ["src/a.ts"], globs)).toEqual([]);
  });
});

describe("driverout1: a list of files that git cannot give", () => {
  it("driverout1 AC-5: a failed git ls-files throws, it does not give an empty list", () => {
    const dir = mkdtempSync(join(tmpdir(), "q1-nogit-"));
    try {
      expect(() => directImporters(dir, ["src/a.ts"], ["tests/*"])).toThrow(/git ls-files failed/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Q1: a changed shell script", () => {
  let dir: string;
  const globs = ["tests/*"];
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "q1-shell-"));
    git(dir, "init", "-q");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("Q1 sh: a script named by one test gives only that test", () => {
    write(dir, "tests/guard.test.ts", 'run("guard-bash.sh");\n');
    write(dir, "tests/other.test.ts", 'run("other.sh");\n');
    expect(cannotAnalyse(dir, ["hooks/guard-bash.sh"])).toBeNull();
    expect(directImporters(dir, ["hooks/guard-bash.sh"], globs)).toEqual(["tests/guard.test.ts"]);
  });

  it("Q1 sh: a script named by no test gives no test", () => {
    write(dir, "tests/other.test.ts", 'run("other.sh");\n');
    expect(directImporters(dir, ["hooks/guard-bash.sh"], globs)).toEqual([]);
  });

  it("Q1 sh: a script and a TS file give both sets", () => {
    write(dir, "tests/guard.test.ts", 'run("guard-bash.sh");\n');
    write(dir, "tests/a.test.ts", 'import "../src/a.js";\n');
    expect(cannotAnalyse(dir, ["hooks/guard-bash.sh", "src/a.ts"])).toBeNull();
    expect(directImporters(dir, ["hooks/guard-bash.sh", "src/a.ts"], globs)).toEqual(["tests/a.test.ts", "tests/guard.test.ts"]);
  });

  it("Q1 sh: a helper or a non-test file that names the script is never passed on", () => {
    write(dir, "tests/guard.test.ts", 'import "./helper.js";\n');
    write(dir, "tests/helper.ts", 'export const s = "guard-bash.sh";\n');
    write(dir, "tests/notes.md", "guard-bash.sh\n");
    expect(directImporters(dir, ["hooks/guard-bash.sh"], globs)).toEqual([]);
  });

  it("Q1 sh: the script name matches only at a boundary", () => {
    write(dir, "tests/long.test.ts", 'run("guard-bash.sh");\n');
    expect(directImporters(dir, ["hooks/bash.sh"], globs)).toEqual([]);
    expect(directImporters(dir, ["hooks/guard-bash.sh"], globs)).toEqual(["tests/long.test.ts"]);
  });

  it("Q1 sh: a py file next to a script keeps the fallback", () => {
    expect(cannotAnalyse(dir, ["hooks/guard-bash.sh", "tool.py"])).toBe("tool.py is not JavaScript or TypeScript");
  });
});

describe("Q1: cannotAnalyse", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "q1-analyse-"));
    git(dir, "init", "-q");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const ALIASES = '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }';

  it("Q1: JS and TS files without path aliases can be analysed", () => {
    write(dir, "tsconfig.json", '{ "compilerOptions": { "strict": true } }');
    expect(cannotAnalyse(dir, ["src/a.ts", "src/b.tsx", "c.mjs", "d.cjs", "e.jsx"])).toBeNull();
  });

  it("Q1: a changed file in another language cannot be analysed", () => {
    expect(cannotAnalyse(dir, ["src/a.ts", "tool.py"])).toBe("tool.py is not JavaScript or TypeScript");
  });

  it.each(["tsconfig.json", "jsconfig.json", "packages/web/tsconfig.json"])("Q1: compilerOptions.paths in %s cannot be analysed", (file) => {
    write(dir, file, ALIASES);
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBe(`${file} sets compilerOptions.paths`);
  });

  it("Q1: comments and trailing commas are read; the word paths in a comment or a string does not count", () => {
    write(dir, "tsconfig.json", '{\n  // "paths": {}\n  /* "paths" */\n  "include": ["src/**/*", "paths",],\n}\n');
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBeNull();
    write(dir, "tsconfig.json", '{\r\n  "include": ["src/**/*"], // all\r\n  "compilerOptions": { "paths": { "@/*": ["./src/*"], }, },\r\n}\r\n');
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBe("tsconfig.json sets compilerOptions.paths");
  });

  it("Q1: paths from a config that tsconfig.json extends count", () => {
    write(dir, "config/base.json", ALIASES);
    write(dir, "config/mid.json", '{ "extends": "./base" }');
    write(dir, "tsconfig.json", '{ "extends": ["@tsconfig/node20/tsconfig.json", "./config/mid.json"] }');
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBe("config/base.json sets compilerOptions.paths");
  });

  it("Q1: a config that cannot be parsed cannot be analysed", () => {
    write(dir, "tsconfig.json", "{ nope");
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBe("tsconfig.json cannot be read");
  });

  it("Q1: an extends entry that is not a string is skipped, the other entries are followed", () => {
    write(dir, "base.json", ALIASES);
    write(dir, "tsconfig.json", '{ "extends": [5, null, {}, ["./x"], "./base.json"] }');
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBe("base.json sets compilerOptions.paths");
    write(dir, "tsconfig.json", '{ "extends": [5, null] }');
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBeNull();
  });

  it.each(["null", "[]", "5", '"text"', '{ "compilerOptions": 5 }', '{ "compilerOptions": null }', '{ "compilerOptions": [] }', '{ "extends": 5 }', '{ "extends": {} }'])(
    "Q1: a config of an unexpected shape cannot be analysed: %s",
    (body) => {
      write(dir, "tsconfig.json", body);
      expect(cannotAnalyse(dir, ["src/a.ts"])).toBe("tsconfig.json has an unexpected shape");
    }
  );

  it("Q1: a relative extends without .json means <path>/tsconfig.json when <path>.json does not exist", () => {
    // Ignored, so the search does not find it by name: only extends leads to it.
    write(dir, ".gitignore", "shared/\n");
    write(dir, "shared/tsconfig.json", ALIASES);
    write(dir, "app/tsconfig.json", '{ "extends": "../shared" }');
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBe("shared/tsconfig.json sets compilerOptions.paths");
  });

  it("Q1: <path>.json is read before <path>/tsconfig.json", () => {
    write(dir, "base.json", ALIASES);
    write(dir, "base/tsconfig.json", "{}");
    write(dir, "tsconfig.json", '{ "extends": "./base" }');
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBe("base.json sets compilerOptions.paths");
  });

  it("Q1: configs that extend each other end", () => {
    write(dir, "tsconfig.json", '{ "extends": "./other.json" }');
    write(dir, "other.json", '{ "extends": "./tsconfig.json" }');
    expect(cannotAnalyse(dir, ["src/a.ts"])).toBeNull();
  });
});
