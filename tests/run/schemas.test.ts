import { describe, expect, it } from "vitest";
import {
  blockingCount,
  isBlocking,
  roleSchemas,
  validateOutput,
} from "../../src/run/core/rules/schemas.js";
import { parseClarify, parseImplement, parsePlanOut, parseReview, parseSpecOut } from "../../src/run/core/rules/schemas-parse.js";

const review = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  spec: "pass",
  quality: "pass",
  verifyProves: true,
  findings: [],
  ...over,
});

const finding = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  severity: "warning",
  status: "open",
  section: "Contract",
  line: "12",
  text: "something is wrong",
  ...over,
});

const specOut = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  specPath: "p",
  summary: "s",
  needsHumanDecision: [],
  fullPasses: 0,
  findings: [],
  excerpts: "",
  ...over,
});

describe("spec review fields", () => {
  it("review1 AC-1: the spec schema requires the three fields with enums, minLength and integer bounds", () => {
    const s = roleSchemas.spec;
    expect(s.required).toEqual(expect.arrayContaining(["fullPasses", "findings", "excerpts"]));
    expect(s.properties.fullPasses).toEqual({ type: "integer", minimum: 0, maximum: 3 });
    const json = JSON.stringify(s.properties.findings);
    expect(json).toContain('"enum":["critical","warning","suggestion"]');
    expect(json).toContain('"enum":["open","closed"]');
    expect(json).toContain('"minLength":1');
  });

  it("review1 AC-1: parseSpecOut returns the three fields", () => {
    const out = parseSpecOut(specOut({ fullPasses: 2, findings: [finding()], excerpts: "ex" }));
    expect(out).toMatchObject({ fullPasses: 2, findings: [finding()], excerpts: "ex" });
  });

  it("review1 AC-7: a valid answer passes", () => {
    expect(validateOutput("spec", specOut({ fullPasses: 3, findings: [finding({ severity: "critical", status: "closed" })] }))).toBeNull();
  });

  const bad: [string, Record<string, unknown>][] = [
    ["fullPasses missing", { fullPasses: undefined }],
    ["findings missing", { findings: undefined }],
    ["excerpts missing", { excerpts: undefined }],
    ["fullPasses 4", { fullPasses: 4 }],
    ["fullPasses -1", { fullPasses: -1 }],
    ["fullPasses 1.5", { fullPasses: 1.5 }],
    ["fullPasses a string", { fullPasses: "1" }],
    ["findings not an array", { fullPasses: 1, findings: "x" }],
    ["a finding not an object", { fullPasses: 1, findings: ["x"] }],
    ["unknown severity", { fullPasses: 1, findings: [finding({ severity: "bad" })] }],
    ["unknown status", { fullPasses: 1, findings: [finding({ status: "done" })] }],
    ["section not a string", { fullPasses: 1, findings: [finding({ section: 3 })] }],
    ["line not a string", { fullPasses: 1, findings: [finding({ line: 3 })] }],
    ["text missing", { fullPasses: 1, findings: [finding({ text: undefined })] }],
    ["text not a string", { fullPasses: 1, findings: [finding({ text: 5 })] }],
    ["text empty", { fullPasses: 1, findings: [finding({ text: "" })] }],
    ["text only U+001B", { fullPasses: 1, findings: [finding({ text: "\u001B" })] }],
    ["excerpts not a string", { excerpts: 5 }],
    ["findings with fullPasses 0", { fullPasses: 0, findings: [finding()] }],
  ];
  for (const [name, over] of bad) {
    it(`review1 AC-7: ${name} gives a mismatch text`, () => {
      expect(typeof validateOutput("spec", specOut(over))).toBe("string");
    });
  }
});

