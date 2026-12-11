// @deprecated delete: temporary probe of this task, the baseline check lives in arch-scan.test.ts
import { expect, it } from "vitest";
const { scanDead } = (await import(new URL("../../scripts/arch-scan.mjs", import.meta.url).href)) as {
  scanDead: (root?: string) => { dead: { file: string; name: string }[] };
};
it("probe: the scan runs on the repo", () => {
  expect(Array.isArray(scanDead(".").dead)).toBe(true);
});
