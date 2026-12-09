import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../scripts/release-items.mjs", import.meta.url));
const usage = "usage: node scripts/release-items.mjs <changelog|retro|evals> <X.Y.Z>";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "release-items-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function put(file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

function run(...args: string[]) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
  return { status: r.status, lines: `${r.stdout}${r.stderr}`.split(/\r?\n/).filter(Boolean) };
}

describe("release-items", () => {
  it.each(["## 1.2.3 — Title", "## 1.2.3 (unreleased)", "## 1.2.3"])("preflight1 AC-10: changelog passes on %s", (heading) => { // pins-ok: a temp fixture heading, not this repo's CHANGELOG
    put("CHANGELOG.md", `# Changelog\n\n${heading}\n`);
    expect(run("changelog", "1.2.3")).toEqual({ status: 0, lines: [] });
  });

  it.each(["## 1.2.30", "## 1.2.3-rc1", "## 1x2x3", "### 1.2.3"])("preflight1 AC-11: changelog fails on %s", (heading) => {
    put("CHANGELOG.md", `# Changelog\n\n${heading}\n`);
    expect(run("changelog", "1.2.3")).toEqual({ status: 1, lines: ["no heading for 1.2.3"] });
  });

  it("preflight1 AC-10: retro passes when the file exists", () => {
    put("docs/retro/1.2.3.md", "# Retro\n");
    expect(run("retro", "1.2.3")).toEqual({ status: 0, lines: [] });
  });

  it("preflight1 AC-11: retro fails when the file is missing", () => {
    expect(run("retro", "1.2.3")).toEqual({ status: 1, lines: ["docs/retro/1.2.3.md does not exist"] });
  });

  it.each(["\n", "\r\n"])("preflight1 AC-10: evals passes with a row in the release column (%j)", (eol) => {
    put("docs/metrics/evals.csv", ["id,release", "a,1.2.3", ""].join(eol));
    expect(run("evals", "1.2.3")).toEqual({ status: 0, lines: [] });
  });

  it("preflight1 AC-11: evals fails without a row for the version", () => {
    put("docs/metrics/evals.csv", "release,note\n1.2.30,1.2.3\n");
    expect(run("evals", "1.2.3")).toEqual({ status: 1, lines: ["docs/metrics/evals.csv has no row for 1.2.3"] });
  });

  it("preflight1 AC-11: evals fails without a release column", () => {
    put("docs/metrics/evals.csv", "id,version\na,1.2.3\n");
    expect(run("evals", "1.2.3")).toEqual({ status: 1, lines: ["docs/metrics/evals.csv has no release column"] });
  });

  it.each(["changelog", "evals"])("preflight1 AC-11: %s with a missing file gives one ENOENT line", (name) => {
    const r = run(name, "1.2.3");
    expect(r.status).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toContain("ENOENT");
  });

  it.each([
    [[]],
    [["retro"]],
    [["other", "1.2.3"]],
    [["toString", "1.2.3"]],
    [["retro", "1.2"]],
    [["retro", "v1.2.3"]],
    [["retro", "1.2.3", "extra"]],
  ])("preflight1 AC-11: prints the usage and exits 2 on %j", (args) => {
    expect(run(...args)).toEqual({ status: 2, lines: [usage] });
  });
});
