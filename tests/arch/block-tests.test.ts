import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const { scanBlockTests, SHARED_BLOCKS, blockNames } = (await import(
  new URL("../../scripts/arch/block-tests.mjs", import.meta.url).href
)) as {
  scanBlockTests: (root: string, blocks?: string[]) => { count: number; names: string[] };
  SHARED_BLOCKS: string[];
  blockNames: () => string[];
};
const { ENTRY_GUARDS } = (await import(new URL("../../scripts/arch/entry.mjs", import.meta.url).href)) as {
  ENTRY_GUARDS: { fn: string }[];
};
const { scanDupLists, dupKey } = (await import(new URL("../../scripts/arch/dup-lists.mjs", import.meta.url).href)) as {
  scanDupLists: (root: string) => { count: number; pairs: [string, string, string[]][] };
  dupKey: (p: [string, string, string[]]) => string;
};
const baseline = JSON.parse(readFileSync(join(repo, "scripts/arch-baseline.json"), "utf8")) as {
  dupLists: string[];
  blocksWithoutTest: string[];
};

let tmp = "";
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

function makeRepo(files: Record<string, string>): string {
  tmp = mkdtempSync(join(tmpdir(), "blocks-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(tmp, f)), { recursive: true });
    writeFileSync(join(tmp, f), text);
  }
  return tmp;
}

// The fixtures use fake block names only: this file is under tests/, so a real block name here would hide that
// block from the repo scan.
const FAKE = ["fakeBlockOne", "fakeBlockTwo"];

describe("block-tests", () => {
  it("R1 AC-1: a block named in a test is not counted, one not named is", () => {
    const root = makeRepo({
      "src/a.ts": "/** A. */\nexport function fakeBlockOne() {}\nexport function fakeBlockTwo() {}\n",
      "tests/a.test.ts": 'import { fakeBlockOne } from "../src/a.js";\nfakeBlockOne();\n',
    });
    expect(scanBlockTests(root, FAKE)).toEqual({ count: 1, names: ["fakeBlockTwo"] });
  });

  it("R1 AC-2: a name that is only part of a longer word does not count as named", () => {
    const root = makeRepo({
      "src/a.ts": "export function fakeBlockOne() {}\n",
      "tests/a.test.ts": "fakeBlockOneMore();\n",
    });
    expect(scanBlockTests(root, FAKE).names).toEqual(["fakeBlockOne"]);
  });

  it("R1 AC-3: a block that src/ never names is not counted; guarded and shared functions are blocks", () => {
    const root = makeRepo({ "src/a.ts": "fakeBlockTwo();\n", "tests/a.test.ts": "export {};\n" });
    expect(scanBlockTests(root, FAKE).names).toEqual(["fakeBlockTwo"]);
    const all = blockNames();
    for (const g of ENTRY_GUARDS) expect(all).toContain(g.fn);
    for (const s of SHARED_BLOCKS) expect(all).toContain(s);
    expect(SHARED_BLOCKS).toHaveLength(14);
  });

  it("R1 AC-4: the repo blocks without a test equal the baseline, and may only go down", () => {
    const { names } = scanBlockTests(repo);
    const fresh = names.filter((n) => !baseline.blocksWithoutTest.includes(n));
    expect(fresh).toEqual([]);
    expect(names).toEqual(baseline.blocksWithoutTest);
  });
});

describe("dup-lists ratchet", () => {
  it("R1 AC-5: the repo duplicate pairs equal the baseline list, and may only go down", () => {
    const keys = scanDupLists(repo).pairs.map(dupKey);
    expect(keys.filter((k) => !baseline.dupLists.includes(k))).toEqual([]);
    expect(keys).toEqual(baseline.dupLists);
  });
});
