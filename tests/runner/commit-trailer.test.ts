import { rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { git, play, repo, writes } from "./cycle-fixtures.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const fresh = (): string => {
  const dir = repo();
  dirs.push(dir);
  return dir;
};

const trailer = (dir: string): string => git(dir, "log", "-1", "--format=%(trailers:key=Run,valueonly)").trim();

describe("the commit of the runner names its run", () => {
  it("a done run keeps the header and ends the message with the trailer Run", async () => {
    const dir = fresh();
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
    expect(git(dir, "log", "-1", "--format=%s")).toBe("feat(task): add the work");
    expect(trailer(dir)).toBe("t1");
    const lines = git(dir, "log", "-1", "--format=%B").split("\n");
    expect(lines.at(-1)).toBe("Run: t1");
    expect(lines.at(-2)).toBe("");
  });

  it("a role that gave its own commit text gets the same trailer", async () => {
    const dir = fresh();
    const { answer } = await play(dir, { implementer: [writes(dir, "good\n", { kind: "ok", commit: { type: "fix", subject: "mend the work" } })] });
    expect(answer.kind).toBe("done");
    expect(git(dir, "log", "-1", "--format=%s")).toBe("fix(task): mend the work");
    expect(trailer(dir)).toBe("t1");
  });
});
