/**
 * Q1: commands.related. The related step runs it after the review when the key is set and the task changed source
 * files; the command's {files} is the test files that import a changed source file directly, shell-quoted.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadRunConfig } from "../../src/run/core/config/config.js";
import { cannotAnalyse, directImporters, relatedCommand, relatedSources } from "../../src/run/blocks/check/related-files.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);

const ROUTING: unknown = JSON.parse(readFileSync(new URL("../../templates/claude/_routing.json", import.meta.url), "utf8"));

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

describe("Q1: the config reads commands.related", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "q1-related-"));
    mkdirSync(join(dir, ".claude"), { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const gates = (commands: unknown) => writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ routing: ROUTING, commands }));

  it("Q1: related is read when set, and absent when missing or empty", () => {
    gates({ test: "t", lint: "", related: "pnpm vitest related --run {files}" });
    expect(loadRunConfig(dir).commands.related).toBe("pnpm vitest related --run {files}");
    gates({ test: "t", lint: "" });
    expect(loadRunConfig(dir).commands.related).toBeUndefined();
    gates({ test: "t", lint: "", related: " " });
    expect(loadRunConfig(dir).commands.related).toBeUndefined();
  });

  it("Q1: a related that is not a string refuses the run", () => {
    gates({ test: "t", lint: "", related: 5 });
    expect(() => loadRunConfig(dir)).toThrow(/commands\.related/);
  });
});

describe("Q1: the related check item", () => {
  afterEach(() => cleanupProjects());
  const LIST = ["true", "bash .git/test.sh", "bash .git/rel.sh", ".claude/bin/health", ".claude/bin/trace"];
  function stubbed(related: boolean): Repo {
    const r = repo({
      test: "bash .git/test.sh",
      run: { allowedCommands: LIST },
      extra: { testGlobs: ["tests/*.test.ts"], commands: { test: "bash .git/test.sh", lint: "" } },
    });
    write(r.dir, ".git/test.sh", "#!/usr/bin/env bash\nexit 0\n");
    write(r.dir, ".git/rel.sh", "#!/usr/bin/env bash\nexit 0\n");
    write(r.dir, "tests/a.test.ts", 'import "../src/a.js";\n');
    if (related) patchGates(r.dir, { commands: { test: "bash .git/test.sh", lint: "", related: "bash .git/rel.sh {files}" } });
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "--allow-empty", "-m", "chore: gates");
    return r;
  }
  const cmds = (r: Repo): string[] => r.run().tasks.find((t) => t.id === "task-1")?.checks.map((c) => c.cmd).filter((c) => !c.startsWith("(empty")) ?? [];
  const progress = (r: Repo): string => readFileSync(join(r.dir, ".claude", "tmp", "runs", r.run().id, "progress.log"), "utf8");

  it("Q1: with related set and an imported source file changed, the item runs the importing test after the test command", async () => {
    const r = stubbed(true);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh", "bash .git/rel.sh './tests/a.test.ts'"]);
  });

  it("Q1: when no test imports a changed file directly, the related check is skipped and the progress log says why", async () => {
    const r = stubbed(true);
    r.script([impl({ writes: { "src/lonely.ts": "export {};\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh"]);
    expect(progress(r)).toContain("\trelated:task-1\trelated check skipped: no test file imports a changed source file directly (src/lonely.ts)");
    expect(r.run().tasks[0]?.commit).not.toBeNull();
  });

  it("Q1 sh: a script no test names adds no test, and the progress log says why", async () => {
    const r = stubbed(true);
    r.script([impl({ writes: { "hooks/lonely.sh": "#!/bin/sh\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh"]);
    expect(progress(r)).toContain("\trelated:task-1\trelated check skipped: no test file imports or names a changed source file (hooks/lonely.sh)");
  });

  it("Q1: a changed file in another language sends every changed source file to the command, and the progress log says so", async () => {
    const r = stubbed(true);
    r.script([impl({ writes: { "src/a.ts": "export {};\n", "tool.py": "x = 1\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh", "bash .git/rel.sh './src/a.ts' './tool.py'"]);
    expect(progress(r)).toContain("\trelated:task-1\trelated check runs on the changed source files: tool.py is not JavaScript or TypeScript");
  });

  it("Q1: with path aliases the command gets the changed source files, also when no test imports them", async () => {
    const r = stubbed(true);
    write(r.dir, "tsconfig.json", '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }');
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: aliases");
    r.script([impl({ writes: { "src/lonely.ts": "export {};\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh", "bash .git/rel.sh './src/lonely.ts'"]);
    expect(progress(r)).toContain("\trelated:task-1\trelated check runs on the changed source files: tsconfig.json sets compilerOptions.paths");
  });

  it("Q1: with related set and only a doc changed, there is no item", async () => {
    const r = stubbed(true);
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh"]);
  });

  it("Q1: without related, a source change adds no item", async () => {
    const r = stubbed(false);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh"]);
  });
});
