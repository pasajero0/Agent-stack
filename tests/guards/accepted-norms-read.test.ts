/** Fix round of brief 20: a broken measure that was not read is never accepted; the health script runs only when nothing else refuses. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseBroken } from "../../src/guards/accepted-norms.js";
import { workflows, put, repo, writes } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { launch, resume } from "../runner/resume-fixtures.js";
import { BROKEN_LINES, fakeHealth } from "../runner/resume-more-fixtures.js";

afterEach(cleanProjects);

const STEPS = [{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"] }, { step: "commit" }];
const NORMS = ".agents/accepted/norms.json";
const row = "  maxFileLines       450    limit 300    BROKEN  src/big.ts";

/** A run that stopped with `norms` on the output `lines`. */
async function normsStop(lines: string[], make = true): Promise<string> {
  const dir = repo({ workflows: workflows(STEPS) });
  fakeHealth(dir, lines, 1, make);
  const { answer } = await launch(dir, { implementer: [writes(dir)] });
  expect(answer.kind === "stop" && answer.name).toBe("norms");
  return dir;
}

describe("W8: every name of the runner `SLO broken:` needs a measure that was read", () => {
  const ghost = [row, "  over limit: src/big.ts base 280 now 450 limit 300 broken", "SLO broken: maxFileLines ghostMeasure — fix"];

  it("a name with no measure is unread", () => {
    const read = parseBroken(["health", ...ghost].join("\n"), "/nowhere");
    expect(read.unread).toContain("ghostMeasure");
  });

  it("the norms step stops, and the stop names the unread measure", async () => {
    const dir = await normsStop(["health vs main", ...ghost]);
    expect(existsSync(join(dir, NORMS))).toBe(false);
    const r = await resume(dir, {}, { acceptNorm: "one table" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("ghostMeasure");
    expect(r.text).toContain("could not be read");
    expect(existsSync(join(dir, NORMS))).toBe(false);
  });

  it("a measure that is read has no unread name", async () => {
    const read = parseBroken(BROKEN_LINES.join("\n"), await normsStop(BROKEN_LINES));
    expect(read.unread).toEqual([]);
  });
});

describe("W9: an over limit: line counts only for a file of the work tree, with ` base ` once", () => {
  it.each([
    ["a file that is not in the work tree", "  over limit: src/ghost.ts base 280 now 450 limit 300 broken"],
    ["a path out of the tree", "  over limit: ../outside.ts base 280 now 450 limit 300 broken"],
    ["a line with ` base ` twice", "  over limit: src/big.ts base 1 now 2 limit 3 base 280 now 450 limit 300 broken"],
  ])("%s is not read: maxFileLines is unread, and --accept-norm refuses it", async (_what, line) => {
    const dir = await normsStop(["health", row, line, "SLO broken: maxFileLines — fix"], false);
    put(dir, "src/big.ts", "x\n");
    const r = await resume(dir, {}, { acceptNorm: "one table" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("maxFileLines");
    expect(r.text).toContain("could not be read");
    expect(existsSync(join(dir, NORMS))).toBe(false);
  });
});

describe("small: --accept-norm and the health script", () => {
  it("the script runs only after the other refusals: inside Claude Code it does not run", async () => {
    const dir = await normsStop(BROKEN_LINES);
    put(dir, ".claude/bin/health", '#!/usr/bin/env bash\ncd "$(dirname "$0")/../.." || exit 2\nmkdir -p .claude/tmp\ntouch .claude/tmp/health-ran\nexit 1\n');
    const r = await resume(dir, {}, { acceptNorm: "why" }, { io: { human: { CLAUDECODE: "1" } } });
    expect(r.code).toBe(1);
    expect(r.text).toContain("terminal");
    expect(existsSync(join(dir, ".claude/tmp/health-ran"))).toBe(false);
  });

  it.each([2, 127])("a script that ends with exit %i says it could not measure", async (exit) => {
    const dir = await normsStop(BROKEN_LINES);
    fakeHealth(dir, ["health: cannot run"], exit);
    const r = await resume(dir, {}, { acceptNorm: "why" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("could not measure");
    expect(r.text).toContain(`exit ${exit}`);
  });
});
