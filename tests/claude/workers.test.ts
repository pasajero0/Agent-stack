import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateCommand } from "../../src/commands/generate.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform();

const workersDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "templates", "claude", "workers");

interface Worker {
  name: string;
  file: string;
  repo: string;
  commit: string;
  source: string;
  blobSha: string;
  license: string;
  usedBy: string[];
  notes: string[];
}

const workers = (JSON.parse(readFileSync(join(workersDir, "workers.json"), "utf-8")) as { workers: Worker[] })
  .workers;

/** The git blob hash: sha1 of "blob <size>\0" + the bytes. */
function blobSha(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

const dirs: string[] = [];
beforeEach(() => {
  const project = mkdtempSync(join(tmpdir(), "workers-generate-"));
  dirs.push(project);
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("workers: hired outside workers", () => {
  it("workers lists the four workers", () => {
    expect([...new Set(workers.map((w) => w.name))].sort()).toEqual([
      "architect",
      "codebase-design",
      "improve-codebase-architecture",
      "planner",
    ]);
  });

  it.each(workers.map((w) => [w.file, w] as const))("workers blob hash: %s equals its blobSha", (_file, w) => {
    expect(blobSha(readFileSync(join(workersDir, w.file)))).toBe(w.blobSha);
  });

  it.each(workers.map((w) => [w.file, w] as const))("workers license: %s has a license file", (_file, w) => {
    expect(existsSync(join(workersDir, w.license))).toBe(true);
  });

  it.each(workers.map((w) => [w.file, w] as const))("workers commit: %s is 40 hex", (_file, w) => {
    expect(w.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it.each(workers.filter((w) => w.repo.endsWith("/mattpocock/skills")).map((w) => [w.file, w] as const))(
    "workers source: %s starts with skills/engineering/",
    (_file, w) => {
      expect(w.source.startsWith("skills/engineering/")).toBe(true);
    },
  );

  it("workers: HTML-REPORT.md is not used by the driver", () => {
    const w = workers.find((x) => x.file.endsWith("HTML-REPORT.md"));
    expect(w?.usedBy).toEqual([]);
    expect(w?.notes).toEqual(["not used by the driver: the contract forbids HTML"]);
  });

  it("workers: the two agents/openai.yaml files are not hired", () => {
    expect(existsSync(join(workersDir, "mattpocock", "codebase-design", "agents"))).toBe(false);
    expect(existsSync(join(workersDir, "mattpocock", "improve-codebase-architecture", "agents"))).toBe(false);
  });

  it("W2: every 'skill /<name>' in usedBy has a SKILL.md naming the worker path, and the worker exists", () => {
    const skillsDir = join(workersDir, "..", "skills");
    const entries = workers.flatMap((w) =>
      w.usedBy.flatMap((u) => {
        const m = /^skill \/(.+)$/.exec(u);
        return m ? [{ w, skill: m[1] as string }] : [];
      }),
    );
    expect(entries.some((e) => e.w.file === "ecc/planner.md" && e.skill === "plan")).toBe(true);
    for (const { w, skill } of entries) {
      expect(existsSync(join(workersDir, w.file))).toBe(true);
      const text = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf-8");
      expect(text).toContain(`.claude/workers/${w.file}`);
    }
  });

  it("workers: generate writes .claude/workers/workers.json and the worker files", async () => {
    await generateCommand();
    const project = process.cwd();
    const deployed = join(project, ".claude", "workers");
    expect(JSON.parse(readFileSync(join(deployed, "workers.json"), "utf-8"))).toEqual({ workers });
    for (const w of workers) expect(blobSha(readFileSync(join(deployed, w.file)))).toBe(w.blobSha);
    const manifest = readFileSync(join(project, ".claude", ".harness.json"), "utf-8");
    expect(manifest).toContain(".claude/workers/workers.json");
  });
});
