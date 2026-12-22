/** driverout1 task 4a: the code of the driver that the guards call has its own files. */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runImports } from "../helpers/run-imports.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const COPIED = ["allow-list", "frozen-config", "frozen-manifest"];

describe("driverout1: the guards' own files", () => {
  it("driverout1 AC-3: src/guards imports nothing from src/run", () => {
    expect(runImports(["src/guards"])).toEqual([]);
  });

  it("driverout1 AC-5: each copied file of guards has its test file in tests/guards", () => {
    const missing = COPIED.flatMap((n) => [`src/guards/${n}.ts`, `tests/guards/${n}.test.ts`]).filter((f) => !existsSync(`${REPO}/${f}`));
    expect(missing).toEqual([]);
  });
});
