import { describe, it, expect } from "vitest";
import { pidAlive } from "../../src/utils/pid-alive.js";

const DEAD_PID = 2 ** 22 + 12345;

describe("lock", () => {
  it("pidAlive tells a live pid from a dead one and rejects 0, negatives and fractions", () => {
    expect(pidAlive(process.pid)).toBe(true);
    expect(pidAlive(DEAD_PID)).toBe(false);
    expect(pidAlive(0)).toBe(false);
    expect(pidAlive(-1)).toBe(false);
    expect(pidAlive(1.5)).toBe(false);
  });
});
