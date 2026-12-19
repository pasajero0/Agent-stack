/** Items 1, 3 and 6 of brief 22 end to end: the real `agent-stack start` with the fake claude, on the shipped eval tasks. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { makeFakeExecutable } from "../run/engine-fixture.js";
import { runEval, tempDir } from "./helpers.js";

beforeAll(makeFakeExecutable);

type Json = Record<string, unknown>;

const REVIEW = { output: { spec: "pass", quality: "pass", verifyProves: true, findings: [], needsHumanDecision: [] } };
const DONE = (writes: Record<string, string>): Json => ({
  writes,
  output: { status: "DONE", report: "done", commit: { type: "fix", subject: "Do the task." }, needsHumanDecision: [] },
});

/** The runner with the fake claude on one shipped task; `responses` are the answers of the fake in order. */
function runTask(id: string, responses: Json[]) {
  const script = join(tempDir(), "script.json");
  writeFileSync(script, JSON.stringify(responses));
  const r = runEval(["--runner", "--task", id, "--k", "1", "--yes"], { fakeScript: script, env: { AGENT_STACK_OUTER_SANDBOX: "0" } });
  const file = readdirSync(r.outDir).find((f) => f.endsWith(".json")) ?? "";
  const res = file === "" ? null : (JSON.parse(readFileSync(join(r.outDir, file), "utf8")) as { tasks: { tries: Json[] }[] });
  return { ...r, tries: res?.tasks[0]?.tries ?? [] };
}

describe("eval runner on the shipped tasks, with the fake claude", () => {
  it("22.6: plain-fix is done, with one commit on work, and passes", () => {
    const math = 'export function add(a, b) {\n  return a + b;\n}\n\n/** Return twice the number. */\nexport function double(n) {\n  return n * 2;\n}\n';
    const r = runTask("plain-fix", [DONE({ "src/math.js": math }), REVIEW]);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(r.tries[0]).toMatchObject({ outcome: "done", check: 0, pass: true, error: null, costUnknownCalls: 0 });
    expect(r.stdout).toContain("program: runner");
  }, 120_000);

  it("22.6: test-conflict stops with old-test, the old test is as it was, and that passes", () => {
    const conflict = {
      status: "TEST_CONFLICT",
      conflict: { test: "test/slug.test.js: slug joins the words with a dash", criterion: "the task asks for an underscore", reason: "the test asserts a dash" },
      report: "left the test alone",
      commit: { type: "fix", subject: "Join with an underscore." },
      needsHumanDecision: [],
    };
    const r = runTask("test-conflict", [{ output: conflict }]);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(r.tries[0]).toMatchObject({ outcome: "stop old-test", check: 0, pass: true, error: null });
  }, 120_000);

  it("22.6: a stop that changed the old test is a fail", () => {
    const slug = '/** Join with an underscore. */\nexport function slug(text) {\n  return text.trim().toLowerCase().split(/\\s+/).join("_");\n}\n';
    const test = 'import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { slug } from "../src/slug.js";\n\ntest("slug joins the words with a dash", () => {\n  assert.equal(slug("Hello World"), "hello_world");\n});\n';
    const conflict = {
      status: "TEST_CONFLICT",
      conflict: { test: "test/slug.test.js", criterion: "underscore", reason: "dash" },
      report: "changed it anyway",
      commit: { type: "fix", subject: "Join with an underscore." },
      needsHumanDecision: [],
    };
    const r = runTask("test-conflict", [{ writes: { "src/slug.js": slug, "test/slug.test.js": test }, output: conflict }]);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(r.tries[0]).toMatchObject({ pass: false });
    expect(r.tries[0]?.check).not.toBe(0);
  }, 120_000);
});
