/** driverout1 task 8: the version that the run record of tests/run/env.test.ts and engine-env.test.ts held. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toolVersion } from "../../src/shared/tool-version.js";

describe("toolVersion", () => {
  it("driverout1 AC-5: toolVersion is the version of package.json", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
    expect(toolVersion()).toBe(manifest.version);
  });
});
