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

  it("Q1 AC-2: release/X.Y.Z with an earlier package version fails and names both", () => {
    const msg = checkRelease("release/1.2.4", pkg);
    expect(msg).toContain("1.2.4");
    expect(msg).toContain("1.2.3");
  });

  it("Q1 AC-3: a branch that is not release/X.Y.Z passes", () => {
    for (const b of ["main", "hotfix/9.9.9", "feature/x", "release/next", ""]) {
      expect(checkRelease(b, pkg)).toBeNull();
    }
  });

  const pkgWith = (name: string, content: object): string => {
    const p = join(dir, name);
    writeFileSync(p, JSON.stringify(content));
    return p;
  };

  it("train: a later package version than the branch version passes", () => {
    for (const b of ["release/1.2.2", "release/1.1.9", "release/0.9.9"]) {
      expect(checkRelease(b, pkg)).toBeNull();
    }
  });

  it("train: an earlier package version than the branch version fails and names both", () => {
    for (const b of ["release/1.2.4", "release/1.3.0", "release/2.0.0"]) {
      const msg = checkRelease(b, pkg);
      expect(msg).toContain(b.slice("release/".length));
      expect(msg).toContain("1.2.3");
      expect(msg).toContain("earlier");
    }
  });

  it("train: versions compare as numbers, not as text", () => {
    expect(checkRelease("release/1.2.9", pkgWith("p-1-2-10.json", { version: "1.2.10" }))).toBeNull();
    expect(checkRelease("release/1.2.10", pkgWith("p-1-2-9.json", { version: "1.2.9" }))).not.toBeNull();
    expect(checkRelease("release/1.9.9", pkgWith("p-1-10-0.json", { version: "1.10.0" }))).toBeNull();
    expect(checkRelease("release/0.9.9", pkgWith("p-0-10-0.json", { version: "0.10.0" }))).toBeNull();
    expect(checkRelease("release/0.99.99", pkgWith("p-1-0-0.json", { version: "1.0.0" }))).toBeNull();
  });

  it("train: a missing or malformed package version fails", () => {
    expect(checkRelease("release/1.2.3", pkgWith("p-none.json", {}))).toContain("no version");
    expect(checkRelease("release/1.2.3", pkgWith("p-short.json", { version: "1.2" }))).not.toBeNull();
    expect(checkRelease("release/1.2.3", pkgWith("p-beta.json", { version: "1.2.3-beta.1" }))).not.toBeNull();
  });

  it("train: leading zeros are not plain numbers", () => {
    expect(checkRelease("release/1.2.3", pkgWith("p-lz1.json", { version: "01.2.3" }))).toContain("plain numbers");
    expect(checkRelease("release/1.2.3", pkgWith("p-lz2.json", { version: "1.02.3" }))).toContain("plain numbers");
    expect(checkRelease("release/01.2.3", pkgWith("p-low.json", { version: "0.0.1" }))).toBeNull();
  });
});
