// Dead-code gate by the standard tool (knip): a new unused export fails, a clean package passes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";

const ROOT = path.resolve(__dirname, "../..");
const KNIP = path.join(ROOT, "node_modules", ".bin", "knip");

let dir = "";
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = "";
});

// A tiny package: index.ts is the entry, lib.ts is imported by it. Same kind of config as the repo's knip.json.
function check(libSource: string, suppressions?: object, ...flags: string[]) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dead-tool-"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "tmp-pkg", version: "1.0.0", type: "module", main: "index.ts" }));
  fs.writeFileSync(path.join(dir, "knip.json"), JSON.stringify({ entry: ["index.ts"], project: ["*.ts"] }));
  fs.writeFileSync(path.join(dir, "index.ts"), 'import { used } from "./lib.js";\nconsole.log(used());\n');
  fs.writeFileSync(path.join(dir, "lib.ts"), libSource);
  if (suppressions) fs.writeFileSync(path.join(dir, ".knip-suppressions.json"), JSON.stringify({ version: 1, suppressions }));
  return spawnSync(KNIP, ["--no-progress", "--reporter", "compact", ...flags], { cwd: dir, encoding: "utf8", timeout: 12_000 });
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

  // --check-suppressions: the file of known findings may not keep an entry whose finding is gone.
  it("dead-tool: with --check-suppressions a suppression entry for an export that is used fails", () => {
    const stale = { "lib.ts": { exports: { used: {} } } };
    const r = check("export const used = () => 1;\n", stale, "--check-suppressions");
    expect(r.status).not.toBe(0);
  });

  it("dead-tool: without --check-suppressions the same stale entry passes, so the flag is what fails it", () => {
    const stale = { "lib.ts": { exports: { used: {} } } };
    expect(check("export const used = () => 1;\n", stale).status).toBe(0);
  });

  it("dead-tool: with --check-suppressions an entry that still matches a finding passes", () => {
    const known = { "lib.ts": { exports: { unused: {} } } };
    const r = check("export const used = () => 1;\nexport const unused = () => 2;\n", known, "--check-suppressions");
    expect(r.status).toBe(0);
  });

  it("dead-tool: with --check-suppressions a new unused export still fails", () => {
    const known = { "lib.ts": { exports: { unused: {} } } };
    const r = check("export const used = () => 1;\nexport const unused = () => 2;\nexport const fresh = () => 3;\n", known, "--check-suppressions");
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain("fresh");
  });
});
