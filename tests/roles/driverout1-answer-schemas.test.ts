/** driverout1 task 5: the roles have their own answer schemas and parser; the schemas keep the bytes of 0.7.2. */
import { describe, expect, it } from "vitest";
import { runImports } from "../helpers/run-imports.js";

const schemas = () => import("../../src/roles/answer-schemas.js");
const parser = () => import("../../src/roles/answer-parse.js");

/** Taken once by hand from the driver's role-schemas.ts of 0.7.2; the order of the keys is part of the bytes. */
const IMPLEMENT = {
  type: "object",
  required: ["status", "report", "commit", "needsHumanDecision"],
  properties: {
    status: { enum: ["DONE", "BLOCKED", "TEST_CONFLICT"] },
    conflict: {
      type: "object",
      description: "Only with TEST_CONFLICT: the existing test or verify that contradicts a criterion.",
      required: ["test", "criterion", "reason"],
      properties: { test: { type: "string" }, criterion: { type: "string" }, reason: { type: "string" } },
    },
    testChanges: {
      type: "array",
      description: "Each change to an existing test that the task's text or criterion orders: the test and the reason.",
      items: {
        type: "object",
        required: ["test", "reason"],
        properties: { test: { type: "string" }, reason: { type: "string" } },
      },
    },
    report: { type: "string" },
    commit: {
      type: "object",
      required: ["type", "subject"],
      properties: { type: { enum: ["feat", "fix", "refactor", "test", "docs", "chore", "perf"] }, subject: { type: "string", minLength: 1 } },
    },
    needsHumanDecision: { type: "array", items: { type: "string" } },
  },
};

const REVIEW = {
  type: "object",
  required: ["spec", "quality", "verifyProves", "findings"],
  properties: {
    spec: { enum: ["pass", "fail", "unclear"] },
    quality: { enum: ["pass", "fail"] },
    verifyProves: { type: "boolean" },
    findings: {
      type: "array",
      items: {
        type: "object",
        required: ["severity", "text"],
        properties: {
          severity: { enum: ["critical", "warning", "suggestion"] },
          text: { type: "string" },
          file: { type: "string" },
          line: { type: "number" },
        },
      },
    },
  },
};

describe("driverout1: the roles' own answer schemas and parser", () => {
  it("driverout1 AC-3: src/roles imports nothing from src/run", () => {
    expect(runImports(["src/roles"])).toEqual([]);
  });

  it("driverout1 AC-5: the schemas of implement and review are those of 0.7.2", async () => {
    const { roleSchemas } = await schemas();
    expect(JSON.stringify(roleSchemas)).toBe(JSON.stringify({ implement: IMPLEMENT, review: REVIEW }));
  });

  it("driverout1 AC-5: an answer with an unknown status or severity is refused as before", async () => {
    const { validateOutput } = await schemas();
    const { parseImplement, parseReview } = await parser();
    const impl = { status: "MAYBE", report: "r", commit: { type: "fix", subject: "s" }, needsHumanDecision: [] };
    const review = { spec: "pass", quality: "pass", verifyProves: true, findings: [{ severity: "bad", text: "t" }] };
    const status = "status must be DONE, BLOCKED or TEST_CONFLICT";
    const findings = "findings must be {severity, text, file?, line?}[]";
    expect([validateOutput("implement", impl), parseImplement(impl)]).toEqual([status, status]);
    expect([validateOutput("review", review), parseReview(review)]).toEqual([findings, findings]);
  });
});
