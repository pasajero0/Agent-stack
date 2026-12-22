/** The harness after the removal of the old driver (spec docs/specs/driverout1/SPEC.md, AC-11, AC-12). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { pinPlatform } from "../claude/pin-platform.js";
import { cleanupProjects, deployHarness, edit, git, patchGates, runHook, write } from "./fixture.js";

pinPlatform();

const RUN = "r-20261222-120000";
const BRANCH = "feat/x";
const OLD = fileURLToPath(new URL("../fixtures/driverout1", import.meta.url));

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  cleanupProjects();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function repo(gates: Record<string, unknown>): string {
  const dir = deployHarness();
  patchGates(dir, gates);
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", BRANCH);
  return dir;
}

/** What the runner writes: the lock and its run file. */
function liveRun(dir: string): void {
  write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RUN, pid: process.pid }));
  write(dir, `.claude/tmp/workflow-runs/${RUN}/run.json`, JSON.stringify({ id: RUN, branch: BRANCH, status: "running" }));
}

/** A hook of 0.7.2 over the deployed one. */
function putOldHook(dir: string, name: "gates-lib" | "spec-gate"): void {
  const file = join(dir, `.claude/hooks/${name}.sh`);
  copyFileSync(join(OLD, `${name}-0.7.2.sh`), file);
  chmodSync(file, 0o755);
}

const gate = (dir: string, run: string = RUN) =>
  runHook(dir, "spec-gate.sh", edit(join(dir, "src/app.ts")), { AGENT_STACK_RUN: run });

const MODES = ["strict", "stage", "off"];

describe("spec-gate and a run of the runner", () => {
  it("driverout1 AC-12: a live run of the runner on this branch passes spec-gate in each specGate mode", () => {
    for (const specGate of MODES) {
      const dir = repo({ codeBy: "driver", specGate });
      liveRun(dir);
      const r = gate(dir);
      expect(r.code, `${specGate}: ${r.stderr}`).toBe(0);
    }
  });

  it("driverout1 AC-12: the same run passes with the gates-lib.sh of 0.7.2", () => {
    for (const specGate of MODES) {
      for (const hooks of [["gates-lib"], ["gates-lib", "spec-gate"]] as const) {
        const dir = repo({ codeBy: "driver", specGate });
        for (const h of hooks) putOldHook(dir, h);
        liveRun(dir);
        const r = gate(dir);
        expect(r.code, `${specGate} ${hooks.join("+")}: ${r.stderr}`).toBe(0);
      }
    }
  });

  it("driverout1 AC-12: the spec-gate.sh of 0.7.2 with the new gates-lib.sh blocks, it does not open", () => {
    const dir = repo({ codeBy: "driver" });
    putOldHook(dir, "spec-gate");
    liveRun(dir);
    expect(gate(dir).code).toBe(2);
  });

  it("driverout1 AC-12: with no live run the block names agent-stack start and not /drive or agent-stack run", () => {
    for (const specGate of MODES) {
      const r = gate(repo({ codeBy: "driver", specGate }), "");
      expect(r.code, specGate).toBe(2);
      expect(r.stderr).toContain("agent-stack start");
      expect(r.stderr).not.toMatch(/\/drive\b|agent-stack run\b/);
    }
  });

  it("driverout1 AC-12: a run file of the old driver opens nothing", () => {
    for (const mode of ["task", "story", "plan"]) {
      for (const names of ["jira", undefined]) {
        // specFlow branch: the old library also took the stage from such a run file.
        const dir = repo({ codeBy: "driver", specGate: "strict", specFlow: "branch" });
        write(dir, "docs/specs/B1/SPEC.md", "# spec\n");
        git(dir, "add", "docs");
        git(dir, "commit", "-q", "-m", "docs(B1): spec");
        write(dir, ".claude/tmp/B1/subtasks.json", JSON.stringify({ stage: "B1", tasks: [] }));
        write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RUN, pid: process.pid }));
        write(dir, `.claude/tmp/runs/${RUN}/run.json`, JSON.stringify({ id: RUN, mode, names, status: "running", branch: BRANCH, stage: "B1" }));
        const held = gate(dir);
        expect(held.code, `${mode} ${names}`).toBe(2);
        expect(held.stderr).toContain("codeBy");
        patchGates(dir, { codeBy: "anyone" });
        const after = gate(dir);
        expect(after.code, `${mode} ${names}`).toBe(2);
        expect(after.stderr).toContain("not on a stage branch");
      }
    }
  });
});

describe("update and the files that are not shipped any more", () => {
  const GONE = [".claude/skills/drive/SKILL.md", ".claude/bin/run-status"];
  const hash = (s: string): string => createHash("sha256").update(s).digest("hex");

  /** A project as 0.7.2 left it: the two files on disk, and their hashes in the manifest. */
  async function project(changed: boolean): Promise<{ dir: string; out: () => string }> {
    const dir = mkdtempSync(join(tmpdir(), "driverout1-update-"));
    dirs.push(dir);
    const lines: string[] = [];
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    await generateCommand();
    const manifestFile = join(dir, ".claude/.harness.json");
    const manifest = JSON.parse(readFileSync(manifestFile, "utf-8")) as { files: Record<string, string> };
    for (const path of GONE) {
      write(dir, path, changed ? "mine\n" : "shipped\n");
      manifest.files[path] = hash("shipped\n");
    }
    writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
    lines.length = 0;
    return { dir, out: () => lines.join("\n") };
  }

  it("driverout1 AC-11: update deletes an unchanged skill drive and bin/run-status, and keeps and names a changed one", async () => {
    const same = await project(false);
    await updateCommand();
    for (const path of GONE) expect(existsSync(join(same.dir, path)), path).toBe(false);

    const own = await project(true);
    await updateCommand();
    for (const path of GONE) {
      expect(readFileSync(join(own.dir, path), "utf-8"), path).toBe("mine\n");
      expect(own.out()).toContain(path);
    }
  });
});
