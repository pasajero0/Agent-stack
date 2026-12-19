/** story1 AC-5 and AC-6: what the prompt of a reader says about a story: the commands left to the end, and where the diff starts. */
import { afterEach, describe, expect, it } from "vitest";
import { readerPrompt } from "../../src/roles/prompt.js";
import { cleanProjects } from "../runner/fixtures.js";
import { asRole, request, roleRepo } from "../runner/role-fixtures.js";

afterEach(cleanProjects);

const READER = asRole({ agent: "claude-code", model: "opus", writes: [] });
const OLD = "Diff (the work since the start of the task):";

function prompt(over: Parameters<typeof request>[3]): string {
  const dir = roleRepo();
  return readerPrompt({ dir, request: request(dir, "code-reviewer", READER, over), retry: [], diff: "THE-DIFF", report: "r" });
}

describe("story1 AC-5: the reader is told what waits for the end", () => {
  it("story1 AC-5: the prompt names the commands that this workflow leaves to the end of the story", () => {
    expect(prompt({ leftToEnd: ["test", "lint"] })).toContain("Left to the end of the story, not run in this task: test, lint");
  });

  it("story1 AC-5: with no such command the prompt has no such line and is byte for byte the old one", () => {
    const plain = prompt({});
    expect(prompt({ leftToEnd: [] })).toBe(plain);
    expect(plain).not.toContain("Left to the end");
    expect(plain).toContain(OLD);
  });
});

describe("story1 AC-6: the label of the diff", () => {
  it("story1 AC-6: a diff from a review base does not say it starts at the start of the task", () => {
    const text = prompt({ fromReviewBase: true });
    expect(text).not.toContain(OLD);
    expect(text).toContain("Diff (the work since the review base");
    expect(text).toContain("THE-DIFF");
  });
});
