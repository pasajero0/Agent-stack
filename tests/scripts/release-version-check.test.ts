import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

type Check = (branch: string, packagePath: string) => string | null;
const scriptPath = "../../scripts/release-version-check.mjs";
const { checkRelease } = (await import(scriptPath)) as { checkRelease: Check };

const dir = mkdtempSync(join(tmpdir(), "release-check-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const pkg = join(dir, "package.json");
writeFileSync(pkg, JSON.stringify({ version: "1.2.3" }));

describe("release-version-check", () => {
  it("Q1 AC-1: release/X.Y.Z with the same package version passes", () => {
    expect(checkRelease("release/1.2.3", pkg)).toBeNull();
  });

  it("Q1 AC-2: release/X.Y.Z with another package version fails and names both", () => {
    const msg = checkRelease("release/1.2.4", pkg);
    expect(msg).toContain("1.2.4");
    expect(msg).toContain("1.2.3");
  });

  it("Q1 AC-3: a branch that is not release/X.Y.Z passes", () => {
    for (const b of ["main", "hotfix/9.9.9", "feature/x", "release/next", ""]) {
      expect(checkRelease(b, pkg)).toBeNull();
    }
  });
});
