/** Brief 23a, item 15: a `gates-lib.sh` from before 0.7.0 makes spec-gate block each edit of the implementer; the start refuses it. */
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { libProblem } from "../../src/guards/guard-check.js";
import { pinPlatform } from "../claude/pin-platform.js";
import { play, put, repo } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";

pinPlatform();

afterEach(cleanProjects);

const LIB = ".claude/hooks/gates-lib.sh";

describe("item 15: the shell library of the hooks", () => {
  it("a library with no runner_run_on_branch: the start is refused, with the command a human runs", async () => {
    const dir = repo();
    put(dir, LIB, "driver_run_on_branch() { return 1; }\n");
    const { answer } = await play(dir, {});
    expect(answer.kind).toBe("refused");
    const reasons = answer.kind === "refused" ? answer.reasons.join("\n") : "";
    expect(reasons).toContain(LIB);
    expect(reasons).toContain("runner_run_on_branch");
    expect(reasons).toContain("agent-stack update");
    expect(reasons).not.toContain("--force");
  });

  it("a library that has it: the start goes on", async () => {
    const dir = repo();
    put(dir, LIB, "runner_run_on_branch() { return 1; }\n");
    expect((await play(dir, {})).answer.kind).not.toBe("refused");
  });

  it("brief 23b item D: no library while the guard file is there: every call of every role would be blocked, so the start is refused", async () => {
    const dir = repo();
    rmSync(join(dir, LIB));
    const { answer } = await play(dir, {});
    expect(answer.kind).toBe("refused");
    const reasons = answer.kind === "refused" ? answer.reasons.join("\n") : "";
    expect(reasons).toContain(LIB);
    expect(reasons).toContain("agent-stack update");
  });

  it("brief 23b item D: a project with no hooks at all is not refused for the library", async () => {
    const dir = repo();
    rmSync(join(dir, ".claude/hooks/guard-file.sh"));
    rmSync(join(dir, LIB));
    const { answer } = await play(dir, {});
    const reasons = answer.kind === "refused" ? answer.reasons.join("\n") : "";
    expect(reasons).not.toContain(LIB);
  });
});

describe("brief 23b item D: the advice for an old library is true", () => {
  it("a library moved aside is written again by `agent-stack update`, and the start is no longer refused for it", async () => {
    const project = mkdtempSync(join(tmpdir(), "old-lib-"));
    vi.spyOn(process, "cwd").mockReturnValue(project);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await generateCommand();
    const lib = join(project, LIB);
    writeFileSync(lib, "driver_run_on_branch() { return 1; }\n");
    expect(libProblem(project)).toContain("agent-stack update");
    expect(libProblem(project)).toContain("move");
    expect(libProblem(project)).not.toContain("--force");
    renameSync(lib, `${lib}.old`);
    await updateCommand();
    expect(libProblem(project)).toBeNull();
    expect(readFileSync(lib, "utf-8")).toContain("runner_run_on_branch");
    rmSync(project, { recursive: true, force: true });
    vi.restoreAllMocks();
  });
});
