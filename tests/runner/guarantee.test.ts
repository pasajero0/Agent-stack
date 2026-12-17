/** Brief 11, point 1: the runner says at each start whether the guard of the switchboard is registered; if not, the result has no guarantees. */
import { chmodSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startCommand } from "../../src/commands/start.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import { play, put, quiet, repo, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const GUARD = ".claude/hooks/guard-file.sh";
const settings = (matcher: string | undefined, command = `"$CLAUDE_PROJECT_DIR"/${GUARD}`, type = "command"): string =>
  JSON.stringify({ hooks: { PreToolUse: [{ ...(matcher === undefined ? {} : { matcher }), hooks: [{ type, command }] }] } });

const off = (what: string): string => `the guard of the switchboard is off (${what}): this run has no guarantees`;

async function run(dir: string) {
  return play(dir, { implementer: [writes(dir)] });
}

describe("the guard of the switchboard is looked at before the first step", () => {
  it("1: registered, executable, hooks on: guaranteed, and no warning of the guard", async () => {
    const dir = repo();
    const { answer } = await run(dir);
    expect(answer.kind).toBe("done");
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(true);
    expect(answer.warnings.filter((w) => w.includes("guard of the switchboard"))).toEqual([]);
  });

  it("1: no settings.json: the run starts, the first warning says so, guaranteed is false", async () => {
    const dir = repo();
    rmSync(join(dir, ".claude/settings.json"));
    const { answer, calls } = await run(dir);
    expect(calls.length).toBeGreaterThan(0);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off(".claude/settings.json is missing or is not valid JSON"));
  });

  it("1: settings.json that is not JSON is the same as missing", async () => {
    const dir = repo();
    put(dir, ".claude/settings.json", "{ not json");
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off(".claude/settings.json is missing or is not valid JSON"));
  });

  it("1: the guard is not registered in hooks.PreToolUse", async () => {
    const dir = repo();
    put(dir, ".claude/settings.json", JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "x/guard-bash.sh" }] }] } }));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off("guard-file.sh is not registered in hooks.PreToolUse for Edit and Write"));
  });

  it.each(["Edit", "Write", "Bash", "Edit|MultiEdit", "Read|Grep"])("1: a matcher %s does not cover both Edit and Write", async (matcher) => {
    const dir = repo();
    put(dir, ".claude/settings.json", settings(matcher));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
  });

  it.each([["Edit|Write"], ["Edit|Write|MultiEdit|NotebookEdit"], ["*"], [""], [undefined]])("1: a matcher %s covers Edit and Write", async (matcher) => {
    const dir = repo();
    put(dir, ".claude/settings.json", settings(matcher));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(true);
  });

  it("1: the file of the guard is missing", async () => {
    const dir = repo();
    rmSync(join(dir, GUARD));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off(`${GUARD} does not exist`));
  });

  it("1: the file of the guard has no executable bit", async () => {
    const dir = repo();
    chmodSync(join(dir, GUARD), 0o644);
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off(`${GUARD} is not executable`));
  });

  it.each([
    ["a script with no rule of the switchboard", "#!/usr/bin/env bash\nexit 0\n"],
    ["an older version that blocks only the harness", '#!/usr/bin/env bash\ncase "$1" in .claude/hooks/*) exit 2;; esac\nexit 0\n'],
  ])("1: %s is an old guard, not a guard", async (_name, text) => {
    const dir = repo();
    put(dir, GUARD, text);
    chmodSync(join(dir, GUARD), 0o755);
    const { answer, calls } = await run(dir);
    expect(calls.length).toBeGreaterThan(0);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off(`${GUARD} is an older version that does not know the switchboard; a human runs: agent-stack update`));
  });

  it.each([
    `"$CLAUDE_PROJECT_DIR"/${GUARD} || true`,
    `"$CLAUDE_PROJECT_DIR"/${GUARD}.off`,
    `~/${GUARD}`,
    `echo "$CLAUDE_PROJECT_DIR"/${GUARD}`,
    `true; "$CLAUDE_PROJECT_DIR"/${GUARD}`,
    `/elsewhere/${GUARD}`,
    GUARD,
  ])("1: the hook command %s is no guard", async (command) => {
    const dir = repo();
    put(dir, ".claude/settings.json", settings("Edit|Write", command));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off("guard-file.sh is not registered in hooks.PreToolUse for Edit and Write"));
  });

  it("1: a hook of another type is no guard", async () => {
    const dir = repo();
    put(dir, ".claude/settings.json", settings("Edit|Write", `"$CLAUDE_PROJECT_DIR"/${GUARD}`, "prompt"));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
  });

  it.each([`$CLAUDE_PROJECT_DIR/${GUARD}`, `"$CLAUDE_PROJECT_DIR"/${GUARD}`, `"\${CLAUDE_PROJECT_DIR}"/${GUARD}`])("1: the hook command %s is the guard", async (command) => {
    const dir = repo();
    put(dir, ".claude/settings.json", settings("Edit|Write", command));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(true);
  });

  it("1: the real guard file of the template is a guard", async () => {
    const dir = repo();
    expect(readFileSync(join(dir, GUARD), "utf8")).toContain(".agents/switchboard");
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(true);
  });

  it.each(["settings.json", "settings.local.json"])("1: disableAllHooks true in %s", async (file) => {
    const dir = repo();
    const base = JSON.parse(settings("Edit|Write")) as object;
    put(dir, `.claude/${file}`, JSON.stringify(file === "settings.json" ? { ...base, disableAllHooks: true } : { disableAllHooks: true }));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off(`disableAllHooks is true in .claude/${file}`));
  });

  it("1: settings.local.json that is not JSON is the same as missing", async () => {
    const dir = repo();
    put(dir, ".claude/settings.local.json", "{ not json");
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toBe(off(".claude/settings.local.json is missing or is not valid JSON"));
  });

  it("1: a settings.local.json with other keys does not hurt", async () => {
    const dir = repo();
    put(dir, ".claude/settings.local.json", JSON.stringify({ disableAllHooks: false, permissions: {} }));
    const { answer } = await run(dir);
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(true);
  });

  it("1: a stop has guaranteed too", async () => {
    const dir = repo();
    rmSync(join(dir, ".claude/settings.json"));
    const { answer } = await play(dir, { implementer: [() => ({ kind: "blocked", reason: "no key" })] });
    expect(answer.kind).toBe("stop");
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings[0]).toContain("the guard of the switchboard is off");
  });
});

