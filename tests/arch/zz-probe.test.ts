// @deprecated delete: temporary probe of this task, the baseline check lives in arch-scan.test.ts
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
const { scanDead } = (await import(new URL("../../scripts/arch-scan.mjs", import.meta.url).href)) as {
  scanDead: (root?: string) => { dead: { file: string; name: string }[] };
};
it("probe: the baseline matches the scan", () => {
  const base = JSON.parse(readFileSync("scripts/arch-baseline.json", "utf8")) as { dead: number; deadEntries: unknown[] };
  const key = (d: unknown): string => JSON.stringify(d);
  expect(scanDead(".").dead.map(key).sort()).toEqual(base.deadEntries.map(key).sort());
  expect(base.dead).toBe(base.deadEntries.length);
});
