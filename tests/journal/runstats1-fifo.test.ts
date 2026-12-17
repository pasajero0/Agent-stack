import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "../child-env.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// A blocking read of a FIFO cannot be stopped by a vitest timeout, so the built command runs in a child that is killed.
describe("runstats1 fifo", () => {
  let build = "";
  let project = "";

  beforeAll(() => {
    const cache = join(repoRoot, "node_modules", ".cache");
    mkdirSync(cache, { recursive: true });
    build = mkdtempSync(join(cache, "runstats1-fifo-"));
    execFileSync("pnpm", ["exec", "tsup", "--out-dir", join(build, "dist")], { cwd: repoRoot, stdio: "pipe" });
    mkdirSync(join(build, "bin"));
    copyFileSync(join(repoRoot, "bin", "cli.mjs"), join(build, "bin", "cli.mjs"));
    for (const d of ["mcp", "templates"]) symlinkSync(join(repoRoot, d), join(build, d));
    project = mkdtempSync(join(tmpdir(), "runstats1-fifo-project-"));
  }, 180_000);

  afterAll(() => {
    if (build) rmSync(build, { recursive: true, force: true });
    if (project) rmSync(project, { recursive: true, force: true });
  });

  it("runstats1 AC-13: a journal.jsonl that is a FIFO is left out, and the command does not hang", () => {
    const d = join(project, ".claude", "tmp", "workflow-runs", "r-20261203-110000");
    mkdirSync(d, { recursive: true });
    execFileSync("mkfifo", [join(d, "journal.jsonl")]);
    const child = spawnSync(process.execPath, [join(build, "bin", "cli.mjs"), "stats"], { cwd: project, timeout: 8000, killSignal: "SIGKILL", encoding: "utf8" });
    expect(child.signal, "the command hung on a FIFO").toBeNull();
    expect(child.status).toBe(0);
    expect(child.stdout).toContain("left out: r-20261203-110000 — journal.jsonl is not a regular file");
  }, 30_000);
});
