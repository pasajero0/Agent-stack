/** K6: a child process of a test gets a clean environment, and no test file spawns without the helper. */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanEnv, execFileSync, spawn, spawnSync } from "./child-env.js";

const TESTS = dirname(fileURLToPath(import.meta.url));
const PRINT = "process.stdout.write(JSON.stringify([process.env.NODE_PATH, process.env.NODE_OPTIONS, process.env.npm_config_x, process.env.AGENT_STACK_K6, process.env.PATH !== undefined]))";

afterEach(() => vi.unstubAllEnvs());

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

  it("K6 AC-5: no test file imports spawnSync, execFileSync or spawn from node:child_process", () => {
    const bad: string[] = [];
    for (const f of files(TESTS)) {
      if (resolve(f) === resolve(TESTS, "child-env.ts") || resolve(f) === resolve(TESTS, "child-env.test.ts")) continue;
      const text = readFileSync(f, "utf8");
      // A file that mocks the module tests code that spawns; it starts no process itself.
      if (/vi\.mock\(\s*["']node:child_process["']/.test(text)) continue;
      for (const line of text.split(/\r?\n/)) {
        const m = /^import\s+(?!type\b)\{([^}]*)\}\s+from\s+["'](?:node:)?child_process["']/.exec(line);
        if (m && /\b(spawnSync|execFileSync|spawn|execFile|exec|execSync)\b(?!\s+as\s+type)/.test(m[1]!.replace(/\btype\s+\w+/g, ""))) {
          bad.push(relative(TESTS, f));
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
