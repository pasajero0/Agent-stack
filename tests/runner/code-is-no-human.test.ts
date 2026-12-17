/** Brief 23a, item 3: the code of a run is no human. A `run` step that calls the built CLI cannot accept a run. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import { GATES, ok, quiet, repo } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { commitFile, handJournal, ID, ID2 } from "./gate-fixtures.js";

afterEach(() => {
  cleanProjects();
  vi.unstubAllEnvs();
});

const CLI = fileURLToPath(new URL("../../bin/cli.mjs", import.meta.url));
const BUILT = existsSync(fileURLToPath(new URL("../../dist/index.js", import.meta.url)));

/** A done run `ID` in the journal, and a workflow whose only step runs `agent-stack accept ID --yes`, as a test of the writer could. */
function repoWithAcceptStep(): string {
  const command = `node ${CLI} accept ${ID} --yes`;
  const gates = { ...GATES, commands: { ...(GATES["commands"] as object), accept: command }, run: { allowedCommands: [`node ${CLI}`] } };
  const dir = repo({ workflows: { task: { attempts: 1, steps: [{ step: "try", run: ["accept"] }] } }, gates });
  handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
  return dir;
}

describe("item 3: a process of a run is no human", () => {
  it.skipIf(!BUILT)("a run step that calls the built CLI cannot accept a run: no mark is written", async () => {
    // The tests may run inside Claude Code; the guard of that variable is not what this test is about.
    vi.stubEnv("CLAUDECODE", "");
    const dir = repoWithAcceptStep();
    const answer = await runWorkflow({ projectDir: dir, workflow: "task", task: { id: ID2, text: "try", verify: "" } }, { ...quiet(), callRole: async () => ok });
    // The command ran, ended with exit 1, and printed the refusal of a machine: a crash would give no mark either.
    expect(answer.kind).toBe("stop");
    const record = answer.kind === "stop" ? answer.steps[0] : undefined;
    expect(record?.commands?.[0]).toMatchObject({ name: "accept", exit: 1 });
    expect(record?.reason).toContain("failed with exit code 1");
    expect(record?.reason).toContain("AGENT_STACK_OWNER is set here");
    expect(existsSync(join(dir, ".agents/accepted", `${ID}.json`))).toBe(false);
  });

  it.each(["AGENT_STACK_OWNER", "AGENT_STACK_RUN"])("accept refuses when %s is set", async (name) => {
    const dir = repo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
    const lines: string[] = [];
    const code = await acceptCommand(ID, { projectDir: dir, out: (l) => lines.push(l), env: { [name]: "r-20261216-110000:1" }, yes: true });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain(`${name} is set here`);
    expect(existsSync(join(dir, ".agents/accepted", `${ID}.json`))).toBe(false);
  });
});
