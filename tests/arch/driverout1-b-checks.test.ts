/** driverout1 task 4b: the code of the driver that the checks call has its own files. */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runImports } from "../helpers/run-imports.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const COPIED = ["never-fails", "related-files", "run-check", "spec-ids", "test-files", "test-timeouts"];

describe("driverout1: the checks' own files", () => {
  it("driverout1 AC-3: src/checks imports nothing from src/run", () => {
    expect(runImports(["src/checks"])).toEqual([]);
  });

  it("driverout1 AC-5: each copied file of checks has its test file in tests/checks", () => {
    const missing = COPIED.flatMap((n) => [`src/checks/${n}.ts`, `tests/checks/${n}.test.ts`]).filter((f) => !existsSync(`${REPO}/${f}`));
    expect(missing).toEqual([]);
  });
});
