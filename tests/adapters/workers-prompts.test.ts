/** driverout1 task 8: the reader of the CODEMAP architecture card for the role prompts. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codemapCard } from "../../src/adapters/prompts/prompt-load.js";

const CODEMAP = "# Map\n\n## Before\n\nbefore text\n\n## Architecture card\n\n### Layers\n\n- `a.ts`\n\n## Other\n\nother text\n";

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
  it("workers AC-3: codemapCard gives the CODEMAP architecture card, up to the next heading", () => {
    expect(codemapCard(project({ "CODEMAP.md": CODEMAP }))).toEqual([
      "", "Architecture card (CODEMAP.md):", "", "## Architecture card", "", "### Layers", "", "- `a.ts`",
    ]);
  });

  it("workers AC-3: without CODEMAP or without the section there are no card lines", () => {
    expect(codemapCard(project({}))).toEqual([]);
    expect(codemapCard(project({ "CODEMAP.md": "# Map\n\n## Blocks\n\nblock text\n" }))).toEqual([]);
  });
});
