/** driverout1 task 8: the case of tests/run/load-guard.test.ts about the kept load source; the guard itself is driver code. */
import { describe, expect, it } from "vitest";
import { realLoad } from "../../src/adapters/load/load-source.js";

describe("Q1 load guard: the sensor", () => {
  it("Q1 load AC-7: the real source on win32 reads nothing", () => {
    expect(realLoad("win32").read()).toBeNull();
    expect(typeof realLoad("linux").read()).toBe("number");
  });
});
