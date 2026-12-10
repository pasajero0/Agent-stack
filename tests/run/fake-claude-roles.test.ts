import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE, quickRepo } from "./engine-fixture.js";
import { reviewPlan } from "../../src/run/flows/task-cycle/review-rule.js";
import { loadRunConfig } from "../../src/run/core/config/config.js";

let dir = "";
let script = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fake-roles-"));
  script = join(dir, "script.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** One call of the fake with the given role in the prompt header; returns the exit code and the structured output. */
function call(role: string, model = "opus", defaultReview = true) {
  const env: NodeJS.ProcessEnv = { ...process.env, FAKE_CLAUDE_SCRIPT: script };
  if (defaultReview) env["FAKE_CLAUDE_DEFAULT_REVIEW"] = "1";
  else delete env["FAKE_CLAUDE_DEFAULT_REVIEW"];
  const r = spawnSync(process.execPath, [FAKE, "--model", model], { input: `# Role: ${role}\nbody\n`, cwd: dir, env, encoding: "utf8" });
  let out: unknown = null;
  try {
    out = (JSON.parse(r.stdout) as { structured_output?: unknown }).structured_output ?? null;
  } catch {
    out = null;
  }
  return { code: r.status, out, stderr: r.stderr };
}

const resp = (expectRole: string | undefined, tag: string) => ({ ...(expectRole ? { expectRole } : {}), ...(expectRole === "implement" ? { expectModel: "opus" } : {}), output: { tag } });

describe("fake-claude roles: a call takes the response of its role", () => {
  it("fake-claude roles: a call of role X skips an earlier response for another role", () => {
    writeFileSync(script, JSON.stringify([resp("implement", "impl"), resp("review", "rev")]));
    expect(call("review")).toMatchObject({ code: 0, out: { tag: "rev" } });
    expect(call("implement")).toMatchObject({ code: 0, out: { tag: "impl" } });
  });

  it("fake-claude roles: the same role takes its responses in order, each once", () => {
    writeFileSync(script, JSON.stringify([resp("review", "r1"), resp("review", "r2")]));
    expect(call("review").out).toEqual({ tag: "r1" });
    expect(call("review").out).toEqual({ tag: "r2" });
  });

  it("fake-claude roles: a response with no expectRole is taken in the old order", () => {
    writeFileSync(script, JSON.stringify([resp(undefined, "free"), resp("review", "rev")]));
    expect(call("review").out).toEqual({ tag: "free" });
    expect(call("review").out).toEqual({ tag: "rev" });
  });

  it("fake-claude roles: a review call with no review response left gets a passing review answer", () => {
    writeFileSync(script, JSON.stringify([resp("implement", "impl")]));
    expect(call("review")).toMatchObject({ code: 0, out: { spec: "pass", quality: "pass", verifyProves: true, findings: [] } });
    // the implement response stays for the implement call
    expect(call("implement").out).toEqual({ tag: "impl" });
  });

  it("fake-claude roles: without FAKE_CLAUDE_DEFAULT_REVIEW a review call with nothing left exits 2", () => {
    writeFileSync(script, "[]");
    expect(call("review", "opus", false).code).toBe(2);
  });

  it("fake-claude roles: a placeholder {} pads a re-written script: the counter passes it, so the next call takes the real response", () => {
    writeFileSync(script, JSON.stringify([resp("implement", "a")]));
    expect(call("implement").out).toEqual({ tag: "a" });
    // the second call finds nothing; the counter still moves on
    expect(call("implement").code).toBe(2);
    writeFileSync(script, JSON.stringify([resp("implement", "a"), {}, resp("implement", "b")]));
    expect(call("implement")).toMatchObject({ code: 0, out: { tag: "b" } });
  });

  it("fake-claude roles: a placeholder {} is taken only by the call whose counter is its index", () => {
    writeFileSync(script, JSON.stringify([{}, resp("review", "r")]));
    expect(call("review")).toMatchObject({ code: 0, out: null });
    expect(call("review").out).toEqual({ tag: "r" });
  });

  it("fake-claude roles: the fallback never takes a placeholder, so a missing response exits 2", () => {
    // counter at 1; responses 0 and 1 are used; only a placeholder is left, at index 2, not at the counter
    writeFileSync(script, JSON.stringify([resp("review", "a"), resp("review", "b"), {}]));
    writeFileSync(`${script}.idx`, "1");
    writeFileSync(`${script}.used`, "[0,1]");
    expect(call("implement").code).toBe(2);
  });

  it("fake-claude roles: a call of another role with nothing for it still fails as before", () => {
    writeFileSync(script, JSON.stringify([resp("review", "rev")]));
    expect(call("implement").code).toBe(9);
    writeFileSync(script, "[]");
    expect(call("plan").code).toBe(2);
  });
});

describe("fake-claude roles: quickRepo", () => {
  it("fake-claude roles: gates.json run.reviewSkip has every path and maxLines equal to smallReviewLines", () => {
    const r = quickRepo({ run: { smallReviewLines: 7 } });
    try {
      const gates = JSON.parse(readFileSync(join(r.dir, ".claude", "gates.json"), "utf8")) as { run: { smallReviewLines: number; reviewSkip: { paths: string[]; maxLines: number } } };
      expect(gates.run.reviewSkip.maxLines).toBe(7);
      expect(gates.run.reviewSkip.maxLines).toBe(gates.run.smallReviewLines);
      writeFileSync(join(r.dir, "README.md"), "# demo\nmore\n");
      const cfg = loadRunConfig(r.dir);
      expect(cfg.reviewSkip).toEqual({ paths: gates.run.reviewSkip.paths, maxLines: 7 });
      expect(reviewPlan(r.dir, "HEAD", cfg, 0, null).review).toBe(false);
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  });
});