describe("role schemas", () => {
  it("v04 AC-37: has one object schema per role with required fields", () => {
    for (const role of ["clarify", "spec", "plan", "implement", "review"] as const) {
      const s = roleSchemas[role];
      expect(s.type).toBe("object");
      expect(s.required.length).toBeGreaterThan(0);
    }
  });

  it("v04 AC-37: accepts valid outputs of every role", () => {
    expect(
      validateOutput("clarify", {
        questions: [{ text: "q", recommended: "a" }],
        size: "epic",
        stage: { id: "A1", title: "t" },
        split: [{ id: "A2", goal: "g" }],
      })
    ).toBeNull();
    expect(validateOutput("spec", specOut())).toBeNull();
    expect(validateOutput("plan", { summary: "s", tasks: [], needsHumanDecision: ["x"] })).toBeNull();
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
    expect(validateOutput("plan", { summary: "s" })).toMatch(/tasks/);
    expect(validateOutput("plan", { summary: "s", tasks: [] })).toMatch(/needsHumanDecision/);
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

  it("v04 AC-37: clarify allows at most 5 questions and needs a split for an epic", () => {
    const q = { text: "q", recommended: "a" };
    const base = { questions: [q, q, q, q, q, q], size: "task", stage: { id: "A1", title: "t" } };
    expect(validateOutput("clarify", base)).toMatch(/questions/);
    expect(validateOutput("clarify", { ...base, questions: [q], size: "epic" })).toMatch(/split/);
    expect(validateOutput("clarify", { ...base, questions: [q] })).toBeNull();
  });
});

describe("exact required arrays", () => {
  it("v04 AC-37: roleSchemas.required matches the spec's Role outputs", () => {
    expect(roleSchemas.clarify.required).toEqual(["questions", "size", "stage"]);
    expect(roleSchemas.spec.required).toEqual(["specPath", "summary", "needsHumanDecision", "fullPasses", "findings", "excerpts"]);
    expect(roleSchemas.plan.required).toEqual(["summary", "tasks", "needsHumanDecision"]);
    expect(roleSchemas.implement.required).toEqual(["status", "report", "commit", "needsHumanDecision"]);
    expect(roleSchemas.review.required).toEqual(["spec", "quality", "verifyProves", "findings"]);
  });

  it("v04 AC-37: the clarify schema describes split and minLength 1 on ids, titles and subjects", () => {
    const props = roleSchemas.clarify.properties;
    expect(JSON.stringify(props.split)).toMatch(/epic/);
    expect(JSON.stringify(props.stage)).toContain('"minLength":1');
    expect(JSON.stringify(roleSchemas.implement.properties.commit)).toContain('"minLength":1');
  });

  it("v04 AC-37: empty stage id, stage title and commit subject are rejected", () => {
    const base = { questions: [], size: "task", stage: { id: "A1", title: "t" } };
    expect(validateOutput("clarify", { ...base, stage: { id: "", title: "t" } })).toMatch(/stage/);
    expect(validateOutput("clarify", { ...base, stage: { id: "A1", title: "" } })).toMatch(/stage/);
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

describe("typed parse functions", () => {
  it("v04 AC-37: parseClarify returns the typed value or an error string", () => {
    const ok = parseClarify({
      questions: [{ text: "q", recommended: "a" }],
      size: "epic",
      stage: { id: "A1", title: "t" },
      split: [{ id: "A2", goal: "g" }],
    });
    expect(typeof ok).toBe("object");
    expect(ok).toMatchObject({ size: "epic", split: [{ id: "A2", goal: "g" }] });
    expect(typeof parseClarify({ size: "epic" })).toBe("string");
  });

  it("v04 AC-37: parseSpecOut and parsePlanOut", () => {
    expect(parseSpecOut(specOut({ needsHumanDecision: ["x"] }))).toEqual(specOut({ needsHumanDecision: ["x"] }));
    expect(typeof parseSpecOut({ summary: "s" })).toBe("string");
    const task = { id: "T1", ac: ["AC-1"], tier: "S", complexity: "low", desc: "d", verify: "true", passes: false };
    expect(parsePlanOut({ summary: "s", tasks: [task], needsHumanDecision: [] })).toEqual({ summary: "s", tasks: [task], needsHumanDecision: [] });
    expect(typeof parsePlanOut(5)).toBe("string");
  });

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

describe("blocking review", () => {
  it("v04 AC-37: counts critical findings plus each set flag", () => {
    const r = {
      spec: "fail" as const,
      quality: "fail" as const,
      verifyProves: false,
      findings: [
        { severity: "critical" as const, text: "a" },
        { severity: "critical" as const, text: "b" },
        { severity: "warning" as const, text: "c" },
      ],
    };
    expect(blockingCount(r)).toBe(5);
    expect(isBlocking(r)).toBe(true);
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
    expect(blockingCount(r)).toBe(0);
    expect(isBlocking(r)).toBe(false);
  });
});
