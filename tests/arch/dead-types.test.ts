import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Dead {
  file: string;
  name: string;
}
const scriptUrl = new URL("../../scripts/arch-scan.mjs", import.meta.url).href;
const { scanDead } = (await import(scriptUrl)) as {
  scanDead: (root?: string) => { dead: Dead[]; testsOnly: Dead[] };
};
void fileURLToPath;

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dead-types-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(rel: string, text: string): void {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}
const deadNames = (): string[] => scanDead(root).dead.map((d) => d.name);

describe("dead export scan: types", () => {
  it("dead-types: a type in the parameter of an exported function is in use", () => {
    write("src/a.ts", "export interface Opts { n: number }\nexport function run(o: Opts): number { return o.n; }\n");
    write("src/b.ts", 'import { run } from "./a.js";\nrun({ n: 1 });\n');
    expect(deadNames()).toEqual([]);
  });

  it("dead-types: a type reached only through another exported type is in use", () => {
    write(
      "src/a.ts",
      "export type Inner = { n: number };\nexport type Outer = { inner: Inner };\nexport function run(o: Outer): void { void o; }\n",
    );
    write("src/b.ts", 'import { run } from "./a.js";\nrun({ inner: { n: 1 } });\n');
    expect(deadNames()).toEqual([]);
  });

  it("dead-types: a type that nothing reaches stays dead", () => {
    write("src/a.ts", "export type Lonely = { n: number };\nexport function run(): number { return 1; }\n");
    write("src/b.ts", 'import { run } from "./a.js";\nrun();\n');
    expect(deadNames()).toEqual(["Lonely"]);
  });

  it("dead-types: a type that only a private function uses stays dead", () => {
    write(
      "src/a.ts",
      "export type Hidden = { n: number };\nfunction priv(h: Hidden): number { return h.n; }\nexport function run(): number { return priv({ n: 1 }); }\n",
    );
    write("src/b.ts", 'import { run } from "./a.js";\nrun();\n');
    expect(deadNames()).toEqual(["Hidden"]);
  });

  it("dead-types: an unused exported function stays dead", () => {
    write("src/a.ts", "export function unused(): number { return 1; }\n");
    expect(deadNames()).toEqual(["unused"]);
  });
});
