/** The start of a gated workflow: it needs the mark of a human on an earlier run (brief 17, part C). */
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { commitFile, gatedRepo, ID, ID2, ID3, runLine, writeGates } from "./gate-fixtures.js";
import { git, put, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";

afterEach(cleanProjects);

async function accept(dir: string, id: string): Promise<void> {
  const lines: string[] = [];
  const code = await acceptCommand(id, { projectDir: dir, out: (l) => lines.push(l), env: {}, yes: true });
  expect(code, lines.join("\n")).toBe(0);
}

/** `spec` runs to a commit and a human accepts it; returns the repo. */
async function acceptedSpec(gates?: Record<string, unknown>): Promise<string> {
  const dir = gatedRepo(gates);
  const spec = await runLine(dir, "spec", ID);
  expect(spec.answer.kind).toBe("done");
  await accept(dir, ID);
  return dir;
}

const reasons = (a: { kind: string; reasons?: string[] }): string => (a.kind === "refused" ? (a.reasons ?? []).join("\n") : "");

describe("a gated start: refusals before any model call (C1)", () => {
  it("C1: a gated workflow with no --after is refused, naming the workflows and the command", async () => {
    const dir = gatedRepo();
    const r = await runLine(dir, "plan", ID2);
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r.answer)).toContain("spec");
    expect(reasons(r.answer)).toContain("agent-stack accept");
    expect(r.calls).toHaveLength(0);
  });

  it("C1: --after for a workflow with no gate is refused", async () => {
    const dir = await acceptedSpec();
    const r = await runLine(dir, "design", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r.answer)).toContain("no gate");
    expect(r.calls).toHaveLength(0);
  });

  it("C1: a run that was never accepted is refused", async () => {
    const dir = gatedRepo();
    expect((await runLine(dir, "spec", ID)).answer.kind).toBe("done");
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r.answer)).toContain("not accepted");
    expect(r.calls).toHaveLength(0);
  });

  it("C1: a name that is not a run id is refused, and the path is not read", async () => {
    const dir = gatedRepo();
    const r = await runLine(dir, "plan", ID2, { after: "../../x" });
    expect(r.answer.kind).toBe("refused");
    expect(r.calls).toHaveLength(0);
  });

  it("C1: a mark of a workflow that is not in `after` is refused", async () => {
    const dir = gatedRepo({ plan: { after: ["design"] } });
    expect((await runLine(dir, "spec", ID)).answer.kind).toBe("done");
    await accept(dir, ID);
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r.answer)).toContain("design");
    expect(r.calls).toHaveLength(0);
  });

  it("C1: a mark file that cannot be read is refused", async () => {
    const dir = gatedRepo();
    put(dir, `.agents/accepted/${ID}.json`, "{ not json");
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(r.calls).toHaveLength(0);
  });

  it("C1: a commit of the mark that is not in the history of HEAD is refused", async () => {
    const dir = await acceptedSpec();
    const mark = JSON.parse(readFileSync(`${dir}/.agents/accepted/${ID}.json`, "utf8")) as { commits: string[] };
    git(dir, "checkout", "-q", "-b", "other", "main");
    commitFile(dir, "other.md", "x\n");
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r.answer)).toContain(mark.commits[0]!.slice(0, 7));
    expect(r.calls).toHaveLength(0);
  });

  it("C1: a forged mark with a commit that is an option of git is refused, and no file appears", async () => {
    const dir = gatedRepo();
    const target = `${dir}/forged-output.txt`;
    const mark = { run: ID, workflow: "spec", commits: [`--output=${target}`], files: ["work.txt"], time: new Date().toISOString() };
    put(dir, `.agents/accepted/${ID}.json`, JSON.stringify(mark));
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(existsSync(target)).toBe(false);
    expect(r.calls).toHaveLength(0);
  });

  it("C1: a file of the mark changed after the yes is refused", async () => {
    const dir = await acceptedSpec();
    commitFile(dir, "work.txt", "changed after the yes\n");
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r.answer)).toContain("work.txt");
    expect(r.calls).toHaveLength(0);
  });
});

