/** The output files of the hidden store: two check files never write the same output file. */
import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeOutput } from "../../src/checks/hidden-store.js";

const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("writeOutput", () => {
  it("hidden output: a/b.sh and a__b.sh write two files, and the folder structure is kept under output", () => {
    const dir = mkdtempSync(join(tmpdir(), "hidden-output-"));
    dirs.push(dir);
    writeOutput(dir, "base", "a/b.sh", "first");
    writeOutput(dir, "base", "a__b.sh", "second");
    expect(readFileSync(join(dir, "output", "base", "a", "b.sh.txt"), "utf8")).toBe("first");
    expect(readFileSync(join(dir, "output", "base", "a__b.sh.txt"), "utf8")).toBe("second");
    expect(existsSync(join(dir, "output", "base", "a", "b.sh.txt"))).toBe(true);
  });
});
