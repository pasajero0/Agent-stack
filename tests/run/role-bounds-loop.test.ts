/**
 * boundedRole: the one two-round loop of the spec and plan roles (audit 10/12 finding E, ADR 0019).
 * Git is faked completely: the branch and HEAD never move, and no path is dirty.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/run/adapters/git/git.js", () => ({
  currentBranch: () => "run/x",
  headSha: () => "abc",
  dirtyPaths: () => [],
  git: () => ({ ok: true, stdout: "", stderr: "" }),
  restorePaths: () => undefined,
  softReset: () => undefined,
}));

import type { Ctx } from "../../src/run/adapters/run/context.js";
import { boundedRole } from "../../src/run/blocks/role/role-bounds.js";

type Out = { tasks: string[]; needsHumanDecision: string[] };
type RoleDef<T> = Parameters<typeof boundedRole<T>>[1];

function setup(outputs: Array<Out | "fuse">, problemsOf: (v: Out) => string[]): { ctx: Ctx; def: RoleDef<Out>; lines: string[]; feedbacks: Array<string | null>; accepted: Out[] } {
  const lines: string[] = [];
  const feedbacks: Array<string | null> = [];
  const accepted: Out[] = [];
  const run = { id: "r-1", next: "plan", humanDecisions: [] as string[], limitReason: undefined, returnTo: undefined };
  const ctx = { run, projectDir: "/nowhere", out: (l: string) => lines.push(l) } as unknown as Ctx;
  let i = 0;
  const def: RoleDef<Out> = {
    role: "plan",
    mark: { head: "abc", branch: "run/x" },
    inBounds: () => false,
    call: async (fb) => {
      feedbacks.push(fb);
      const o = outputs[i++]!;
      if (o === "fuse") return { kind: "fuse", midCall: false };
      run.humanDecisions.push("denial");
      return { kind: "ok", value: o };
    },
    check: async (v, found) => {
      found.problems.push(...problemsOf(v));
      return { asks: found.problems.length > 0 };
    },
    decisions: (v) => v.needsHumanDecision,
    accept: (v) => {
      accepted.push(v);
      return { type: "planned" };
    },
    finalText: (last) => `failed twice (${last.join("; ")})`,
  };
  return { ctx, def, lines, feedbacks, accepted };
}

const bad = (v: Out): string[] => (v.tasks.length === 0 ? ["no tasks"] : []);

describe("boundedRole", () => {
  it("R1 AC-1: success in round 1 accepts the output and keeps its denials", async () => {
    const t = setup([{ tasks: ["a"], needsHumanDecision: [] }], bad);
    expect(await boundedRole(t.ctx, t.def)).toEqual({ type: "planned" });
    expect(t.feedbacks).toEqual([null]);
    expect(t.ctx.run.humanDecisions).toEqual(["denial"]);
    expect(t.lines).toEqual([]);
  });

  it("R1 AC-2: success in round 2 runs once more with the feedback and drops the denials of round 1", async () => {
    const t = setup([{ tasks: [], needsHumanDecision: [] }, { tasks: ["a"], needsHumanDecision: [] }], bad);
    expect(await boundedRole(t.ctx, t.def)).toEqual({ type: "planned" });
    expect(t.feedbacks[0]).toBeNull();
    expect(t.feedbacks[1]).toContain("FROM THE PROGRAM: the previous plan call broke its bounds");
    expect(t.feedbacks[1]).toContain("- no tasks");
    expect(t.lines).toEqual(["plan: no tasks. Undone; running plan once more."]);
    expect(t.ctx.run.humanDecisions).toEqual(["denial"]);
  });

  it("R1 AC-3: the fuse goes to the limit without a check", async () => {
    const t = setup(["fuse"], bad);
    expect(await boundedRole(t.ctx, t.def)).toEqual({ type: "fuse" });
    expect(t.ctx.run.limitReason).toBe("fuse");
    expect(t.ctx.run.returnTo).toBe("plan");
    expect(t.accepted).toEqual([]);
  });

  it("R1 AC-4: a role that asks instead of delivering goes to the limit with its decisions", async () => {
    const t = setup([{ tasks: [], needsHumanDecision: ["which db?"] }], bad);
    expect(await boundedRole(t.ctx, t.def)).toEqual({ type: "limit" });
    expect(t.ctx.run.limitReason).toBe("decision");
    expect(t.ctx.run.humanDecisions).toEqual(["denial", "which db?"]);
  });

  it("R1 AC-5: two failed rounds throw the final text with the last problems", async () => {
    const t = setup([{ tasks: [], needsHumanDecision: [] }, { tasks: [], needsHumanDecision: [] }], bad);
    await expect(boundedRole(t.ctx, t.def)).rejects.toThrow("failed twice (no tasks)");
    expect(t.lines).toEqual(["plan: no tasks. Undone; running plan once more.", "plan: no tasks."]);
    expect(t.ctx.run.humanDecisions).toEqual([]);
  });
});
