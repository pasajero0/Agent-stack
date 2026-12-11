import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { staleBuildWarning } from "../../src/run/adapters/env/stale-build.js";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const at = (file: string, sec: number) => utimesSync(file, sec, sec);

function pkg(name: string, srcSec: number, distSec: number | null): string {
  const dir = mkdtempSync(join(tmpdir(), "q1-stale-"));
  dirs.push(dir);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name }));
  mkdirSync(join(dir, "src/deep"), { recursive: true });
  writeFileSync(join(dir, "src/a.ts"), "export {};\n");
  writeFileSync(join(dir, "src/deep/b.ts"), "export {};\n");
  at(join(dir, "src/a.ts"), 1000);
  at(join(dir, "src/deep/b.ts"), srcSec);
  if (distSec !== null) {
    mkdirSync(join(dir, "dist"));
    writeFileSync(join(dir, "dist/index.js"), "");
    at(join(dir, "dist/index.js"), distSec);
  }
  return dir;
}

const OWN = "@pasajero_0/agent-stack";

describe("Q1 stale build warning", () => {
  it("Q1 AC-10: dist older than the newest file under src gives one warning line", () => {
    const w = staleBuildWarning(pkg(OWN, 3000, 2000));
    expect(w).toMatch(/^Warning: the driver runs an old build/);
    expect(w).toContain("pnpm build");
    expect(w).not.toContain("\n");
  });

  it("Q1 AC-11: dist newer than src gives no warning", () => {
    expect(staleBuildWarning(pkg(OWN, 2000, 3000))).toBeNull();
  });

  it("Q1 AC-12: another package gives no warning", () => {
    expect(staleBuildWarning(pkg("some-app", 3000, 2000))).toBeNull();
  });

  it("Q1 AC-13: no dist/index.js gives no warning", () => {
    expect(staleBuildWarning(pkg(OWN, 3000, null))).toBeNull();
  });
});
