import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { program } from "../../src/cli.js";
import { gateCheck, readMark } from "../../src/guards/acceptance-mark.js";
import { pinPlatform } from "../claude/pin-platform.js";
import { bash, cleanupProjects, deployHarness, runHook, write, writeTool } from "./fixture.js";

pinPlatform();
afterAll(cleanupProjects);

const RUN = "r-20261224-101500";
const OPERATOR = { AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "" };
const ROLE = { AGENT_STACK_RUN: "r-1", AGENT_STACK_OWNER: "" };
const PLAIN = ["agent-stack accept * --popup", "agent-stack resume * --popup"];
const OLD = ["node bin/cli.mjs accept * --popup", "node bin/cli.mjs resume * --popup"];
const COLOUR = new RegExp("\\u001b\\[[0-9;]*m", "g");
const KEPT = "  kept your setting in settings.json — ";
const ADDED = "or, in the operator chat, agent-stack accept";
const LINE = "Blocked: a popup form is the whole command, with --popup as its last word: it starts with node\n";

const dirs: string[] = [];
let project: string;
let printed: string[] = [];

const settingsPath = (): string => join(project, ".claude", "settings.json");
const settings = (): Record<string, unknown> => JSON.parse(readFileSync(settingsPath(), "utf-8")) as Record<string, unknown>;
const excluded = (): unknown => (settings().sandbox as Record<string, unknown>).excludedCommands;
const kept = (): string[] => printed.filter((l) => l.startsWith(KEPT)).map((l) => l.slice(KEPT.length));

function capture(): void {
  printed = [];
  const grab = (...a: unknown[]): void => {
    printed.push(a.map(String).join(" ").replace(COLOUR, ""));
  };
  vi.spyOn(console, "log").mockImplementation(grab);
  vi.spyOn(console, "error").mockImplementation(grab);
  vi.spyOn(console, "warn").mockImplementation(grab);
}

async function start(name: string): Promise<void> {
  project = mkdtempSync(join(tmpdir(), "onloop2-installed-"));
  dirs.push(project);
  writeFileSync(join(project, "package.json"), JSON.stringify({ name }));
  vi.spyOn(process, "cwd").mockReturnValue(project);
  capture();
  await generateCommand();
  capture();
}

function setUserExcluded(value: unknown): void {
  const s = settings();
  (s.sandbox as Record<string, unknown>).excludedCommands = value;
  writeFileSync(settingsPath(), JSON.stringify(s, null, 2) + "\n");
}

