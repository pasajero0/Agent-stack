import { execFileSync } from "../child-env.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { changedTestFileTargets, testFileCommands } from "../../src/run/blocks/check/test-files.js";

const GLOBS = ["*.test.*", "*.spec.*", "tests/*"];
const CMD = "pnpm vitest run";

let dir: string;
let base: string;

function sh(...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
}

function put(path: string, content = "x\n"): void {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "test-file-helpers-"));
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@example.com");
  sh("config", "user.name", "T");
  put("a.txt");
  sh("add", "-A");
  sh("commit", "-q", "-m", "chore: init");
  base = sh("rev-parse", "HEAD");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("defect 156: a test helper is not a test file command target", () => {
  it("156 a helper alone gives no test file command", () => {
    put("tests/arch/card-tree.ts");
    const targets = changedTestFileTargets(dir, base, GLOBS);
    expect(targets).toEqual([]);
    expect(testFileCommands(CMD, targets)).toEqual([]);
  });

  it("156 a helper with a real test file gives a command with the test file only", () => {
    put("tests/arch/card-tree.ts");
    put("tests/arch/card.test.ts");
    const targets = changedTestFileTargets(dir, base, GLOBS);
    expect(targets).toEqual(["tests/arch/card.test.ts"]);
    const cmds = testFileCommands(CMD, targets);
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toContain("card.test.ts");
    expect(cmds[0]).not.toContain("card-tree");
  });

  it("156 a glob with a folder part and a name part is a name glob", () => {
    put("tests/arch/card-tree.ts");
    put("tests/arch/card.test.ts");
    expect(changedTestFileTargets(dir, base, ["**/*.test.ts", "tests/*"])).toEqual(["tests/arch/card.test.ts"]);
  });

  it("156 a project with only folder globs keeps every file", () => {
    put("tests/arch/card-tree.ts");
    put("tests/a.test.ts");
    expect(changedTestFileTargets(dir, base, ["tests/*"])).toEqual(["tests/a.test.ts", "tests/arch/card-tree.ts"]);
  });
});
