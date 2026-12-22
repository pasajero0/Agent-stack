/** driverout1 task 8: the kept reader of the CODEMAP Blocks section; tests/run tested it through the driver prompts. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codemapBlocks } from "../../src/adapters/prompts/prompt-load.js";

const CODEMAP = "# Map\n\n## Layers\n\nlayer text\n\n## Blocks\n\nFiles allowed to call `x`:\n\n- `a.ts`\n\n## Other\n\nother text\n";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "workers-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe("workers: prompts", () => {
  it("workers AC-3: codemapBlocks gives the CODEMAP Blocks section, up to the next heading", () => {
    expect(codemapBlocks(project({ "CODEMAP.md": CODEMAP }))).toEqual([
      "", "Blocks (CODEMAP.md):", "", "## Blocks", "", "Files allowed to call `x`:", "", "- `a.ts`",
    ]);
  });

  it("workers AC-3: without CODEMAP or without the section there are no Blocks lines", () => {
    expect(codemapBlocks(project({}))).toEqual([]);
    expect(codemapBlocks(project({ "CODEMAP.md": "# Map\n\n## Layers\n\nlayer text\n" }))).toEqual([]);
  });
});
