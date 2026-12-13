import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";

interface ToolResult {
  script: string;
  status: string;
  known: number;
  tail: string;
}

const repo = fileURLToPath(new URL("../..", import.meta.url));
const scanScript = fileURLToPath(new URL("../../scripts/arch-scan.mjs", import.meta.url));
const { runTools } = (await import(new URL("../../scripts/arch/tools.mjs", import.meta.url).href)) as {
  runTools: (root: string) => ToolResult[];
};

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});

function deadPackage(): string {
  dir = mkdtempSync(join(tmpdir(), "tools-gate-"));
  const pkg = { name: "tmp-pkg", version: "1.0.0", type: "module", main: "index.ts", scripts: { "check:dead": "knip --no-progress" } };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  writeFileSync(join(dir, "knip.json"), JSON.stringify({ entry: ["index.ts"], project: ["*.ts"] }));
  writeFileSync(join(dir, "index.ts"), 'import { used } from "./lib.js";\nconsole.log(used());\n');
  writeFileSync(join(dir, "lib.ts"), "export const used = () => 1;\nexport const unusedThing = () => 2;\n");
  return dir;
}

describe("tools-gate", () => {
  it("tools-gate: the four standard-tool checks are ok on this repo", () => {
    const results = runTools(repo);
    expect(results.map((r) => r.script)).toEqual(["check:deps", "check:clones", "check:dead", "lint"]);
    expect(results.map((r) => `${r.script}: ${r.status}${r.status === "fails" ? `\n${r.tail}` : ""}`)).toEqual(
      results.map((r) => `${r.script}: ok`),
    );
  }, 60_000);

  it("tools-gate: a folder without the scripts gives four checks that are not set up", () => {
    dir = mkdtempSync(join(tmpdir(), "tools-gate-"));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "tmp-pkg", version: "1.0.0" }));
    expect(runTools(dir).map((r) => r.status)).toEqual(["not set up", "not set up", "not set up", "not set up"]);
  });

  it("tools-gate: an unused export makes check:dead fail and the tail names it", () => {
    const r = runTools(deadPackage()).find((x) => x.script === "check:dead");
    expect(r?.status).toBe("fails");
    expect(r?.tail).toContain("unusedThing");
  }, 30_000);

  it("tools-gate: a script with a shell character is a failed check, not a run that scanned nothing", () => {
    dir = mkdtempSync(join(tmpdir(), "tools-gate-"));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "tmp-pkg", version: "1.0.0", scripts: { "check:clones": "jscpd && echo done" } }));
    const r = runTools(dir).find((x) => x.script === "check:clones");
    expect(r?.status).toBe("fails");
    expect(r?.tail).toContain("one plain command");
  });

  it("tools-gate: the clone baseline holds no clone that is gone", () => {
    dir = mkdtempSync(join(tmpdir(), "tools-gate-"));
    const copy = join(dir, "baseline-copy.json");
    copyFileSync(join(repo, ".jscpd-baseline.json"), copy);
    const r = spawnSync(join(repo, "node_modules", ".bin", "jscpd"), ["--baseline", copy, "--update-baseline", "--no-colors", "--no-tips"], {
      cwd: repo,
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    const keys = (file: string): string[] => Object.keys(JSON.parse(readFileSync(file, "utf8")).fingerprints ?? {}).sort();
    expect(
      keys(copy),
      "the baseline lists a clone that is gone: run `pnpm exec jscpd --baseline .jscpd-baseline.json --update-baseline` and commit .jscpd-baseline.json",
    ).toEqual(keys(join(repo, ".jscpd-baseline.json")));
  }, 60_000);

  it("tools-gate: arch-scan exits 1 and names the failing check", () => {
    const r = spawnSync(process.execPath, [scanScript, deadPackage()], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("check:dead");
    expect(r.stdout).toContain("tool check check:dead: fails");
  }, 30_000);
});
