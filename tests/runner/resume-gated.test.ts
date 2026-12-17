/** Brief 23a, item 9: a gated run resumes after its own commit touched an accepted file; the mark is compared with the base of the run. */
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import { quiet, writes, put, git } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { GATED_WORKFLOWS, ID, ID2, gatedRepo, runLine, writeGates } from "./gate-fixtures.js";
import { journalOf, resume, stateFileOf } from "./resume-fixtures.js";

afterEach(cleanProjects);

/** `plan` waits for `spec`; it commits, then a reader stops it. The writer changes `work.txt`, which `spec` made and a human accepted. */
async function stoppedGated(): Promise<string> {
  const dir = gatedRepo();
  const steps: Json[] = [{ step: "code", role: "implementer" }, { step: "commit" }, { step: "review", role: "code-reviewer" }];
  put(dir, ".agents/switchboard/workflows.json", JSON.stringify({ ...GATED_WORKFLOWS, plan: { attempts: 2, steps } }));
  writeGates(dir, { plan: { after: ["spec"] } });
  expect((await runLine(dir, "spec", ID)).answer.kind).toBe("done");
  expect(await acceptCommand(ID, { projectDir: dir, out: () => undefined, env: {}, yes: true })).toBe(0);
  const answer = await runWorkflowLocked(
    { projectDir: dir, workflow: "plan", after: ID, task: { id: ID2, text: "change it", verify: "" }, journal: journalOf(dir, ID2), stateFile: stateFileOf(dir, ID2) },
    { ...quiet(), callRole: async (c) => (c.name === "implementer" ? writes(dir, "good changed\n")(c) : { kind: "blocked", reason: "look", questions: [] }) },
  );
  expect(answer.kind === "stop" && answer.name).toBe("blocked");
  expect(git(dir, "show", "--name-only", "--format=", "HEAD")).toContain("work.txt");
  return dir;
}

describe("item 9: a gated run goes on after its own commit", () => {
  it("the commit of the run changed an accepted file: a resume still starts", async () => {
    const dir = await stoppedGated();
    const r = await resume(dir, { "code-reviewer": [() => ({ kind: "ok" })] }, {}, { id: ID2 });
    expect(r.text).not.toContain("changed after the yes");
    expect(r.code).toBe(0);
  });
});
