/** driverout1 task 8: the cases of tests/run/engine-network.test.ts about the kept classification of a call. */
import { describe, expect, it } from "vitest";
import { classify } from "../../src/adapters/claude/call-result.js";

const PROXY = "API Error: Couldn't connect through your proxy (ERR_PROXY_TUNNEL)";

describe("Q1: a network or proxy failure does not count an attempt", () => {
  it("v04 AC-102: a connection failure after at most 1 turn is classified as infra with its text", () => {
    const base = { type: "result", subtype: "success", is_error: true, total_cost_usd: 0 };
    expect(classify({ ...base, num_turns: 1, result: PROXY })).toMatchObject({ kind: "infra", message: PROXY, network: true });
    expect(classify({ ...base, num_turns: 1, result: "API Error: read ECONNRESET" })).toMatchObject({ kind: "infra", network: true });
    expect(classify({ ...base, num_turns: 1, result: "API Error: 500 overloaded" }).kind).toBe("exec-error");
    expect(classify({ ...base, num_turns: 1, result: "Couldn't connect through your proxy" }).kind).toBe("exec-error");
  });

  it("v04 AC-104: every other is_error result stays exec-error, also the proxy text after 3 turns", () => {
    const base = { type: "result", subtype: "success", is_error: true, total_cost_usd: 0.1, num_turns: 3 };
    expect(classify({ ...base, result: "something else failed" }).kind).toBe("exec-error");
    expect(classify({ ...base, result: PROXY }).kind).toBe("exec-error");
  });
});