describe("the guard goes off during the run", () => {
  const offAfterFirstStep = (dir: string, file: string, text: string) => writes(dir, "good\n", { kind: "ok", commit: { type: "feat", subject: "x" } }, () => put(dir, file, text));

  it("2: a role writes disableAllHooks into settings.local.json: the run stops as blocked", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [offAfterFirstStep(dir, ".claude/settings.local.json", '{"disableAllHooks": true}')] });
    expect(answer.kind).toBe("stop");
    if (answer.kind !== "stop") throw new Error("no stop");
    expect(answer.name).toBe("blocked");
    expect(answer.reason).toContain("disableAllHooks is true in .claude/settings.local.json");
    expect(answer.guaranteed).toBe(false);
  });

  // Brief 23a, item 4: this test held "a new permission does not stop the run". A role can open itself with it, so the run stops,
  // names the file and the key, and a human says yes at the resume. Another key (not permissions, hooks, env, sandbox) does not stop it.
  it("2: a permission added to settings.local.json stops the run and the stop names the key; the guard itself stays on", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [offAfterFirstStep(dir, ".claude/settings.local.json", '{"permissions": {"allow": ["Bash(ls:*)"]}}')] });
    expect(answer.kind).toBe("stop");
    if (answer.kind !== "stop") throw new Error("no stop");
    expect(answer.reason).toContain(".claude/settings.local.json (permissions)");
    expect(answer.guaranteed).toBe(true);
  });

  it("2: a key that cannot open anything, added to settings.local.json, does not stop the run", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [offAfterFirstStep(dir, ".claude/settings.local.json", '{"theme": "dark"}')] });
    expect(answer.kind).toBe("done");
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.guaranteed).toBe(true);
  });

  it("2: a run that started with the guard off does not stop for it", async () => {
    const dir = repo();
    rmSync(join(dir, ".claude/settings.json"));
    const { answer } = await run(dir);
    expect(answer.kind).toBe("done");
  });
});

describe("a role cannot add a skill", () => {
  it("8: a new .agents/skills/new/SKILL.md (no link) stops the run as blocked", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [writes(dir, "good\n", { kind: "ok" }, () => put(dir, ".agents/skills/new/SKILL.md", "x\n"))] });
    expect(answer.kind).toBe("stop");
    if (answer.kind !== "stop") throw new Error("no stop");
    expect(answer.name).toBe("blocked");
    expect(answer.reason).toContain(".agents/skills/new/SKILL.md");
  });
});

