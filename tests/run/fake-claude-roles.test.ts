import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE, quickRepo } from "./engine-fixture.js";
import { reviewPlan } from "../../src/run/engine/cycle/review-rule.js";
import { loadRunConfig } from "../../src/run/config.js";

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

describe("Q1 fake-claude: a call takes the response of its role", () => {
  it("Q1 AC-1: a call of role X skips an earlier response for another role", () => {
    writeFileSync(script, JSON.stringify([resp("implement", "impl"), resp("review", "rev")]));
    expect(call("review")).toMatchObject({ code: 0, out: { tag: "rev" } });
    expect(call("implement")).toMatchObject({ code: 0, out: { tag: "impl" } });
  });

  it("Q1 AC-2: the same role takes its responses in order, each once", () => {
    writeFileSync(script, JSON.stringify([resp("review", "r1"), resp("review", "r2")]));
    expect(call("review").out).toEqual({ tag: "r1" });
    expect(call("review").out).toEqual({ tag: "r2" });
  });

  it("Q1 AC-3: a response with no expectRole is taken in the old order", () => {
    writeFileSync(script, JSON.stringify([resp(undefined, "free"), resp("review", "rev")]));
    expect(call("review").out).toEqual({ tag: "free" });
    expect(call("review").out).toEqual({ tag: "rev" });
  });

  it("Q1 AC-4: a review call with no review response left gets a passing review answer", () => {
    writeFileSync(script, JSON.stringify([resp("implement", "impl")]));
    expect(call("review")).toMatchObject({ code: 0, out: { spec: "pass", quality: "pass", verifyProves: true, findings: [] } });
    // the implement response stays for the implement call
    expect(call("implement").out).toEqual({ tag: "impl" });
  });

  it("Q1 AC-7: without FAKE_CLAUDE_DEFAULT_REVIEW a review call with nothing left exits 2", () => {
    writeFileSync(script, "[]");
    expect(call("review", "opus", false).code).toBe(2);
  });

  it("Q1 AC-8: a placeholder {} pads a re-written script: the counter passes it, so the next call takes the real response", () => {
    writeFileSync(script, JSON.stringify([resp("implement", "a")]));
    expect(call("implement").out).toEqual({ tag: "a" });
    // the second call finds nothing; the counter still moves on
    expect(call("implement").code).toBe(2);
    writeFileSync(script, JSON.stringify([resp("implement", "a"), {}, resp("implement", "b")]));
    expect(call("implement")).toMatchObject({ code: 0, out: { tag: "b" } });
  });

  it("Q1 AC-9: a placeholder {} is taken only by the call whose counter is its index", () => {
    writeFileSync(script, JSON.stringify([{}, resp("review", "r")]));
    expect(call("review")).toMatchObject({ code: 0, out: null });
    expect(call("review").out).toEqual({ tag: "r" });
  });

  it("Q1 AC-5: a call of another role with nothing for it still fails as before", () => {
    writeFileSync(script, JSON.stringify([resp("review", "rev")]));
    expect(call("implement").code).toBe(9);
    writeFileSync(script, "[]");
    expect(call("plan").code).toBe(2);
  });
});

describe("Q1 quickRepo", () => {
  it("Q1 AC-6: gates.json run.reviewSkip has every path and maxLines equal to quickReviewLines", () => {
    const r = quickRepo({ run: { quickReviewLines: 7 } });
    try {
      const gates = JSON.parse(readFileSync(join(r.dir, ".claude", "gates.json"), "utf8")) as { run: { quickReviewLines: number; reviewSkip: { paths: string[]; maxLines: number } } };
      expect(gates.run.reviewSkip.maxLines).toBe(7);
      expect(gates.run.reviewSkip.maxLines).toBe(gates.run.quickReviewLines);
      writeFileSync(join(r.dir, "README.md"), "# demo\nmore\n");
      const cfg = loadRunConfig(r.dir);
      expect(cfg.reviewSkip).toEqual({ paths: gates.run.reviewSkip.paths, maxLines: 7 });
      expect(reviewPlan(r.dir, "HEAD", cfg, 0, null).review).toBe(false);
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  });
});
