import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { classify } from "../../src/run/model/result.js";
import { startRun } from "../../src/run/engine/index.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Json } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const PROXY = "API Error: Couldn't connect through your proxy (ERR_PROXY_TUNNEL)";

const failed = (result: string, turns: number): Json => ({
  stdout: { type: "result", subtype: "success", is_error: true, num_turns: turns, total_cost_usd: 0, result },
  exit: 1,
});

/** The wait is 30 s in the program; the tests shorten it. */
const withWait = <T extends { env: Record<string, string> }>(o: T): T => ({ ...o, env: { ...o.env, AGENT_STACK_NETWORK_WAIT_MS: "20" } });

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

  it("v04 AC-103: one failure, then a good call, goes on with the attempts unchanged", async () => {
    const r = repo();
    r.script([failed(PROXY, 1), impl({ writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...withWait(r.opts({ gate: ["a"] })), mode: "quick", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.calls).toBe(2);
    expect(run.tasks[0]?.attempts).toBe(1);
    expect(r.logged()[1]?.prompt).toBe(r.logged()[0]?.prompt);
    expect(text(r)).toMatch(/network: the implement call failed \(API Error: Couldn't connect through your proxy/);
  });

  it("v04 AC-103: three failures end the run with exit 1, next kept and no attempt counted", async () => {
    const r = repo();
    r.script([failed(PROXY, 1), failed(PROXY, 1), failed(PROXY, 1), impl({})]);
    expect(await startRun({ ...withWait(r.opts({ gate: ["a"] })), mode: "quick", description: DESC }), text(r)).toBe(1);
    const run = r.run();
    expect(run.calls).toBe(3);
    expect(r.logged()).toHaveLength(3);
    expect(run.next).toMatch(/^implement:/);
    expect(run.tasks[0]?.attempts).toBe(1); // the first attempt only; the failures added none
    expect(text(r)).toContain("network or proxy failed");
    expect(text(r)).toContain("--resume");
  });

  it("v04 AC-104: an is_error with another text after 3 turns is exec-error and counts an attempt", async () => {
    const r = repo();
    // Q1: an exec-error is not the model's weakness, so the second attempt keeps sonnet (not the retry route).
    r.script([failed("something else failed", 3), impl({ writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...withWait(r.opts({ gate: ["a"] })), mode: "quick", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.calls).toBe(2);
    expect(run.tasks[0]?.attempts).toBe(2);
    expect(text(r)).not.toContain("network:");
  });
});
