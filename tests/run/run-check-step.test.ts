/** Check block, step 1 (ADR 0019 §2): runCheckStep is the one entry for a check a step runs. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckRun } from "../../src/run/blocks/check/checks.js";
import type { Ctx } from "../../src/run/adapters/run/context.js";
import { Interrupted } from "../../src/run/adapters/run/context.js";
import { RunError } from "../../src/run/core/rules/errors.js";

const next = vi.hoisted(() => ({ run: null as unknown }));
vi.mock("../../src/run/blocks/check/checks.js", () => ({
  runCheck: vi.fn(async () => next.run),
}));

import { runCheckStep } from "../../src/run/blocks/check/driver-check.js";

const ctx = {
  projectDir: "/nonexistent-run-check-step",
  cfg: { checkTimeoutMin: 7, checkSilentMin: 3 },
  run: { id: "r-20261210-000000", stage: null, next: "x" },
  out: () => undefined,
  progress: { line: () => undefined, heartbeat: () => () => undefined },
} as unknown as Ctx;

/** An empty command is skipped by driverCheck without the allow list or lines; the mocked runCheck gives the result. */
const give = (r: Partial<CheckRun>): void => {
  next.run = { cmd: "", exit: 0, skipped: false, tail: "the tail", ...r };
};

beforeEach(() => give({}));

describe("runCheckStep", () => {
  it("A1 AC-1: a green run is returned as it is", async () => {
    give({ exit: 0 });
    const r = await runCheckStep(ctx, "", "commands.test", { onTimeout: { throw: "base-check" } });
    expect(r.exit).toBe(0);
    expect(r.cmd).toBe("");
  });

  it("A1 AC-2: an abort throws Interrupted, with either onTimeout", async () => {
    give({ aborted: true, exit: 1 });
    await expect(runCheckStep(ctx, "", "x", { onTimeout: { throw: "step" } })).rejects.toBeInstanceOf(Interrupted);
    await expect(runCheckStep(ctx, "", "x", { onTimeout: "keep" })).rejects.toBeInstanceOf(Interrupted);
  });

  it("A1 AC-3: a timeout with throw raises the timeout error with the label and the extra text", async () => {
    give({ timedOut: true, exit: 1 });
    const err = await runCheckStep(ctx, "", "x", { onTimeout: { throw: "final check", extra: "It was rerun." } }).catch(
      (e: unknown) => e
    );
    expect(err).toBeInstanceOf(RunError);
    const msg = (err as RunError).message;
    expect(msg).toContain("final check:");
    expect(msg).toContain("timed out after 7 min (checkTimeoutMin). It was rerun.");
    expect(msg).toContain("the tail");
  });

  it("A1 AC-4: a timeout with keep returns the timed-out result", async () => {
    give({ timedOut: true, exit: 1 });
    const r = await runCheckStep(ctx, "", "x", { onTimeout: "keep" });
    expect(r.timedOut).toBe(true);
  });
});