describe("a gated start that runs (C2)", () => {
  it("C2: after a good mark the workflow runs, the task text names the input, and the answer line has `after`", async () => {
    const dir = await acceptedSpec();
    const r = await runLine(dir, "plan", ID2, { after: ID, plays: [writes(dir, "good plan\n")] });
    expect(r.answer.kind).toBe("done");
    expect(r.calls[0]!.task.text).toContain(`Accepted input (run ${ID}, workflow spec, accepted by a human): work.txt.`);
    const last = JSON.parse(readFileSync(r.journal, "utf8").trim().split("\n").at(-1)!) as Record<string, unknown>;
    expect(last).toMatchObject({ type: "answer", after: ID });
  });

  it("C2: a later commit on another file does not stop the start", async () => {
    const dir = await acceptedSpec();
    commitFile(dir, "elsewhere.md", "x\n");
    const r = await runLine(dir, "plan", ID2, { after: ID, plays: [writes(dir, "good plan\n")] });
    expect(r.answer.kind).toBe("done");
  });

  it("C2: a run with no gate has no `after` in its answer line", async () => {
    const dir = gatedRepo();
    const r = await runLine(dir, "spec", ID);
    const last = JSON.parse(readFileSync(r.journal, "utf8").trim().split("\n").at(-1)!) as Record<string, unknown>;
    expect("after" in last).toBe(false);
  });
});

describe("a gated start against other orders (C3, defect 185)", () => {
  it("C3: with two names in `after`, the accepted run of either is enough", async () => {
    const dir = gatedRepo({ plan: { after: ["spec", "design"] } });
    expect((await runLine(dir, "design", ID)).answer.kind).toBe("done");
    await accept(dir, ID);
    const r = await runLine(dir, "plan", ID2, { after: ID, plays: [writes(dir, "good plan\n")] });
    expect(r.answer.kind).toBe("done");
    expect(r.calls[0]!.task.text).toContain("workflow design");
  });

  it("C3: a gated workflow with no commit step starts after a good mark", async () => {
    const dir = await acceptedSpec({ bare: { after: ["spec"] } });
    const r = await runLine(dir, "bare", ID2, { after: ID, plays: [writes(dir, "good bare\n", { kind: "ok" })] });
    expect(r.answer.kind).toBe("done");
    expect(r.calls).toHaveLength(1);
  });

  it("C3: an accepted run of a workflow that itself had a gate opens the next workflow", async () => {
    const dir = await acceptedSpec({ plan: { after: ["spec"] }, build: { after: ["plan"] } });
    const plan = await runLine(dir, "plan", ID2, { after: ID, plays: [writes(dir, "good plan\n")] });
    expect(plan.answer.kind).toBe("done");
    await accept(dir, ID2);
    const build = await runLine(dir, "build", ID3, { after: ID2, plays: [writes(dir, "good build\n")] });
    expect(build.answer.kind).toBe("done");
    expect(build.calls[0]!.task.text).toContain(`run ${ID2}, workflow plan`);
  });

  it("C3: the run of the first workflow cannot open the third when the gate names the second", async () => {
    const dir = await acceptedSpec({ plan: { after: ["spec"] }, build: { after: ["plan"] } });
    const r = await runLine(dir, "build", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(r.calls).toHaveLength(0);
  });

  it("C3: a file the mark names that was deleted later is refused", async () => {
    const dir = await acceptedSpec();
    git(dir, "rm", "-q", "work.txt");
    git(dir, "commit", "-q", "-m", "chore: drop the file");
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(r.calls).toHaveLength(0);
  });

  it("C3: a gates file that changes between two runs is read each time", async () => {
    const dir = await acceptedSpec();
    writeGates(dir, { plan: { after: ["design"] } });
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
  });
});
