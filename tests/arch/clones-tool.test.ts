// Clone ratchet by the standard tool (jscpd): the repo's .jscpd.json settings plus a baseline file.
// .jscpd.json ignores **/core/rules/transitions.ts: it is the step transition table, one row per step,
// and the rows share one shape (the reason once lived only in scripts/arch/clones.mjs, to be removed).
// "failOnNewClones": 0 means "fail when there are more than 0 new clones".
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const JSCPD = path.join(ROOT, "node_modules", ".bin", "jscpd");
const CONFIG = path.join(ROOT, ".jscpd.json");

// The same 60+ token body twice, with other names and literals.
const fn = (name: string, a: string, n: number): string => `
export function ${name}(${a}: number[]): number {
  let total = ${n};
  for (const item of ${a}) {
    if (item > ${n}) {
      total += item * ${n + 1};
    } else if (item < 0) {
      total -= item + ${n + 2};
    } else {
      total = total + 1;
    }
  }
  const out = [total, ${a}.length, total / ${a}.length];
  return out.reduce((x, y) => x + y, 0);
}
`;

let dir = "";
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = "";
});

function write(files: Record<string, string>): void {
  for (const [name, src] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), src);
}

// Repo settings, but scan the temp folder: the config's src/run path is replaced by the path argument.
function jscpd(baseline: string, ...extra: string[]) {
  return spawnSync(JSCPD, ["--config", CONFIG, "--baseline", baseline, ...extra, "--no-gitignore", "--no-colors", "--no-tips", dir], {
    cwd: dir,
    encoding: "utf8",
    timeout: 12_000,
  });
}

function check(files: Record<string, string>) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "clones-tool-"));
  write(files);
  const baseline = path.join(dir, "empty-baseline.json");
  fs.writeFileSync(baseline, JSON.stringify({ version: 1, fingerprints: {} }));
  return jscpd(baseline);
}

describe("clones by jscpd", () => {
  it("clones-tool: a renamed clone with other literals is a new clone and the exit code is not 0", () => {
    const r = check({ "a.ts": fn("sumA", "xs", 3), "b.ts": fn("sumB", "ys", 7) });
    expect(r.stdout).toContain("1 new");
    expect(r.status).not.toBe(0);
  });

  it("clones-tool: one file alone has no clone and the exit code is 0", () => {
    const r = check({ "a.ts": fn("sumA", "xs", 3) });
    expect(r.status).toBe(0);
  });

  it("clones-tool: a clone stored in the baseline passes", () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "clones-tool-"));
    write({ "a.ts": fn("sumA", "xs", 3), "b.ts": fn("sumB", "ys", 7) });
    const baseline = path.join(dir, "known-baseline.json");
    jscpd(baseline, "--update-baseline");
    const r = jscpd(baseline);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/[1-9]\d* new/);
  });

  it("clones-tool: one more copy of a known clone fails", () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "clones-tool-"));
    write({ "a.ts": fn("sumA", "xs", 3), "b.ts": fn("sumB", "ys", 7) });
    const baseline = path.join(dir, "known-baseline.json");
    jscpd(baseline, "--update-baseline");
    write({ "c.ts": fn("sumC", "zs", 9) });
    expect(jscpd(baseline).status).not.toBe(0);
  });
});
