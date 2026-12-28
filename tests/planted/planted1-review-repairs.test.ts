import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import * as gitAdapter from "../../src/adapters/git/git.js";
import { baseProblems, readBase } from "../../src/planted/bases.js";
import type { BaseInput } from "../../src/planted/types.js";

vi.mock("../../src/adapters/git/git.js", async (original) => {
  const real = await original<typeof import("../../src/adapters/git/git.js")>();
  return { ...real, git: vi.fn(real.git) };
});

const roots: string[] = [];
afterEach(() => {
  vi.mocked(gitAdapter.git).mockClear();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const ROOT = join(import.meta.dirname, "..", "..");

describe("planted1 review repairs: the bases call git of the adapter", () => {
  it("baseProblems asks git of src/adapters/git/git.ts, and a failed git still counts as a problem", () => {
    const repo = mkdtempSync(join(tmpdir(), "planted1-bases-"));
    roots.push(repo);
    const problems = baseProblems([], "bases", repo);
    expect(problems).toEqual(["the planted.bases folder is not ignored by git"]);
    const calls = vi.mocked(gitAdapter.git).mock.calls;
    expect(calls.some(([cwd, args]) => cwd === repo && args[0] === "check-ignore")).toBe(true);
  });

  it("readBase returns a BaseInput of src/planted/types.ts", () => {
    const dir = mkdtempSync(join(tmpdir(), "planted1-base-file-"));
    roots.push(dir);
    const file: BaseInput = { id: "b1", commit: "abc1234", task: "T", verify: "V", report: "R" };
    writeFileSync(join(dir, "b1.json"), JSON.stringify(file));
    expectTypeOf(readBase).returns.toEqualTypeOf<BaseInput | undefined>();
    expect(readBase(dir, "b1")).toEqual(file);
  });
});

describe("planted1 review repairs: the schema of planted.prepare", () => {
  it("the description says the command runs once in the temp copy, before the clean checks", () => {
    const schema = JSON.parse(readFileSync(join(ROOT, "templates", "claude", "gates.schema.json"), "utf8")) as {
      properties: { planted: { properties: { prepare: { description: string; default: unknown } } } };
    };
    const prepare = schema.properties.planted.properties.prepare;
    expect(prepare.description).toBe("A command run once in the temp copy, before the clean checks. Empty: nothing runs.");
    expect(prepare.default).toBe("");
  });
});