beforeEach(() => {
  vi.spyOn(process, "exit").mockImplementation((code?: string | number | null) => {
    throw new Error(`process.exit(${String(code)})`);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("onloop2: the sandbox block", () => {
  it("onloop2 AC-6: generate and update write the two agent-stack entries in each project", async () => {
    for (const name of ["@pasajero_0/agent-stack", "agent-stack", "other"]) {
      await start(name);
      expect(excluded()).toEqual(PLAIN);
      await updateCommand();
      expect(excluded()).toEqual(PLAIN);
      expect(JSON.stringify(excluded())).not.toContain("bin/cli.mjs");
    }
  });

  it("onloop2 AC-6: update in the project of agent-stack takes the two old entries out and keeps docker", async () => {
    await start("@pasajero_0/agent-stack");
    setUserExcluded([...OLD, "docker"]);
    await updateCommand();
    expect(excluded()).toEqual([...PLAIN, "docker"]);
    const lines = kept().filter((l) => l.startsWith("sandbox.excludedCommands"));
    expect(lines).toEqual(["sandbox.excludedCommands: docker"]);
  });

  it("onloop2 AC-6: update in another project keeps the same two entries", async () => {
    await start("other");
    setUserExcluded([...OLD, "docker"]);
    await updateCommand();
    expect(excluded()).toEqual([...PLAIN, ...OLD, "docker"]);
    expect(kept().filter((l) => l.includes("bin/cli.mjs"))).toHaveLength(2);
  });
});

describe("onloop2: the added words", () => {
  it("onloop2 AC-6: the four texts name the popup form of accept", () => {
    const dir = mkdtempSync(join(tmpdir(), "onloop2-texts-"));
    dirs.push(dir);
    const mark = readMark(dir, RUN);
    expect("why" in mark ? mark.why : "").toMatch(
      new RegExp(`agent-stack accept ${RUN} ${ADDED} ${RUN} --popup$`)
    );
    const gate = gateCheck(dir, "wf", ["story"], {});
    const problem = "problems" in gate ? gate.problems.join("\n") : "";
    expect(problem).toContain(
      `agent-stack accept <run-id> in their own terminal ${ADDED} <run-id> --popup, then start with --after`
    );
    const accept = program.commands.find((c) => c.name() === "accept");
    expect(accept?.description().endsWith(`terminal ${ADDED} <run-id> --popup`)).toBe(true);
    const hookDir = deployHarness();
    const r = runHook(hookDir, "guard-file.sh", writeTool(join(hookDir, `.agents/accepted/${RUN}.json`)), OPERATOR);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain(`agent-stack accept <run-id> ${ADDED} <run-id> --popup. Say in the report which run waits.`);
  });
});

function project2(name: string): string {
  const dir = deployHarness();
  write(dir, "package.json", JSON.stringify({ name }));
  return dir;
}
const run = (dir: string, cmd: string, extra: Record<string, unknown> = {}, env: Record<string, string> = OPERATOR) =>
  runHook(dir, "guard-bash.sh", { ...bash(cmd), permission_mode: "auto", ...extra }, env);

describe("onloop2: guard-bash", () => {
  const POPUPS = [`node bin/cli.mjs accept ${RUN} --popup`, `node bin/cli.mjs resume ${RUN} --more-usd 5 --popup`];

  it("onloop2 AC-15: node bin/cli.mjs with --popup in an agent-stack project gets exit 2 and the line", () => {
    const dir = project2("@pasajero_0/agent-stack");
    for (const cmd of POPUPS) {
      const r = run(dir, cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stdout, cmd).toBe("");
      expect(r.stderr, cmd).toBe(LINE);
    }
  });

  it("onloop2 AC-15: in another project the same commands pass as before", () => {
    const dir = project2("someone-else");
    for (const cmd of POPUPS) {
      const r = run(dir, cmd);
      expect(r.code, cmd).toBe(0);
      expect(r.stdout, cmd).not.toContain('"ask"');
    }
  });

  it("onloop2 AC-15: a subagent and a role get the old refusal, with no word --popup", () => {
    const dir = project2("@pasajero_0/agent-stack");
    const cmd = POPUPS[0]!;
    for (const r of [run(dir, cmd, { agent_id: "a1" }), run(dir, cmd, {}, ROLE)]) {
      expect(r.code).toBe(2);
      expect(r.stderr).toContain("Blocked: only a human runs this, in their own terminal");
      expect(r.stderr).not.toContain("--popup");
    }
  });

  it("onloop2 AC-15: node bin/cli.mjs with no --popup is refused without the hint to add --popup", () => {
    const dir = project2("@pasajero_0/agent-stack");
    for (const cmd of [`node bin/cli.mjs accept ${RUN}`, `node bin/cli.mjs resume ${RUN} --more-usd 5`]) {
      const r = run(dir, cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stderr, cmd).toContain("Blocked: only a human runs this");
      expect(r.stderr, cmd).not.toContain("add --popup to the same command");
    }
  });

  it("onloop2 AC-15: agent-stack accept with no --popup keeps its refusal word for word", () => {
    const dir = project2("@pasajero_0/agent-stack");
    const r = run(dir, `agent-stack accept ${RUN}`);
    expect(r.code).toBe(2);
    expect(r.stderr).toBe(
      `Blocked: only a human runs this, in their own terminal: it writes the acceptance mark of a human. Ask the human to run: agent-stack accept ${RUN} or, in the operator chat, add --popup to the same command\n`
    );
  });
});
