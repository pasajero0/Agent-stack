// @deprecated delete: tests the old dead-export scanner scripts/arch/dead.mjs, replaced by knip (tests/arch/dead-tool.test.ts)
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Dead {
  file: string;
  name: string;
}
const scriptUrl = new URL("../../scripts/arch/dead.mjs", import.meta.url).href;
const { scanDead } = (await import(scriptUrl)) as {
  scanDead: (root?: string) => { dead: Dead[]; testsOnly: Dead[] };
};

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

  it("dead-types: a type used only inside the body of an exported function stays dead", () => {
    write(
      "src/a.ts",
      "export type Inside = { n: number };\nexport function run(): number { const x: Inside = { n: 1 }; return x.n; }\n",
    );
    write("src/b.ts", 'import { run } from "./a.js";\nrun();\n');
    expect(deadNames()).toEqual(["Inside"]);
  });

  it("dead-types: a type used only in a constant initializer stays dead", () => {
    write("src/a.ts", "export type Init = { n: number };\nexport const v = { n: 1 } as Init;\n");
    write("src/b.ts", 'import { v } from "./a.js";\nvoid v;\n');
    expect(deadNames()).toEqual(["Init"]);
  });

  it("dead-types: a property name with the same text does not count", () => {
    write("src/a.ts", "export type Name = string;\nexport function run(o: { Name: number }): number { return o.Name; }\n");
    write("src/b.ts", 'import { run } from "./a.js";\nrun({ Name: 1 });\n');
    expect(deadNames()).toEqual(["Name"]);
  });

  it("dead-types: a type in the type annotation of an exported constant is in use", () => {
    write("src/a.ts", "export type Cfg = { n: number };\nexport const cfg: Cfg = { n: 1 };\n");
    write("src/b.ts", 'import { cfg } from "./a.js";\nvoid cfg;\n');
    expect(deadNames()).toEqual([]);
  });

  it("dead-types: a type in a public member of an exported class is in use, a private one is not", () => {
    write(
      "src/a.ts",
      "export type Pub = { n: number };\nexport type Priv = { n: number };\nexport class K {\n  m(p: Pub): void { void p; }\n  private q(p: Priv): void { void p; }\n}\n",
    );
    write("src/b.ts", 'import { K } from "./a.js";\nvoid K;\n');
    expect(deadNames()).toEqual(["Priv"]);
  });

  it("dead-types: the return type of an exported arrow constant is in use", () => {
    write("src/a.ts", "export type Ret = { n: number };\nexport const make = (): Ret => ({ n: 1 });\n");
    write("src/b.ts", 'import { make } from "./a.js";\nmake();\n');
    expect(deadNames()).toEqual([]);
  });

  it("dead-types: a type used only in the body of an exported arrow constant stays dead", () => {
    write(
      "src/a.ts",
      "export type Body = { n: number };\nexport const make = (): number => { const x: Body = { n: 1 }; return x.n; };\n",
    );
    write("src/b.ts", 'import { make } from "./a.js";\nmake();\n');
    expect(deadNames()).toEqual(["Body"]);
  });

  it("dead-types: an unused exported function stays dead", () => {
    write("src/a.ts", "export function unused(): number { return 1; }\n");
    expect(deadNames()).toEqual(["unused"]);
  });
});
