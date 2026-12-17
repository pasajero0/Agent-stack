import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

// A write that fails midway (the disk is full): the write call of the file system throws while the flag is on.
const fail = vi.hoisted(() => ({ on: false }));
vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>();
  return {
    ...real,
    writeSync: ((...args: Parameters<typeof real.writeSync>) => {
      if (fail.on) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
      return real.writeSync(...args);
    }) as typeof real.writeSync,
    writeFileSync: ((...args: Parameters<typeof real.writeFileSync>) => {
      if (fail.on) {
        // The file is made and half written, then the disk is full.
        real.writeFileSync(args[0], "half", args[2]);
        throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
      }
      return real.writeFileSync(...args);
    }) as typeof real.writeFileSync,
  };
});

let dir: string;
let outDir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "runstats1-write-"));
  outDir = mkdtempSync(join(tmpdir(), "runstats1-write-out-"));
  const d = join(dir, ".claude", "tmp", "workflow-runs", "r-20261203-100000");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), `${JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z", workflow: "task", step: "code", attempt: 1, seconds: 5, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null })}\n`);
});
afterEach(() => {
  fail.on = false;
  rmSync(dir, { recursive: true, force: true });
  rmSync(outDir, { recursive: true, force: true });
});

async function run(csv: string): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await statsCommand({ csv }, { projectDir: dir, out: (l) => out.push(l) });
  return { code, out };
}

describe("runstats1 csv write", () => {
  it("runstats1 AC-10: a write that fails midway leaves the older file whole and no temp file", async () => {
    const file = join(outDir, "s.csv");
    writeFileSync(file, "old\n");
    fail.on = true;
    const { code, out } = await run(file);
    fail.on = false;
    expect(code).toBe(1);
    expect(out.some((l) => l.startsWith("error: csv not written: ") && l.includes("ENOSPC"))).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("old\n");
    expect(readdirSync(outDir)).toEqual(["s.csv"]);
  });

  it("runstats1 AC-10: a temp file of someone else is never removed", async () => {
    const file = join(outDir, "s.csv");
    const theirs = join(outDir, `.s.csv.${process.pid}.tmp`);
    writeFileSync(theirs, "theirs\n");
    const { code } = await run(file);
    expect(code).toBe(1);
    expect(readFileSync(theirs, "utf8")).toBe("theirs\n");
  });
});
