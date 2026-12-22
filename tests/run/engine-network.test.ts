import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { classify } from "../../src/adapters/claude/call-result.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { NETWORK_FEEDBACK } from "../../src/run/flows/task-cycle/implement.js";
import { DESC, impl, lines, makeFakeExecutable, quickRepo, repo, review, text, type Json } from "./engine-fixture.js";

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
    const r = quickRepo();
    r.script([failed(PROXY, 1), impl({ writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...withWait(r.opts({ gate: ["a"] })), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.calls).toBe(3);
    expect(run.tasks[0]?.attempts).toBe(1);
    expect(r.logged()[2]?.prompt).toBe(r.logged()[1]?.prompt);
    expect(text(r)).toMatch(/network: the implement call failed \(API Error: Couldn't connect through your proxy/);
  });

  it("v04 AC-103: three failures stop at gate:limit with the reason network and no attempt counted", async () => {
    const r = repo();
    r.script([failed(PROXY, 1), failed(PROXY, 1), failed(PROXY, 1), impl({})]);
    expect(await startRun({ ...withWait(r.opts({ gate: [] })), mode: "task", description: DESC }), text(r)).toBe(3);
    const run = r.run();
    expect(run.calls).toBe(4);
    expect(r.logged()).toHaveLength(4);
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("network");
    expect(run.returnTo).toMatch(/^implement:/);
    expect(run.tasks[0]?.attempts).toBe(1); // the first attempt only; the failures added none
    expect(text(r)).toContain("Stopped: network");
  });

  it("Q1 AC-103: r at the network stop calls again with no new attempt", async () => {
    const r = quickRepo();
    r.script([failed(PROXY, 1), failed(PROXY, 1), failed(PROXY, 1), impl({ writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...withWait(r.opts({ gate: ["r", "a"] })), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.calls).toBe(5);
    expect(run.tasks[0]?.attempts).toBe(1);
    expect(run.gates.find((g) => g.gate === "gate:limit")?.reason).toBe("network");
  });

  it("Q1 AC-103: after a review rejection, a network stop and r keep the review feedback in the next implement prompt", async () => {
    const r = repo({ run: { smallReviewLines: 1 } });
    r.script([
      impl({ writes: { "notes.txt": lines(4) } }),
      review({ quality: "fail", warning: "the loop misses the last line" }),
      failed(PROXY, 1),
      failed(PROXY, 1),
      failed(PROXY, 1),
      impl({ model: "opus" }),
      review(),
    ]);
    expect(await startRun({ ...withWait(r.opts({ gate: ["r", "a"] })), mode: "task", description: DESC }), text(r)).toBe(0);
    const calls = r.logged();
    expect(calls).toHaveLength(8);
    const feedback = "The review blocks (count 1):\n- quality: fail";
    expect(calls[1]?.prompt).not.toContain(feedback);
    expect(calls[3]?.prompt).toContain(feedback); // attempt 2, before the network failed
    const retried = calls[6]?.prompt ?? "";
    expect(retried).toContain(`${NETWORK_FEEDBACK}\n\n${feedback}`);
    expect(retried.split(NETWORK_FEEDBACK).length).toBe(2); // the network line once
    expect(r.run().tasks[0]?.attempts).toBe(2);
  });

  it("v04 AC-104: an is_error with another text after 3 turns is exec-error and counts an attempt", async () => {
    const r = quickRepo();
    // Q1: an exec-error is not the model's weakness, so the second attempt keeps sonnet (not the retry route).
    r.script([failed("something else failed", 3), impl({ writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...withWait(r.opts({ gate: ["a"] })), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.calls).toBe(3);
    expect(run.tasks[0]?.attempts).toBe(2);
    expect(text(r)).not.toContain("network:");
  });
});
