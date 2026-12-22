import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { valveCommand } from "../../src/run/adapters/load/load-valve.js";

describe("Q1 load guard: the valve", () => {
  it("Q1 load AC-4: a vitest check gets --maxWorkers=2", () => {
    expect(valveCommand("pnpm vitest run")).toBe("pnpm vitest --maxWorkers=2 run");
    expect(valveCommand("vitest")).toBe("vitest --maxWorkers=2");
    expect(valveCommand("pnpm vitest run a.test.ts && pnpm typecheck")).toBe("pnpm vitest --maxWorkers=2 run a.test.ts && pnpm typecheck");
  });

  it("Q1 load AC-4: a command without vitest, or with its own workers, is unchanged", () => {
    expect(valveCommand("pnpm test:fast")).toBe("pnpm test:fast");
    expect(valveCommand("pnpm vitest run --maxWorkers=8")).toBe("pnpm vitest run --maxWorkers=8");
    expect(valveCommand("pnpm vitest run --max-workers 1")).toBe("pnpm vitest run --max-workers 1");
    expect(valveCommand("echo vitests")).toBe("echo vitests");
    expect(valveCommand("")).toBe("");
  });
});

describe("Q1 load guard: the valve for package scripts", () => {
  function repo(scripts: Record<string, string> | null, raw?: string): string {
    const dir = mkdtempSync(join(tmpdir(), "valve-"));
    dirs.push(dir);
    if (raw !== undefined) writeFileSync(join(dir, "package.json"), raw);
    else if (scripts !== null) writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts }));
    return dir;
  }
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("Q1 load AC-6: pnpm <script> and pnpm run <script> of a vitest script get --maxWorkers=2", () => {
    const d = repo({ "test:fast": "vitest run --project fast" });
    expect(valveCommand("pnpm test:fast", d)).toBe("pnpm test:fast --maxWorkers=2");
    expect(valveCommand("pnpm run test:fast", d)).toBe("pnpm run test:fast --maxWorkers=2");
  });

  it("Q1 load AC-6: a command that already sets workers is unchanged", () => {
    const d = repo({ "test:fast": "vitest run" });
    expect(valveCommand("pnpm test:fast --maxWorkers=4", d)).toBe("pnpm test:fast --maxWorkers=4");
    const e = repo({ "test:fast": "vitest run --max-workers 1" });
    expect(valveCommand("pnpm test:fast", e)).toBe("pnpm test:fast");
  });

  it("Q1 load AC-6: a script that is not vitest is unchanged", () => {
    const d = repo({ lint: "eslint .", typecheck: "tsc --noEmit" });
    expect(valveCommand("pnpm lint", d)).toBe("pnpm lint");
    expect(valveCommand("pnpm run typecheck", d)).toBe("pnpm run typecheck");
    expect(valveCommand("pnpm nothing", d)).toBe("pnpm nothing");
  });

  it("Q1 load AC-6: a compound script is unchanged", () => {
    const d = repo({ a: "vitest run && tsc", b: "vitest run; tsc", c: "vitest run | cat" });
    for (const s of ["a", "b", "c"]) expect(valveCommand(`pnpm ${s}`, d)).toBe(`pnpm ${s}`);
  });

  it("Q1 load AC-6: a script with a newline or carriage return is a compound script, unchanged", () => {
    const d = repo({ a: "vitest run\ntsc", b: "vitest run\rtsc", c: "vitest run\r\ntsc" });
    for (const s of ["a", "b", "c"]) expect(valveCommand(`pnpm ${s}`, d)).toBe(`pnpm ${s}`);
  });

  it("Q1 load AC-6: a missing or unreadable package.json is unchanged", () => {
    expect(valveCommand("pnpm test:fast", repo(null))).toBe("pnpm test:fast");
    expect(valveCommand("pnpm test:fast", repo(null, "{ not json"))).toBe("pnpm test:fast");
  });
});
