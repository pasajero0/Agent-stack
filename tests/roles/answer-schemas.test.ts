/** The schemas and the validation of the answers of implement and review; copies of the driver's cases (driverout1 task 5). */
import { describe, expect, it } from "vitest";
import { roleSchemas, validateOutput } from "../../src/roles/answer-schemas.js";

const review = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  spec: "pass",
  quality: "pass",
  verifyProves: true,
  findings: [],
  ...over,
});

describe("role schemas", () => {
  it("v04 AC-37: has one object schema per role with required fields", () => {
    for (const role of ["implement", "review"] as const) {
      const s = roleSchemas[role];
      expect(s.type).toBe("object");
      expect(s.required.length).toBeGreaterThan(0);
    }
  });

  it("v04 AC-37: accepts valid outputs of every role", () => {
    expect(
      validateOutput("implement", {
        status: "DONE",
        report: "r",
        commit: { type: "feat", subject: "s" },
        needsHumanDecision: [],
      })
    ).toBeNull();
    expect(validateOutput("review", review({ findings: [{ severity: "warning", text: "t", line: 3 }] }))).toBeNull();
  });

  it("v04 AC-37: names the problem for a mismatch", () => {
    expect(validateOutput("review", null)).toMatch(/object/);
    expect(validateOutput("review", review({ spec: "maybe" }))).toMatch(/spec/);
    expect(validateOutput("review", review({ verifyProves: "yes" }))).toMatch(/verifyProves/);
    expect(validateOutput("review", review({ findings: [{ severity: "bad", text: "t" }] }))).toMatch(/findings/);
    expect(validateOutput("implement", { status: "DONE", report: "r", needsHumanDecision: [] })).toMatch(/commit/);
    expect(
      validateOutput("implement", {
        status: "DONE",
        report: "r",
        commit: { type: "wip", subject: "s" },
        needsHumanDecision: [],
      })
    ).toMatch(/commit/);
  });
});

describe("types of optional and listed fields", () => {
  it("driverout1 AC-5: needsHumanDecision that is not a list of strings is rejected", () => {
    const impl = { status: "DONE", report: "r", commit: { type: "feat", subject: "s" } };
    for (const needsHumanDecision of ["ask", [1]]) {
      expect(validateOutput("implement", { ...impl, needsHumanDecision })).toMatch(/needsHumanDecision/);
    }
  });

  it("driverout1 AC-5: a finding whose line is not a number is rejected", () => {
    expect(validateOutput("review", review({ findings: [{ severity: "warning", text: "t", line: "3" }] }))).toMatch(/findings/);
  });
});

describe("exact required arrays", () => {
  it("v04 AC-37: roleSchemas.required matches the spec's Role outputs", () => {
    expect(roleSchemas.implement.required).toEqual(["status", "report", "commit", "needsHumanDecision"]);
    expect(roleSchemas.review.required).toEqual(["spec", "quality", "verifyProves", "findings"]);
  });

  it("v04 AC-37: an empty commit subject is rejected", () => {
    expect(JSON.stringify(roleSchemas.implement.properties.commit)).toContain('"minLength":1');
    expect(
      validateOutput("implement", {
        status: "DONE",
        report: "r",
        commit: { type: "feat", subject: "" },
        needsHumanDecision: [],
      })
    ).toMatch(/commit/);
  });
});