describe("the warning is loud at the start", () => {
  it("3: deps.onStart gets the warning before the first role call", async () => {
    const dir = repo();
    rmSync(join(dir, ".claude/settings.json"));
    const seen: string[] = [];
    await runWorkflow(
      { projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify: "" } },
      {
        ...quiet(),
        onStart: (w) => seen.push(`start: ${w}`),
        callRole: async () => {
          seen.push("call");
          return { kind: "ok" };
        },
      },
    );
    expect(seen[0]).toBe(`start: ${off(".claude/settings.json is missing or is not valid JSON")}`);
    expect(seen[1]).toBe("call");
  });

  it("3: with the guard on, onStart is not called", async () => {
    const dir = repo();
    const seen: string[] = [];
    await runWorkflow({ projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify: "" } }, { ...quiet(), onStart: (w) => seen.push(w), callRole: async () => ({ kind: "ok" }) });
    expect(seen).toEqual([]);
  });

  it("3: the command prints NO GUARANTEES and the warning before the first step, and the journal starts with it", async () => {
    const dir = roleRepo();
    rmSync(join(dir, ".claude/settings.json"));
    const f = fake([doneWith(), reviewWith()]);
    const lines: string[] = [];
    await startCommand("task", "Write the work file", { verify: "grep -q good work.txt" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    const first = lines.findIndex((l) => l.startsWith("step "));
    expect(lines.indexOf("NO GUARANTEES")).toBeGreaterThanOrEqual(0);
    expect(lines.indexOf("NO GUARANTEES")).toBeLessThan(first);
    expect(lines.findIndex((l) => l.startsWith("warning: the guard of the switchboard is off"))).toBeLessThan(first);
    const journal = /journal: (\S+)/.exec(lines.join("\n"))?.[1] ?? "";
    const head = JSON.parse(readFileSync(join(dir, journal), "utf8").split("\n")[0] ?? "") as Record<string, unknown>;
    expect(head["type"]).toBe("start");
    expect(head["guaranteed"]).toBe(false);
    expect(String(head["warning"])).toContain("the guard of the switchboard is off");
    expect(lines.filter((l) => l === "NO GUARANTEES").length).toBe(2);
  });
});

describe("the command prints NO GUARANTEES and the journal says guaranteed", () => {
  async function command(dir: string) {
    const f = fake([doneWith(), reviewWith()]);
    const lines: string[] = [];
    const code = await startCommand("task", "Write the work file", { verify: "grep -q good work.txt" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    return { code, lines };
  }

  it("1: no guard: NO GUARANTEES is its own line before done:, the first warning is the guard, and the journal says false", async () => {
    const dir = roleRepo();
    rmSync(join(dir, ".claude/settings.json"));
    const r = await command(dir);
    const at = r.lines.lastIndexOf("NO GUARANTEES");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(r.lines[at + 1]).toMatch(/^done: /);
    expect(r.lines.find((l) => l.startsWith("warning: "))).toBe(`warning: ${off(".claude/settings.json is missing or is not valid JSON")}`);
    const journal = /journal: (\S+)/.exec(r.lines.join("\n"))?.[1] ?? "";
    const last = JSON.parse(readLast(join(dir, journal))) as { guaranteed: boolean };
    expect(last.guaranteed).toBe(false);
  });

  it("1: no guard and a stop: NO GUARANTEES comes before stop:", async () => {
    const dir = roleRepo();
    rmSync(join(dir, ".claude/settings.json"));
    const f = fake([doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] })]);
    const lines: string[] = [];
    await startCommand("task", "x", {}, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    expect(lines.lastIndexOf("NO GUARANTEES")).toBeGreaterThanOrEqual(0);
    expect(lines[lines.lastIndexOf("NO GUARANTEES") + 1]).toMatch(/^stop: /);
  });

  it("1: with the guard there is no such line, and the journal says true", async () => {
    const dir = roleRepo();
    const r = await command(dir);
    expect(r.lines).not.toContain("NO GUARANTEES");
    const journal = /journal: (\S+)/.exec(r.lines.join("\n"))?.[1] ?? "";
    expect((JSON.parse(readLast(join(dir, journal))) as { guaranteed: boolean }).guaranteed).toBe(true);
  });
});

const readLast = (file: string): string => readFileSync(file, "utf8").trim().split("\n").at(-1) ?? "";
