/** Parsing of the answers of implement and review, the blocking rule and the conflict text; copies of the driver's cases (driverout1 task 5). */
import { describe, expect, it } from "vitest";
import { conflictText, isBlocking, parseImplement, parseReview } from "../../src/roles/answer-parse.js";
import { roleSchemas } from "../../src/roles/answer-schemas.js";
import { interpret } from "../../src/roles/answer.js";

const review = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  spec: "pass",
  quality: "pass",
  verifyProves: true,
  findings: [],
  ...over,
});

describe("typed parse functions", () => {
  it("v04 AC-37: parseImplement and parseReview", () => {
    const impl = { status: "BLOCKED", report: "r", commit: { type: "fix", subject: "s" }, needsHumanDecision: [] };
    expect(parseImplement(impl)).toEqual(impl);
    expect(typeof parseImplement({ ...impl, commit: { type: "fix", subject: "" } })).toBe("string");
    const rev = parseReview(review({ findings: [{ severity: "critical", text: "t", file: "f", line: 2 }] }));
    expect(rev).toEqual({
      spec: "pass",
      quality: "pass",
      verifyProves: true,
      findings: [{ severity: "critical", text: "t", file: "f", line: 2 }],
    });
    expect(typeof parseReview(review({ quality: "meh" }))).toBe("string");
  });

  it("v04 AC-64: TEST_CONFLICT carries its conflict; without it, or with another status, it is a mismatch", () => {
    const base = { report: "r", commit: { type: "fix", subject: "s" }, needsHumanDecision: [] };
    const conflict = { test: "a.test.ts:greets", criterion: "AC-2", reason: "the test wants Hi, AC-2 says Hello" };
    expect(parseImplement({ ...base, status: "TEST_CONFLICT", conflict })).toEqual({ ...base, status: "TEST_CONFLICT", conflict });
    expect(parseImplement({ ...base, status: "TEST_CONFLICT" })).toMatch(/conflict/);
    expect(parseImplement({ ...base, status: "TEST_CONFLICT", conflict: { test: "a", criterion: "AC-2" } })).toMatch(/conflict/);
    expect(parseImplement({ ...base, status: "TEST_CONFLICT", conflict: { ...conflict, reason: " " } })).toMatch(/conflict/);
    expect(parseImplement({ ...base, status: "DONE", conflict })).toMatch(/conflict/);
    expect(roleSchemas.implement.properties.status).toEqual({ enum: ["DONE", "BLOCKED", "TEST_CONFLICT"] });
    expect(roleSchemas.implement.properties).toHaveProperty("conflict");
  });
});

describe("Q1: the implement output schema", () => {
  const base = { status: "DONE", report: "r", commit: { type: "fix", subject: "s" }, needsHumanDecision: [] };
  it("Q1: testChanges is optional and parsed as {test, reason}", () => {
    expect(parseImplement(base)).toEqual(base);
    expect(parseImplement({ ...base, testChanges: [{ test: "a:b", reason: "why" }] })).toMatchObject({ testChanges: [{ test: "a:b", reason: "why" }] });
  });
  it("Q1: a listed change without its reason is a schema mismatch", () => {
    expect(typeof parseImplement({ ...base, testChanges: [{ test: "a:b", reason: "" }] })).toBe("string");
  });
});

describe("blocking review", () => {
  it("v04 AC-37: a critical finding and each set flag block", () => {
    const clean = { spec: "pass" as const, quality: "pass" as const, verifyProves: true, findings: [] };
    expect(isBlocking(clean)).toBe(false);
    expect(isBlocking({ ...clean, findings: [{ severity: "critical", text: "a" }] })).toBe(true);
    expect(isBlocking({ ...clean, spec: "fail" })).toBe(true);
    expect(isBlocking({ ...clean, quality: "fail" })).toBe(true);
    expect(isBlocking({ ...clean, verifyProves: false })).toBe(true);
  });

  it("v04 AC-37: unclear, warnings and suggestions do not block", () => {
    const r = {
      spec: "unclear" as const,
      quality: "pass" as const,
      verifyProves: true,
      findings: [
        { severity: "warning" as const, text: "w" },
        { severity: "suggestion" as const, text: "s" },
      ],
    };
    expect(isBlocking(r)).toBe(false);
  });

  it("driverout1 AC-5: with no criteria, a verify that does not prove does not block", () => {
    const r = { spec: "pass" as const, quality: "pass" as const, verifyProves: false, findings: [] };
    expect(isBlocking(r, false)).toBe(false);
  });

  it("driverout1 AC-5: an unclear verdict on the spec is a note of the review", () => {
    const said = interpret(false, review({ spec: "unclear" }), true);
    expect(said).toMatchObject({ answer: { kind: "ok" }, warnings: [expect.stringContaining("unclear")] });
  });
});

describe("conflict text", () => {
  it("v04 AC-64: the conflict text quotes the criterion it names, found by its id at the line start", () => {
    const criteria = ["- **AC-1:** see AC-2: below", "- **AC-2:** greet with Hello", "- **AC-21:** other"];
    const t = conflictText({ test: "a.test.ts:greets", criterion: "AC-2", reason: "wants Hi" }, criteria);
    expect(t).toContain("Test: a.test.ts:greets");
    expect(t).toContain("- **AC-2:** greet with Hello");
    expect(t).not.toContain("see AC-2: below");
    expect(t).not.toContain("AC-21");
    expect(t).toContain("Reason: wants Hi");
    expect(conflictText({ test: "t", criterion: "the README says fixed", reason: "r" }, [])).toContain("Criterion: the README says fixed");
  });
});
