import { afterEach, describe, expect, it } from "vitest";
import { headSha } from "../../src/run/adapters/git/git.js";
import { taskDiff } from "../../src/roles/diff.js";
import { put } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { roleRepo } from "../runner/role-fixtures.js";

afterEach(cleanProjects);

describe("taskDiff: the cut of a new file", () => {
  it("a new file longer than the limit ends with a line that says it was cut", () => {
    const dir = roleRepo();
    put(dir, "big.md", "x".repeat(20_001));
    const diff = taskDiff(dir, headSha(dir));
    expect(diff).toContain("(cut at 20000 characters; read big.md for the rest)");
  });

  it("a new file of exactly the limit has no such line", () => {
    const dir = roleRepo();
    put(dir, "edge.md", "x".repeat(20_000));
    expect(taskDiff(dir, headSha(dir))).not.toContain("(cut at");
  });
});
