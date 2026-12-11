import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";
import { seedCardTree } from "./card-tree.js";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const script = join(repo, "scripts", "audit-release.mjs");
const mod = (await import(new URL("../../scripts/codemap.mjs", import.meta.url).href)) as {
  buildCodemap: (root?: string) => string;
};

let tmp = "";
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

/** A tiny repo: one headed source file, a baseline with every count at 0, a fresh CODEMAP.md. */
function makeRepo(baseline: Record<string, unknown>, source = "/** Adds. */\nexport const a = 1;\n"): string {
  const root = mkdtempSync(join(tmpdir(), "audit-"));
  seedCardTree(root);
  mkdirSync(join(root, "src", "utils"), { recursive: true });
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "tests"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ version: "9.9.9" }));
  writeFileSync(join(root, "src", "utils", "a.ts"), source);
  writeFileSync(
    join(root, "scripts", "arch-baseline.json"),
    JSON.stringify({ clones: 0, headerless: 0, dead: 1, deadEntries: [], entries: [], complexOver10: 0, ...baseline }),
  );
  writeFileSync(join(root, "CODEMAP.md"), mod.buildCodemap(root));
  return root;
}

const run = (root: string) => spawnSync(process.execPath, [script, root], { encoding: "utf8" });

describe("audit-release", () => {
  it("A1 AC-1: with all counts at baseline it writes docs/audit/<version>.md and exits 0", () => {
    tmp = makeRepo({});
    const r = run(tmp);
    expect(r.status, r.stderr).toBe(0);
    const report = readFileSync(join(tmp, "docs", "audit", "9.9.9.md"), "utf8");
    expect(report).toContain("layer violations");
    expect(report).toContain("complexity");
    expect(report).toContain("driverCheck");
    expect(report).toContain("CODEMAP.md: fresh");
  });

  it("A1 AC-2: a count above its baseline exits 1 and names it", () => {
    const heavy = `/** Heavy. */\nexport function f(x: number) {\n${"  if (x > 1) x++;\n".repeat(11)}  return x;\n}\n`;
    tmp = makeRepo({}, heavy);
    const r = run(tmp);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("functions over complexity 10 in src");
    expect(existsSync(join(tmp, "docs", "audit", "9.9.9.md"))).toBe(true);
  });

  it("A1 AC-3: a stale CODEMAP.md exits 1 and says so", () => {
    tmp = makeRepo({});
    writeFileSync(join(tmp, "CODEMAP.md"), "old\n");
    const r = run(tmp);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("CODEMAP.md is stale");
  });

  it("A1 AC-4: CODEMAP lists scripts/arch/*.mjs from the folder, and the real baseline holds complexOver10", () => {
    const text = mod.buildCodemap(repo);
    expect(text).toContain("`headers`");
    const base = JSON.parse(readFileSync(join(repo, "scripts", "arch-baseline.json"), "utf8")) as { complexOver10?: number };
    expect(typeof base.complexOver10).toBe("number");
  });

  it("A1 AC-5: pnpm script audit:release exists", () => {
    const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["audit:release"]).toBe("node scripts/audit-release.mjs");
  });

  it("A1 AC-6: this repo passes its own audit", async () => {
    const { audit } = (await import(new URL("../../scripts/audit-release.mjs", import.meta.url).href)) as {
      audit: (root: string) => { failed: boolean; report: string };
    };
    const result = audit(repo);
    expect(result.failed, result.report).toBe(false);
  });
});
