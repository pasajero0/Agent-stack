/** Brief 19, part 2: the built-in run name `norms` runs `.claude/bin/health` after a task; a red one stops for a human. */
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { commits, committedFiles, git, pipelines, play, put, repo, trail, writes } from "../runner/cycle-fixtures.js";
import { board, cleanProjects, copy, project, type Json } from "../runner/fixtures.js";
import { trackClaude } from "../runner/role-fixtures.js";

afterEach(cleanProjects);

const STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"] }, { step: "commit" }];

/** The fake `health`: prints `lines` and ends with `exit`; it appends a line to `.claude/tmp/health.jsonl`, as the real one does. */
function health(dir: string, exit: number, lines: string[] = []): void {
  const body = ['mkdir -p .claude/tmp', 'echo \'{"fake":1}\' >> .claude/tmp/health.jsonl', ...lines.map((l) => `echo "${l}"`), `exit ${exit}`].join("\n");
  put(dir, ".claude/bin/health", `#!/usr/bin/env bash\ncd "$(dirname "$0")/../.." || exit 2\n${body}\n`);
  chmodSync(join(dir, ".claude/bin/health"), 0o755);
}

const normsRepo = (): string => repo({ pipelines: pipelines(STEPS) });

describe("brief 19: norms runs the health script after a task", () => {
  it("exit 0 is green: the run goes on to the commit", async () => {
    const dir = normsRepo();
    health(dir, 0, ["all within limits"]);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
    expect(trail(answer)).toEqual(["code#1 ok", "norms#1 ok", "commit#1 ok"]);
  });

  it("the record of the step names `norms` as the command that ran", async () => {
    const dir = normsRepo();
    health(dir, 0);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "done") throw new Error("not done");
    expect(answer.steps[1]!.commands).toEqual([{ name: "norms", cmd: ".claude/bin/health", exit: 0 }]);
  });

  it("exit 1 stops with the name `norms` and the last lines of the output as the reason; nothing is committed", async () => {
    const dir = normsRepo();
    health(dir, 1, ["maxFileLines: src/big.ts has 450 lines, limit 300", "SLO broken: maxFileLines — fix the code; if the growth is justified, record why in an ADR."]);
    const before = commits(dir);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("stop");
    if (answer.kind !== "stop") throw new Error("not a stop");
    expect(answer.name).toBe("norms");
    expect(answer.reason).toContain("maxFileLines: src/big.ts has 450 lines, limit 300");
    expect(trail(answer)).toEqual(["code#1 ok", "norms#1 norms"]);
    expect(commits(dir)).toBe(before);
  });

  it("a red norms step never goes back to the writer, also when attempts are left", async () => {
    const dir = repo({ pipelines: pipelines(STEPS, { attempts: 5 }) });
    health(dir, 1, ["SLO broken: maxFileLines — fix the code"]);
    const { answer, calls } = await play(dir, { implementer: [writes(dir), writes(dir)] });
    expect(answer.kind).toBe("stop");
    expect(calls.filter((c) => c.name === "implementer")).toHaveLength(1);
  });

  it("S4: exit 2 stops with the name `blocked` and says that norms cannot run", async () => {
    const dir = normsRepo();
    health(dir, 2, ["health: not a git repository."]);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "stop") throw new Error("not a stop");
    expect(answer.name).toBe("blocked");
    expect(answer.reason).toContain("norms cannot run");
    expect(answer.reason).toContain("health: not a git repository.");
  });

  it("S4: exit 1 with no `SLO broken:` line is a script that did not measure: `blocked`, norms cannot run", async () => {
    const dir = normsRepo();
    health(dir, 1, ["jq: command not found"]);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "stop") throw new Error("not a stop");
    expect(answer.name).toBe("blocked");
    expect(answer.reason).toContain("norms cannot run");
    expect(answer.reason).toContain("jq: command not found");
  });

  it("S4: a missing script stops with the name `blocked` and a plain line", async () => {
    const dir = normsRepo();
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "stop") throw new Error("not a stop");
    expect(answer.name).toBe("blocked");
    expect(answer.reason).toBe("norms cannot run: .claude/bin/health is missing");
  });

  it("S4: a script that is not executable is also `cannot run`, not a green step", async () => {
    const dir = normsRepo();
    health(dir, 0);
    chmodSync(join(dir, ".claude/bin/health"), 0o644);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "stop") throw new Error("not a stop");
    expect(answer.name).toBe("blocked");
    expect(answer.reason).toContain("cannot run");
  });
});

