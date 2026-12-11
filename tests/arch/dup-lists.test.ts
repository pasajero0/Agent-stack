import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const mod = (await import(new URL("../../scripts/arch/dup-lists.mjs", import.meta.url).href)) as {
  scanDupLists: (root: string) => { count: number; pairs: [string, string, string[]][] };
};

let tmp = "";
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

function makeRepo(files: Record<string, string>): string {
  tmp = mkdtempSync(join(tmpdir(), "dup-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(tmp, f)), { recursive: true });
    writeFileSync(join(tmp, f), text);
  }
  return tmp;
}

describe("dup-lists", () => {
  it("T4d AC-1: the same list in two files is 1 pair", () => {
    const root = makeRepo({
      "src/a.ts": `export const A = ["x", "y", "z"];\n`,
      "templates/claude/b.json": `{"k": ["x", "y", "z"]}\n`,
    });
    expect(mod.scanDupLists(root).count).toBe(1);
  });

  it("T4d AC-2: a different order and case is still 1 pair", () => {
    const root = makeRepo({
      "src/a.ts": `const A = ["x", "y", "z"];\n`,
      "src/b.ts": `const B = ['Z', 'X', 'Y'];\n`,
    });
    expect(mod.scanDupLists(root).count).toBe(1);
  });

  it("T4d AC-3: a list of 2 items is 0 pairs", () => {
    const root = makeRepo({ "src/a.ts": `const A = ["x", "y"];\n`, "src/b.ts": `const B = ["x", "y"];\n` });
    expect(mod.scanDupLists(root).count).toBe(0);
  });

  it("T4d AC-4: the same list twice in one file is 0 pairs", () => {
    const root = makeRepo({ "src/a.ts": `const A = ["x", "y", "z"];\nconst B = ["x", "y", "z"];\n` });
    expect(mod.scanDupLists(root).count).toBe(0);
  });

  it("T4d AC-5: the audit row is a normal row with its baseline and lists the pairs", async () => {
    const audit = (await import(new URL("../../scripts/audit-release.mjs", import.meta.url).href)) as {
      audit: (root: string) => { rows: { name: string }[]; report: string; failed: boolean };
    };
    const root = makeRepo({
      "package.json": JSON.stringify({ version: "9.9.9" }),
      "scripts/arch-baseline.json": JSON.stringify({ clones: 0, headerless: 0, dead: 5, deadEntries: [], entries: [] }),
      "src/utils/a.ts": `/** A. */\nexport const A = ["x", "y", "z"];\n`,
      "src/utils/b.ts": `/** B. */\nexport const B = ["z", "y", "x"];\n`,
    });
    const r = audit.audit(root);
    expect(r.rows.find((x) => x.name === "duplicate rule list pairs")).toMatchObject({ count: 1, baseline: 0, over: true });
    expect(r.report).toContain("| duplicate rule list pairs | 1 | 0 | ABOVE BASELINE |");
    expect(r.report).toContain("src/utils/a.ts");
  });
});
