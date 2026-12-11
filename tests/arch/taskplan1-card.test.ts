import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { seedCardTree } from "./card-tree.js";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const scriptUrl = new URL("../../scripts/codemap.mjs", import.meta.url).href;
const { buildCodemap } = (await import(scriptUrl)) as { buildCodemap: (root?: string) => string };
const source = readFileSync(join(repo, "scripts", "codemap.mjs"), "utf8");

let tmp = "";
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

const cardOf = (text: string): string[] => {
  const start = text.indexOf("## Architecture card");
  const rest = text.slice(start + 1);
  const next = rest.indexOf("\n## ");
  return text.slice(start, next < 0 ? undefined : start + 1 + next).split("\n");
};

describe("taskplan1 card", () => {
  it("taskplan1 AC-1: the card is the first ## section and has the three parts", () => {
    const text = buildCodemap(repo);
    const sections = text.split("\n").filter((l) => l.startsWith("## "));
    expect(sections[0]).toBe("## Architecture card");
    expect(sections[1]).toBe("## Entry / wiring");
    const card = cardOf(text).join("\n");
    expect(card).toContain("### Layers");
    expect(card).toContain("### Where a new thing goes");
    expect(card).toContain("### Blocks and entry functions");
    expect(card).toContain("- helpers take nothing: src/utils/*");
    expect(card).toContain("| Kind | Folder | List it extends |");
    expect(card).toContain("- `src/run/blocks/check` — entry `driverCheck` (`src/run/blocks/check/driver-check.ts`):");
    expect(card).toContain("- `src/run/blocks/role` — entry: not guarded");
  });

  it("taskplan1 AC-1: two runs give the same text, the card has no date, the Blocks section stays", () => {
    const a = buildCodemap(repo);
    expect(buildCodemap(repo)).toBe(a);
    expect(cardOf(a).join("\n")).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(a).toContain("## Blocks\n\nFiles allowed to call `driverCheck`:\n");
    expect(readFileSync(join(repo, "CODEMAP.md"), "utf8")).toBe(a);
  });

  it("taskplan1 AC-1: the card limit is one named constant of 80", () => {
    expect(source).toMatch(/^const CARD_MAX_LINES = 80;/m);
    expect(cardOf(buildCodemap(repo)).length).toBeLessThanOrEqual(80);
  });

  it("taskplan1 AC-2: a table row with a missing folder fails with the row and the item", () => {
    tmp = mkdtempSync(join(tmpdir(), "card-"));
    cpSync(join(repo, "src", "run", "blocks"), join(tmp, "src", "run", "blocks"), { recursive: true });
    mkdirSync(join(tmp, "scripts", "arch"), { recursive: true });
    writeFileSync(join(tmp, "scripts", "arch", "entry.mjs"), 'fn: "recordGate"; fn: "driverCheck";\n');
    expect(() => buildCodemap(tmp)).toThrow(/gate.*src\/run\/flows\/gates\//s);
  });

  it("taskplan1 AC-2: a list item whose name is missing in its file fails", () => {
    tmp = mkdtempSync(join(tmpdir(), "card-"));
    cpSync(join(repo, "src", "run"), join(tmp, "src", "run"), { recursive: true });
    mkdirSync(join(tmp, "scripts", "arch"), { recursive: true });
    writeFileSync(join(tmp, "scripts", "arch", "entry.mjs"), "// no names here\n");
    expect(() => buildCodemap(tmp)).toThrow(/recordGate/);
  });

  it("taskplan1 AC-2: a tree without src/run/blocks is still checked", () => {
    tmp = mkdtempSync(join(tmpdir(), "card-"));
    expect(() => buildCodemap(tmp)).toThrow(/Architecture card row/);
  });

  it("taskplan1 AC-2: a plain file where a folder cell names a folder fails", () => {
    tmp = mkdtempSync(join(tmpdir(), "card-"));
    seedCardTree(tmp);
    rmSync(join(tmp, "src", "run", "flows", "gates"), { recursive: true });
    writeFileSync(join(tmp, "src", "run", "flows", "gates"), "x");
    expect(() => buildCodemap(tmp)).toThrow(/gate.*src\/run\/flows\/gates\/.*is not a folder/s);
  });

  it("taskplan1 AC-2: a seeded small tree passes, and the report row list is none", () => {
    tmp = mkdtempSync(join(tmpdir(), "card-"));
    seedCardTree(tmp);
    expect(buildCodemap(tmp)).toContain("`src/run/reports/metrics/` | none |");
  });

  it("taskplan1 AC-2: a seeded tree passes, and a lists.ts without ROLES fails on the role row", () => {
    tmp = mkdtempSync(join(tmpdir(), "card-"));
    seedCardTree(tmp);
    expect(() => buildCodemap(tmp)).not.toThrow();
    writeFileSync(join(tmp, "src", "run", "core", "config", "lists.ts"), "// SEVERITIES IMPLEMENT_STATUSES SPEC_VERDICTS STEP_KINDS\n");
    expect(() => buildCodemap(tmp)).toThrow(/Architecture card row "role": ROLES is not in src\/run\/core\/config\/lists\.ts/);
  });

  it("taskplan1 AC-2: a name is escaped before it goes into the whole word pattern", () => {
    expect(source).toMatch(/name\.replace\(/);
  });
});
