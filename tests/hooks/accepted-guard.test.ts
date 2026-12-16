/**
 * Brief 17, part D: `.agents/accepted/` (the acceptance marks) is closed like the switchboard, and `agent-stack accept`
 * is a command only a human runs (guard-file and guard-bash).
 */
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, edit, runHook, write, writeTool } from "./fixture.js";

let dir: string;
beforeAll(() => {
  dir = deployHarness();
  write(dir, ".agents/accepted/r-20261216-100000.json", "{}\n");
  write(dir, "package.json", JSON.stringify({ name: "@pasajero_0/agent-stack" }));
});
afterAll(cleanupProjects);

const file = (input: unknown) => runHook(dir, "guard-file.sh", input);
const cmd = (c: string) => runHook(dir, "guard-bash.sh", bash(c));

describe("guard-file: only a human writes an acceptance mark", () => {
  it("blocks Edit and Write of a mark, and says who writes it", () => {
    for (const input of [edit(join(dir, ".agents/accepted/r-20261216-100000.json")), writeTool(join(dir, ".agents/accepted/r-20261216-100000.json"))]) {
      const r = file(input);
      expect(r.code, r.stderr).toBe(2);
      expect(r.stderr).toContain("agent-stack accept");
    }
  });

  it("blocks a new mark, the folder in upper case, a relative path and a sub-project", () => {
    expect(file(writeTool(join(dir, ".agents/accepted/r-20261216-110000.json"))).code).toBe(2);
    expect(file(writeTool(join(dir, ".Agents/Accepted/r-1.json"))).code).toBe(2);
    expect(file(writeTool("src/../.agents/accepted/r-1.json")).code).toBe(2);
    mkdirSync(join(dir, "packages/a/.agents/accepted"), { recursive: true });
    expect(file(writeTool(join(dir, "packages/a/.agents/accepted/r-1.json"))).code).toBe(2);
  });

  it("blocks a link from outside into the folder", () => {
    mkdirSync(join(dir, "notes"), { recursive: true });
    symlinkSync("../.agents/accepted/r-20261216-100000.json", join(dir, "notes/mark.json"));
    expect(file(writeTool(join(dir, "notes/mark.json"))).code).toBe(2);
  });

  it("passes a file of another name that only looks alike", () => {
    expect(file(writeTool(join(dir, "docs/accepted/x.md"))).code).toBe(0);
    expect(file(writeTool(join(dir, ".agents/accepted-not-a-folder.md"))).code).toBe(0);
  });
});

describe("guard-bash: only a human runs `agent-stack accept`", () => {
  it.each([
    "agent-stack accept r-20261216-100000",
    "pnpm dlx agent-stack accept r-20261216-100000",
    "node ./bin/cli.mjs accept r-20261216-100000",
    "pnpm test; agent-stack accept r-20261216-100000",
  ])("blocks %s", (c) => {
    const r = cmd(c);
    expect(r.code, r.stderr).toBe(2);
    expect(r.stderr).toContain("only a human runs this, in their own terminal");
  });

  it("says what accept writes (the mark), and generate still says the switchboard", () => {
    const accept = cmd("agent-stack accept r-20261216-100000");
    expect(accept.stderr).toContain("it writes the acceptance mark of a human");
    expect(accept.stderr).not.toContain("switchboard");
    expect(accept.stderr).toContain("Ask the human to run: agent-stack accept r-20261216-100000");
    const generate = cmd("agent-stack generate");
    expect(generate.stderr).toContain("it writes the switchboard and the generated files");
  });

  it.each([
    "agent-stack accept --help",
    "echo agent-stack accept",
    "agent-stack acceptable",
    "grep accept docs/x.md",
    "agent-stack run --status",
    "agent-stack task-cycle \"x\" --after r-20261216-100000",
  ])("passes %s", (c) => {
    const r = cmd(c);
    expect(r.code, r.stderr).toBe(0);
  });
});
