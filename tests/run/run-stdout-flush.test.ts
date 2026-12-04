import { spawn, execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("Q1: run --stats --json through a pipe", () => {
  let build = "";
  let project = "";

  beforeAll(() => {
    const cache = join(repoRoot, "node_modules", ".cache");
    mkdirSync(cache, { recursive: true });
    build = mkdtempSync(join(cache, "q1-flush-"));
    execFileSync("pnpm", ["exec", "tsup", "--out-dir", join(build, "dist")], { cwd: repoRoot, stdio: "pipe" });
    mkdirSync(join(build, "bin"));
    copyFileSync(join(repoRoot, "bin", "cli.mjs"), join(build, "bin", "cli.mjs"));
    for (const d of ["mcp", "templates"]) symlinkSync(join(repoRoot, d), join(build, d));

    project = mkdtempSync(join(tmpdir(), "q1-flush-project-"));
    // Many unreadable run files give many warnings, so the JSON is far over 80 KiB.
    for (let i = 0; i < 1500; i++) {
      const d = join(project, ".claude", "tmp", "runs", `r-20261120-${String(100000 + i)}`);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, "run.json"), "{ not json " + "x".repeat(40));
    }
  }, 180_000);

  afterAll(() => {
    if (build) rmSync(build, { recursive: true, force: true });
    if (project) rmSync(project, { recursive: true, force: true });
  });

  it("Q1: the whole JSON arrives when stdout is a pipe", async () => {
    const child = spawn(process.execPath, [join(build, "bin", "cli.mjs"), "run", "--stats", "--json"], {
      cwd: project,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    const text = Buffer.concat(chunks).toString("utf8");
    expect(code).toBe(0);
    expect(text.length).toBeGreaterThan(81_920);
    expect(() => JSON.parse(text)).not.toThrow();
  }, 60_000);
});