describe("brief 19: health.jsonl is no change of a step", () => {
  it("the line that health appends to .claude/tmp/health.jsonl is not a changed file of the run", async () => {
    const dir = normsRepo();
    trackClaude(dir);
    health(dir, 0);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: health");
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
    if (answer.kind !== "done") throw new Error("not done");
    expect(existsSync(join(dir, ".claude/tmp/health.jsonl"))).toBe(true);
    expect(readFileSync(join(dir, ".claude/tmp/health.jsonl"), "utf8")).toContain("fake");
    expect(committedFiles(dir)).toEqual(["work.txt"]);
    expect(answer.warnings.filter((w) => w.includes("health.jsonl"))).toEqual([]);
  });

  it("a writer that runs after norms is not blamed for the file either", async () => {
    const steps: Json[] = [{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"] }, { step: "review", role: "code-reviewer" }, { step: "commit" }];
    const dir = repo({ pipelines: pipelines(steps) });
    trackClaude(dir);
    health(dir, 0);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: health");
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(trail(answer)).toEqual(["code#1 ok", "norms#1 ok", "review#1 ok", "commit#1 ok"]);
  });
});

describe("brief 19: the switchboard rule for norms", () => {
  const withNorms = (extra: Json = {}): Json => {
    const p = copy({ "task-cycle": { attempts: 2, steps: [{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"], ...extra }, { step: "commit" }] } });
    return p;
  };
  const roles: Json = { implementer: { agent: "claude-code", model: "sonnet", writes: ["code"] } };

  it("norms with no onRed is a good board, and it needs no command in gates.json", async () => {
    const r = await board(project({ pipelines: withNorms(), roles, gates: { commands: {} } }));
    expect(r.code, r.text).toBe(0);
  });

  it("norms with an onRed is refused, with a plain message that names the step and the reason", async () => {
    const r = await board(project({ pipelines: withNorms({ onRed: "code" }), roles, gates: { commands: {} } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('pipelines.json: task-cycle.steps[1]: step "norms"');
    expect(r.text).toContain("always stops for a human");
    expect(r.text).toContain("remove onRed");
  });

  it("norms in a list with another command and an onRed is refused too", async () => {
    const p = withNorms({ run: ["norms", "test"], onRed: "code" });
    const r = await board(project({ pipelines: p, roles, gates: { commands: { test: "x" } } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("always stops for a human");
  });

  it("task-cycle refuses to start on that board, and calls no role", async () => {
    const dir = repo({ pipelines: pipelines([{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"], onRed: "code" }, { step: "commit" }]) });
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("refused");
    expect(calls).toEqual([]);
  });

  it("the diagram shows the stop `norms` with its short text", async () => {
    const r = await board(project(), true);
    expect(r.text).toContain("norms: a code norm is over its limit");
    expect(r.text).toContain("a human decides");
  });
});

describe("brief 19 review W6: norms and plan-check are no check of the code", () => {
  it("code, then norms, then commit: the run is done, with the warning that no check saw the code", async () => {
    const dir = normsRepo();
    health(dir, 0);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "done") throw new Error("not done");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings).toContain("no check ran after the code was written: this run has no guarantees");
  });

  it("checks that were all skipped, then a green norms: still no guarantees", async () => {
    const steps: Json[] = [{ step: "code", role: "implementer" }, { step: "checks", run: ["each"] }, { step: "norms", run: ["norms"] }, { step: "commit" }];
    const dir = repo({ pipelines: pipelines(steps) });
    health(dir, 0);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "done") throw new Error("not done");
    // `each` has no *.ts file to run on: it was skipped, and only norms ended with exit 0.
    expect(answer.steps[1]!.commands).toEqual([{ name: "each", cmd: "", exit: null }]);
    expect(answer.guaranteed).toBe(false);
  });

  it("a real check, then norms: guaranteed, as before", async () => {
    const steps: Json[] = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test"] }, { step: "norms", run: ["norms"] }, { step: "commit" }];
    const dir = repo({ pipelines: pipelines(steps) });
    health(dir, 0);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "done") throw new Error("not done");
    expect(answer.guaranteed).toBe(true);
  });

  it("a real check, then a generate, then norms: the generate made files that no check saw", async () => {
    const steps: Json[] = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test"] }, { step: "generate", run: ["generate"] }, { step: "norms", run: ["norms"] }, { step: "commit" }];
    const dir = repo({ pipelines: pipelines(steps) });
    health(dir, 0);
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "done") throw new Error("not done");
    expect(answer.guaranteed).toBe(false);
  });
});
