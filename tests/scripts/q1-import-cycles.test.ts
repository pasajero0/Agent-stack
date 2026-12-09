import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "../child-env.js";

const REPO = resolve(__dirname, "../..");
const SCRIPT = join(REPO, "templates/claude/bin/import-cycles.mjs");
const dirs: string[] = [];
afterEach(() => vi.unstubAllEnvs());
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function project(files: Record<string, string>, withTs = true): string {
  const dir = mkdtempSync(join(tmpdir(), "q1-cycles-"));
  dirs.push(dir);
  writeFileSync(join(dir, "package.json"), "{}");
  if (withTs) symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
}

const run = (dir: string) => {
  const r = spawnSync(process.execPath, [SCRIPT, dir], { encoding: "utf8" });
  return { code: r.status, out: r.stdout.split(/\r?\n/).filter((l) => l !== "") };
};

describe("Q1 import cycles", () => {
  it("Q1 AC-1: a cycle with a runtime import is red, exit 1", () => {
    const dir = project({
      "src/a.ts": 'import { b } from "./b.js";\nexport const a = b;\n',
      "src/b.ts": 'import { a } from "./a.js";\nexport const b = () => a;\n',
    });
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toEqual(["red: src/a.ts src/b.ts"]);
  });

  it("Q1 AC-2: a cycle closed only by a type-only import is reported, not red", () => {
    const dir = project({
      "src/a.ts": 'import type { B } from "./b.js";\nexport interface A { b: B }\n',
      "src/b.ts": 'import { type A } from "./a.js";\nexport interface B { a: A }\nexport const x = 1;\n',
      "src/c.ts": 'import { x } from "./b.js";\nexport const c = x;\n',
    });
    const r = run(dir);
    expect(r.code).toBe(0);
    expect(r.out).toEqual(["type-only: src/a.ts src/b.ts"]);
  });

  it("Q1 AC-3: a tree of imports prints nothing, exit 0", () => {
    const dir = project({ "src/a.ts": 'import { b } from "./sub/index.js";\nexport const a = b;\n', "src/sub/index.ts": "export const b = 1;\n" });
    expect(run(dir)).toEqual({ code: 0, out: [] });
  });

  it("Q1 AC-4: without the typescript package the script cannot run, exit 3", () => {
    const dir = project({ "src/a.ts": "export const a = 1;\n" }, false);
    expect(run(dir).code).toBe(3);
  });

  it("K6 AC-6: a bogus NODE_PATH in the parent does not change the result", () => {
    vi.stubEnv("NODE_PATH", "/bogus/node_path");
    const dir = project({ "src/a.ts": 'import { b } from "./b.js";\nexport const a = b;\n', "src/b.ts": 'import { a } from "./a.js";\nexport const b = () => a;\n' });
    expect(run(dir)).toEqual({ code: 1, out: ["red: src/a.ts src/b.ts"] });
  });

  it("Q1 AC-5: this repository's src has no import cycle", () => {
    expect(run(REPO)).toEqual({ code: 0, out: [] });
  });
});
