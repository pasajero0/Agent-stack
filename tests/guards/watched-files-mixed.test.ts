import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { watchedFiles } from "../../src/switchboard/run-config.js";

const dirs: string[] = [];
function project(watched: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "watched-mixed-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ run: { watchedFiles: watched } }));
  return dir;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("watchedFiles with a mixed list", () => {
  it("a list with one value that is not a string gives an empty list", () => {
    expect(watchedFiles(project(["a.json", 5, "b.json"]))).toEqual([]);
  });

  it("a list of strings is kept whole", () => {
    expect(watchedFiles(project(["a.json", "b.json"]))).toEqual(["a.json", "b.json"]);
  });
});
