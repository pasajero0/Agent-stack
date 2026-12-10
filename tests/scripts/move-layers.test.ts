import { spawnSync } from "../child-env.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const SCRIPT = join(__dirname, "..", "..", "scripts", "move-layers.mjs");
const MAP = "scripts/move.map.json";
const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

/** The small repo every test starts from: sources, tests, scripts and a json file. */
const FILES: Record<string, string> = {
  "src/a.ts": "export const a = 1;\n",
  "src/b.ts": [
    "// see src/a.ts",
    'import { a } from "./a.js";',
    'export { a } from "./a.js";',
    'export const b = () => import("./a.js");',
    "",
  ].join("\n"),
  "src/old/c.ts": ['import { b } from "../b.js";', 'import { a } from "../a.js";', "export const c = [a, b];", ""].join("\n"),
  "src/gone.ts": "export {};\n",
  "tests/b.test.ts": [
    'import { b } from "../src/b.js";',
    'vi.mock("../src/a.js", () => ({}));',
    'const p = "src/a.ts";',
    'const q = "xsrc/a.ts";',
    "",
  ].join("\n"),
  "tests/data.json": '{ "file": "src/a.ts", "other": "src/a.tsx", "deep": "lib/src/a.ts" }\n',
  "scripts/tool.mjs": 'import { x } from "./lib.mjs";\nconsole.log(x);\n',
  "scripts/lib.mjs": "export const x = 1;\n",
};

const MOVES = {
  "src/a.ts": "src/core/a.ts",
  "src/old/c.ts": "src/flows/deep/c.ts",
  "src/gone.ts": null,
  "scripts/lib.mjs": "scripts/lib/lib.mjs",
};

function git(dir: string, args: string[]): string {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

/** A committed temp git repo with FILES and the map. */
function repo(map: Record<string, string | null> = MOVES): string {
  const dir = mkdtempSync(join(tmpdir(), "move-layers-"));
  made.push(dir);
  for (const [file, text] of Object.entries({ ...FILES, [MAP]: JSON.stringify(map, null, 2) + "\n" })) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["add", "-A"]);
  git(dir, ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", "init"]);
  return dir;
}

function run(dir: string, ...args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: "utf8", timeout: 15_000 });
}

const read = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");

/** Every file of FILES still has its text, and git sees no change. */
function untouched(dir: string): void {
  for (const [file, text] of Object.entries(FILES)) expect(read(dir, file)).toBe(text);
  expect(git(dir, ["status", "--porcelain"])).toBe("");
}

describe("move-layers dry run", () => {
  it("move-layers: without --write prints the four counts and changes nothing", () => {
    const dir = repo();
    const r = run(dir, MAP);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("files to move: 3\n");
    expect(r.stdout).toContain("files to delete: 1\n");
    expect(r.stdout).toContain("import lines to rewrite: 7\n");
    expect(r.stdout).toContain("path strings to rewrite: 2\n");
    untouched(dir);
    expect(existsSync(join(dir, "src/core"))).toBe(false);
  });
});

describe("move-layers --write", () => {
  const dir = repo();
  const r = run(dir, MAP, "--write");

  it("move-layers: exits 0 and prints the same counts", () => {
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("import lines to rewrite: 7\n");
  });

  it("move-layers: moves each file with git mv and deletes with git rm", () => {
    const status = git(dir, ["status", "--porcelain"]).split(/\r?\n/);
    expect(status.some((l) => l.startsWith("R") && l.endsWith("src/a.ts -> src/core/a.ts"))).toBe(true);
    expect(status.some((l) => l.startsWith("R") && l.endsWith("src/old/c.ts -> src/flows/deep/c.ts"))).toBe(true);
    expect(status).toContain("D  src/gone.ts");
    expect(existsSync(join(dir, "src/a.ts"))).toBe(false);
    expect(existsSync(join(dir, "src/gone.ts"))).toBe(false);
    expect(read(dir, "src/core/a.ts")).toBe(FILES["src/a.ts"]);
  });

  it("move-layers: rewrites import, export from and dynamic import of a moved target, js ending kept", () => {
    expect(read(dir, "src/b.ts")).toBe(
      [
        "// see src/a.ts",
        'import { a } from "./core/a.js";',
        'export { a } from "./core/a.js";',
        'export const b = () => import("./core/a.js");',
        "",
      ].join("\n"),
    );
  });

  it("move-layers: rewrites the references of a moved file, to moved and unmoved targets", () => {
    expect(read(dir, "src/flows/deep/c.ts")).toBe(
      ['import { b } from "../../b.js";', 'import { a } from "../../core/a.js";', "export const c = [a, b];", ""].join("\n"),
    );
  });

  it("move-layers: rewrites vi.mock and mjs imports; plain old paths in tests at a path start only", () => {
    expect(read(dir, "tests/b.test.ts")).toBe(
      [
        'import { b } from "../src/b.js";',
        'vi.mock("../src/core/a.js", () => ({}));',
        'const p = "src/core/a.ts";',
        'const q = "xsrc/a.ts";',
        "",
      ].join("\n"),
    );
    expect(read(dir, "scripts/tool.mjs")).toBe('import { x } from "./lib/lib.mjs";\nconsole.log(x);\n');
  });

  it("move-layers: rewrites plain old paths in json files, and leaves the map file as it is", () => {
    expect(read(dir, "tests/data.json")).toBe('{ "file": "src/core/a.ts", "other": "src/a.tsx", "deep": "lib/src/a.ts" }\n');
    expect(read(dir, MAP)).toBe(JSON.stringify(MOVES, null, 2) + "\n");
  });
});

describe("move-layers refuses to start", () => {
  it("move-layers: when the git tree is not clean", () => {
    const dir = repo();
    writeFileSync(join(dir, "stray.txt"), "x\n");
    const r = run(dir, MAP, "--write");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("not clean");
    for (const [file, text] of Object.entries(FILES)) expect(read(dir, file)).toBe(text);
  });

  it("move-layers: when a map key does not exist", () => {
    const dir = repo({ "src/nope.ts": "src/x.ts" });
    const r = run(dir, MAP, "--write");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("src/nope.ts does not exist");
    untouched(dir);
  });

  it("move-layers: when a target path already exists", () => {
    const dir = repo({ "src/a.ts": "src/b.ts" });
    const r = run(dir, MAP, "--write");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("src/b.ts already exists");
    untouched(dir);
  });

  it("move-layers: when a target path is named twice", () => {
    const dir = repo({ "src/a.ts": "src/x.ts", "src/b.ts": "src/x.ts" });
    const r = run(dir, MAP, "--write");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("src/x.ts is named twice");
    untouched(dir);
  });

  it("move-layers: without a map argument prints the usage", () => {
    const dir = repo();
    const r = run(dir);
    expect(r.status).toBe(2);
    expect(r.stdout).toContain("usage:");
    untouched(dir);
  });
});
