/** G1: `commands.generate` — scripts the driver runs after implement and before the checks (ADR 0019 section 4). */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { loadRunConfig } from "../../src/run/config.js";
import { startRun } from "../../src/run/engine/index.js";
import { implementPrompt as buildImplement } from "../../src/run/engine/prompts-task.js";

// The builder returns { text, workers } (hire1 AC-9); these tests read the text.
const implementPrompt = (...a: Parameters<typeof buildImplement>): string => buildImplement(...a).text;
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(cleanupProjects);

const LOG = ".git/order.log";
const TEST = "bash .git/test.sh";
const GEN = "bash .git/gen.sh";

/** A repo whose generator logs "gen" and writes gen.txt; `red` makes it print boom and exit 1. */
function withGenerator(red: boolean): Repo {
  const r = repo({
    test: TEST,
    run: { allowedCommands: ["true", TEST, GEN, ".claude/bin/health", ".claude/bin/trace"] },
    extra: { commands: { test: TEST, lint: "", generate: [GEN] } },
  });
  write(r.dir, ".git/test.sh", `echo test >> ${LOG}\n`);
  write(r.dir, ".git/gen.sh", `echo gen >> ${LOG}\n${red ? "echo boom; exit 1\n" : "echo generated > gen.txt\n"}`);
  return r;
}

const order = (r: Repo): string[] => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};

const start = (r: Repo, gate: string): Promise<number> => startRun({ ...r.opts({ gate: [gate] }), mode: "task", description: DESC });

describe("G1: reading commands.generate", () => {
  const config = (commands: Record<string, unknown>): ReturnType<typeof loadRunConfig> => {
    const r = repo({ extra: { commands: { test: "true", lint: "", ...commands } } });
    return loadRunConfig(r.dir);
  };

  it("G1 AC-1: a missing key leaves commands without generate", () => {
    expect("generate" in config({}).commands).toBe(false);
  });

  it("G1 AC-1: a list is read in order", () => {
    expect(config({ generate: ["pnpm codemap", "pnpm other"] }).commands.generate).toEqual(["pnpm codemap", "pnpm other"]);
  });

  it("G1 AC-1: an entry that is not a string refuses the run", () => {
    expect(() => config({ generate: ["pnpm codemap", 3] })).toThrow(/commands\.generate must be an array of strings/);
  });
});

describe("G1: the prompt line", () => {
  const prompt = (generate?: string[]): string => {
    const r = repo();
    return implementPrompt(r.dir, {
      taskId: "t-1",
      taskDesc: "d",
      criteria: [],
      feedback: null,
      commands: { test: "true", lint: "", verify: "" },
      ...(generate ? { generate } : {}),
    });
  };

  it("G1 AC-4: a non-empty list is named in the prompt", () => {
    expect(prompt(["pnpm codemap"])).toContain("The driver runs these generators after you: pnpm codemap; do not edit their output files by hand.");
  });

  it("G1 AC-4: no list, no line", () => {
    expect(prompt()).not.toContain("generators");
    expect(prompt([])).not.toContain("generators");
  });
});

describe("G1: the run", () => {
  it("G1 AC-2: the generator runs after implement and before the checks, and its file is in the commit", async () => {
    const r = withGenerator(false);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await start(r, "a"), text(r)).toBe(0);
    // The base check, then the generator, then the task check.
    expect(order(r), text(r)).toEqual(["test", "gen", "test"]);
    expect(r.out).toContain(`check · ${GEN}`);
    expect(git(r.dir, "show", "--name-only", "--format=", "HEAD")).toContain("gen.txt");
  });

  it("G1 AC-3: a failing generator is a red check; its output is the feedback of the next attempt", async () => {
    const r = withGenerator(true);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } }), impl({ model: "opus", writes: { "src/a.ts": "export const a = 1;\n" } })]);
    expect(await start(r, "c"), text(r)).toBe(0);
    expect(r.run().next).toBe("gate:limit");
    // The checks never ran: only the base check logged "test".
    expect(order(r), text(r)).toEqual(["test", "gen", "gen"]);
    expect(r.logged()[1]?.prompt).toContain(`Generate command failed: \`${GEN}\` exited 1.`);
    expect(r.logged()[1]?.prompt).toContain("boom");
  });

  it("G1 AC-5: without commands.generate nothing runs and the prompt has no line", async () => {
    const r = repo({ test: TEST, run: { allowedCommands: ["true", TEST, ".claude/bin/health", ".claude/bin/trace"] } });
    write(r.dir, ".git/test.sh", `echo test >> ${LOG}\n`);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await start(r, "a"), text(r)).toBe(0);
    expect(order(r)).toEqual(["test", "test"]);
    expect(r.logged()[0]?.prompt).not.toContain("generators");
  });
});
