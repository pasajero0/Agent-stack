// Dead-code gate by the standard tool (knip): a new unused export fails, a clean package passes.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const KNIP = path.join(ROOT, "node_modules", ".bin", "knip");

let dir = "";
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = "";
});

// A tiny package: index.ts is the entry, lib.ts is imported by it. Same kind of config as the repo's knip.json.
function check(libSource: string) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dead-tool-"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "tmp-pkg", version: "1.0.0", type: "module", main: "index.ts" }));
  fs.writeFileSync(path.join(dir, "knip.json"), JSON.stringify({ entry: ["index.ts"], project: ["*.ts"] }));
  fs.writeFileSync(path.join(dir, "index.ts"), 'import { used } from "./lib.js";\nconsole.log(used());\n');
  fs.writeFileSync(path.join(dir, "lib.ts"), libSource);
  return spawnSync(KNIP, ["--no-progress", "--reporter", "compact"], { cwd: dir, encoding: "utf8", timeout: 12_000 });
}

describe("dead-tool", () => {
  it("dead-tool: an unused export is reported and the exit code is not 0", () => {
    const r = check("export const used = () => 1;\nexport const unused = () => 2;\n");
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain("unused");
  });

  it("dead-tool: a package without an unused export exits 0", () => {
    const r = check("export const used = () => 1;\n");
    expect(r.status).toBe(0);
  });
});
