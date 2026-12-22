/** K6: a child process of a test gets a clean environment, and no test file spawns without the helper. */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanEnv, execFileSync, spawn, spawnSync } from "./child-env.js";

const TESTS = dirname(fileURLToPath(import.meta.url));
const PRINT = "process.stdout.write(JSON.stringify([process.env.NODE_PATH, process.env.NODE_OPTIONS, process.env.npm_config_x, process.env.AGENT_STACK_K6, process.env.PATH !== undefined]))";

afterEach(() => vi.unstubAllEnvs());

/** Test files that may import node:child_process directly: path under tests/ → why. */
const EXEMPT: Record<string, string> = {
  "adapters/leftovers-read.test.ts": "mocks node:child_process with vi.fn and feeds fake `ps` output; it starts no process",
  "run/cycle-review-rule.test.ts": "wraps spawnSync in vi.fn to count the driver's calls; the process still comes from the code under test",
  "run/engine-run-ends.test.ts": "real processes: it signals and inspects real children",
};

const CP = String.raw`["'](?:node:)?child_process["']`;
// import/export ... from "child_process", also over several lines; `import type` is skipped.
const FROM = new RegExp(String.raw`^[ \t]*(?:import|export)\s+(?!type\b)([^;"']*?)\s+from\s+${CP}`, "gm");
const SIDE_EFFECT = new RegExp(String.raw`^[ \t]*import\s+${CP}`, "m");
const REQUIRE = new RegExp(String.raw`\brequire\s*\(\s*${CP}`);
const DYNAMIC = new RegExp(String.raw`(?<!typeof\s)\bimport\s*\(\s*${CP}`);

/** True if the source gets a value (not only types) from node:child_process, by any import form. */
function reachesChildProcess(text: string): boolean {
  for (const m of text.matchAll(FROM)) {
    const clause = m[1]!.trim();
    if (!clause.startsWith("{") || clause.includes("}") && clause.indexOf("}") !== clause.length - 1) return true;
    const specs = clause.slice(1, -1).split(",").map((s) => s.trim()).filter((s) => s !== "");
    if (specs.some((s) => !/^type\s/.test(s))) return true;
  }
  return SIDE_EFFECT.test(text) || REQUIRE.test(text) || DYNAMIC.test(text);
}

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "fixtures") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (/\.(ts|mts)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("K6 child environment", () => {
  it("K6 AC-1: the child does not see NODE_PATH, NODE_OPTIONS or npm_config_*, but keeps PATH and AGENT_STACK_*", () => {
    vi.stubEnv("NODE_PATH", "/bogus/node_path");
    vi.stubEnv("NODE_OPTIONS", "--no-warnings");
    vi.stubEnv("npm_config_x", "1");
    vi.stubEnv("AGENT_STACK_K6", "on");
    const r = spawnSync(process.execPath, ["-e", PRINT], { encoding: "utf8" });
    expect(JSON.parse(r.stdout)).toEqual([null, null, null, "on", true]);
  });

  it("K6 AC-2: an env a test builds is kept, minus the banned variables", () => {
    const r = spawnSync(process.execPath, ["-e", PRINT], {
      encoding: "utf8",
      env: { ...process.env, NODE_PATH: "/bogus", AGENT_STACK_K6: "mine" },
    });
    expect(JSON.parse(r.stdout)).toEqual([null, null, null, "mine", true]);
  });

  it("K6 AC-3: execFileSync and spawn use the clean env too", async () => {
    vi.stubEnv("NODE_PATH", "/bogus/node_path");
    const out = execFileSync(process.execPath, ["-e", PRINT], { encoding: "utf8" });
    expect(JSON.parse(out)[0]).toBeNull();
    const child = spawn(process.execPath, ["-e", PRINT], { stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    child.stdout?.on("data", (d: Buffer) => (text += String(d)));
    await new Promise<void>((done) => child.on("close", () => done()));
    expect(JSON.parse(text)[0]).toBeNull();
  });

  it("K6 AC-4: cleanEnv drops GIT_*, and adds the extra variables", () => {
    vi.stubEnv("GIT_DIR", "/x");
    const env = cleanEnv({ FOO: "1" });
    expect(env["GIT_DIR"]).toBeUndefined();
    expect(env["FOO"]).toBe("1");
    expect(env["PATH"]).toBe(process.env["PATH"]);
  });

  it("K6 AC-5: no test file reaches node:child_process, except the files in the list, each with a reason", () => {
    const bad: string[] = [];
    for (const f of files(TESTS)) {
      const rel = relative(TESTS, f).split(sep).join("/");
      if (rel === "child-env.ts" || rel === "child-env.test.ts" || rel in EXEMPT) continue;
      if (reachesChildProcess(readFileSync(f, "utf8"))) bad.push(rel);
    }
    expect(bad).toEqual([]);
  });

  it("K6 AC-6: every file in the exemption list exists, reaches child_process and has a reason", () => {
    for (const [rel, reason] of Object.entries(EXEMPT)) {
      expect(reason.length, rel).toBeGreaterThan(10);
      expect(reachesChildProcess(readFileSync(join(TESTS, rel), "utf8")), rel).toBe(true);
    }
  });

  describe("K6 AC-7: the guard catches every way to reach child_process", () => {
    const reach: Array<[string, string]> = [
      ["single-line named import", 'import { spawnSync } from "node:child_process";'],
      ["named import without the node: prefix", "import { spawn } from 'child_process';"],
      ["multi-line named import", 'import {\n  execFileSync,\n  spawn,\n} from "node:child_process";'],
      ["named import with a type and a value", 'import { type ChildProcess, spawn } from "node:child_process";'],
      ["namespace import", 'import * as cp from "node:child_process";'],
      ["default import", 'import cp from "node:child_process";'],
      ["default and named import", 'import cp, { spawn } from "node:child_process";'],
      ["side-effect import", 'import "node:child_process";'],
      ["re-export", 'export { spawn } from "node:child_process";'],
      ["require", 'const { spawn } = require("node:child_process");'],
      ["dynamic import", 'const cp = await import("node:child_process");'],
    ];
    for (const [name, code] of reach) {
      it(`K6 AC-7: catches a ${name}`, () => expect(reachesChildProcess(code)).toBe(true));
    }

    const clean: Array<[string, string]> = [
      ["type-only import", 'import type { ChildProcess } from "node:child_process";'],
      ["inline type-only specifiers", 'import { type ChildProcess, type SpawnSyncOptions } from "node:child_process";'],
      ["the helper", 'import { spawnSync } from "../child-env.js";'],
      ["a type position", 'const r = await orig<typeof import("node:child_process")>();'],
      ["code inside a template string", 'const L = `import { spawn } from "node:child_process";`;'],
    ];
    for (const [name, code] of clean) {
      it(`K6 AC-7: allows a ${name}`, () => expect(reachesChildProcess(code)).toBe(false));
    }
  });
});
