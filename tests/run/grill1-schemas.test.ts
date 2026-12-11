import { describe, expect, it } from "vitest";
import { roleSchemas, validateOutput } from "../../src/run/core/rules/schemas.js";
import { parseClarify } from "../../src/run/core/rules/schemas-parse.js";

const q = (n = 1) => Array.from({ length: n }, (_, i) => ({ text: `t${i}`, recommended: `r${i}` }));
const clarify = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  questions: [],
  size: "task",
  stage: { id: "A0", title: "T" },
  ...over,
});

const MINOR_MSG = "minor must be at most 10 of {text, recommended}, both non-empty";

describe("grill1 clarify schemas", () => {
  it("grill1 AC-3: accepts 0-5 questions and 0-10 minor", () => {
    expect(validateOutput("clarify", clarify({ questions: q(5), minor: q(10) }))).toBeNull();
    expect(validateOutput("clarify", clarify({ questions: q(0), minor: q(0) }))).toBeNull();
    expect(validateOutput("clarify", clarify())).toBeNull();
  });

  it("grill1 AC-3: parseClarify returns minor ([] when missing) and bigger when not empty", () => {
    const a = parseClarify(clarify());
    expect(a).toMatchObject({ minor: [] });
    expect(typeof a === "object" && "bigger" in a).toBe(false);
    const b = parseClarify(clarify({ minor: q(2), bigger: "more work" }));
    expect(b).toMatchObject({ minor: q(2), bigger: "more work" });
    const c = parseClarify(clarify({ bigger: " \n " }));
    expect(typeof c === "object" && "bigger" in c).toBe(false);
  });

  it("grill1 AC-3: JSON schema has maxItems, minLength and descriptions", () => {
    type Prop = { maxItems?: number; description?: string; items: { properties: Record<string, { minLength?: number }> } };
    const p = roleSchemas.clarify.properties as Record<"questions" | "minor" | "bigger", Prop>;
    expect(p.questions.maxItems).toBe(5);
    expect(p.minor.maxItems).toBe(10);
    expect(p.minor.items.properties.text.minLength).toBe(1);
    expect(p.minor.items.properties.recommended.minLength).toBe(1);
    expect(p.minor.description).toBe(
      "Minor questions, each with a recommended answer that holds unless the human changes it. At most 10.",
    );
    expect(p.bigger.description).toBe(
      "Only when you found more than 10 minor questions: one line that says the work is probably bigger than stated, and why.",
    );
    expect(roleSchemas.clarify.required).not.toContain("minor");
    expect(roleSchemas.clarify.required).not.toContain("bigger");
  });

  it("grill1 AC-12: refuses bad questions, minor and bigger with the Contract's message", () => {
    expect(validateOutput("clarify", clarify({ questions: q(6) }))).toBe(
      "questions must be at most 5 of {text, recommended}",
    );
    const bad: unknown[] = [
      q(11),
      null,
      "x",
      [{ text: "a" }],
      [{ text: "a", recommended: 1 }],
      [{ text: "", recommended: "r" }],
      [{ text: "a", recommended: "  " }],
      ["x"],
    ];
    for (const minor of bad) expect(validateOutput("clarify", clarify({ minor }))).toBe(MINOR_MSG);
    expect(validateOutput("clarify", clarify({ bigger: 3 }))).toBe("bigger must be a string");
    expect(typeof parseClarify(clarify({ minor: q(11) }))).toBe("string");
  });

  it("grill1 AC-12: checks questions, then minor, then bigger, then size", () => {
    expect(validateOutput("clarify", clarify({ questions: q(6), minor: null, bigger: 1, size: "x" }))).toBe(
      "questions must be at most 5 of {text, recommended}",
    );
    expect(validateOutput("clarify", clarify({ minor: null, bigger: 1, size: "x" }))).toBe(MINOR_MSG);
    expect(validateOutput("clarify", clarify({ bigger: 1, size: "x" }))).toBe("bigger must be a string");
    expect(validateOutput("clarify", clarify({ size: "x" }))).toBe("size must be task, story or epic");
  });

  it("grill1 AC-15: parseClarify makes minor text, recommended and bigger one line", () => {
    const r = parseClarify(
      clarify({ minor: [{ text: " a\n\nb\t c ", recommended: "x\r\ny  z" }], bigger: "big\n  note " }),
    );
    expect(r).toMatchObject({
      minor: [{ text: "a b c", recommended: "x y z" }],
      bigger: "big note",
    });
  });
});
