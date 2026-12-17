import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCli, removeBuild } from "../built-cli.js";
import { execFileSync, spawnSync } from "../child-env.js";

// A blocking read of a FIFO cannot be stopped by a vitest timeout, so the built command runs in a child that is killed.
describe("runstats1 fifo", () => {
  let build = "";
  let project = "";

  beforeAll(() => {
    build = buildCli("runstats1-fifo-").dir;
    project = mkdtempSync(join(tmpdir(), "runstats1-fifo-project-"));
  }, 180_000);

  afterAll(() => {
    removeBuild(build);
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
