/** The record of a role call (calls/<n>-<role>.json) holds the whole started command: inside the wall, the tool first. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startCommand } from "../../src/commands/start.js";
import { WORKFLOW_RUNS_DIR } from "../../src/journal/run-folder.js";
import { fakeWall } from "../helpers/wall1-fake.js";
import { GATES, put, quiet } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, doneWith, fake, roleRepo } from "./role-fixtures.js";

const aside: string[] = [];
afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const d of aside.splice(0)) rmSync(d, { recursive: true, force: true });
});

const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "wall1-record-"));
  aside.push(d);
  return d;
};

/** The fake wall tool `srt`, a home with a token file, the wall temp root, and the seam that finds them. */
function seam(): Json {
  const toolDir = temp();
  fakeWall(toolDir, "holds");
  const home = temp();
  mkdirSync(join(home, ".config", "agent-stack"), { recursive: true });
  writeFileSync(join(home, ".config", "agent-stack", "claude-token"), "tok\n");
  const tmpRoot = realpathSync(temp());
  const path = `${toolDir}:${dirname(process.execPath)}:/usr/bin:/bin`;
  return { home, platform: "linux", tmpRoot, env: { PATH: path, GH_TOKEN: "x" } };
}

/** Runs `start` with one role call; gives the `argv` of each call record and the path of the fake `claude`. */
async function records(wall: string | undefined): Promise<{ argvs: string[][]; bin: string }> {
  const dir = roleRepo({ workflows: { task: { attempts: 1, steps: [{ step: "code", role: "implementer" }] } } });
  const run = GATES["run"] as Json;
  put(dir, ".claude/gates.json", JSON.stringify({ ...GATES, run: { ...run, ...(wall === undefined ? {} : { wall }) } }));
  const f = fake([doneWith()]);
  await startCommand("task", "x", {}, { projectDir: dir, out: () => undefined, env: f.env, machine: quiet(), wall: seam() });
  const runs = join(dir, WORKFLOW_RUNS_DIR);
  const argvs: string[][] = [];
  for (const id of existsSync(runs) ? readdirSync(runs) : []) {
    const calls = join(runs, id, "calls");
    for (const name of existsSync(calls) ? readdirSync(calls).filter((n) => n.endsWith(".json")) : []) {
      const rec = JSON.parse(readFileSync(join(calls, name), "utf8")) as { argv: string[] };
      argvs.push(rec.argv);
    }
  }
  return { argvs, bin: f.env["AGENT_STACK_CLAUDE"] ?? "" };
}

describe("the record of a role call", () => {
  it("inside the wall: the record holds the tool, --settings, the role wall file, --, then claude with its arguments", async () => {
    const r = await records("srt");
    expect(r.argvs).toHaveLength(1);
    const [tool, settings, file, dashes, bin, first] = r.argvs[0] ?? [];
    expect(basename(tool ?? "")).toBe("srt");
    expect(settings).toBe("--settings");
    expect(file).toMatch(/-role\.json$/);
    expect(dashes).toBe("--");
    expect(bin).toBe(r.bin);
    expect(first).toBe("-p");
  });

  it("without the wall: the record starts with claude and its arguments, as before", async () => {
    const r = await records(undefined);
    expect(r.argvs).toHaveLength(1);
    expect(r.argvs[0]?.[0]).toBe(r.bin);
    expect(r.argvs[0]?.[1]).toBe("-p");
    expect(r.argvs[0]).not.toContain("--");
  });
});
