/** `agent-stack accept <run-id>`: the mark of a human on a finished run (brief 17, part B). */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { commitFile, gatedRepo, handJournal, ID, ID2 } from "./gate-fixtures.js";
import { cleanProjects } from "./fixtures.js";

afterEach(cleanProjects);

const markPath = (dir: string, id: string): string => join(dir, ".agents", "accepted", `${id}.json`);

async function accept(dir: string, id: string, env: Record<string, string> = {}) {
  const lines: string[] = [];
  const code = await acceptCommand(id, { projectDir: dir, out: (l) => lines.push(l), env, yes: true });
  return { code, lines, text: lines.join("\n") };
}

describe("accept: the refusals (B1)", () => {
  it("B1: an unknown run is refused with one line, and no mark is written", async () => {
    const dir = gatedRepo();
    const r = await accept(dir, ID);
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.text).toContain(ID);
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });

  it("B1: a run id that is not of the form r-<date>-<time> is refused as unknown", async () => {
    const dir = gatedRepo();
    const r = await accept(dir, "../../etc/x");
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
  });

  it("B1: a run whose answer is not done is refused", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { kind: "stop", commits: [commitFile(dir, "spec.md", "a\n")] });
    const r = await accept(dir, ID);
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.text).toContain("stop");
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });

  it("B1: a run with no answer line (it crashed) is refused", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")], noAnswer: true });
    const r = await accept(dir, ID);
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
  });

  it("B1: a done run that made no commit is refused", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [] });
    const r = await accept(dir, ID);
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.text).toContain("commit");
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });

  it("B1: inside Claude Code (CLAUDECODE in the environment) it says where to run it, and writes nothing", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
    const r = await accept(dir, ID, { CLAUDECODE: "1" });
    expect(r.code).toBe(1);
    expect(r.lines).toEqual([`CLAUDECODE is set here: this shell belongs to a run or to Claude Code; open a new terminal of your own and run: agent-stack accept ${ID}`]);
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });
});

describe("accept: a forged journal (security)", () => {
  it("a commit that is an option of git is refused, and no file appears at the path it names", async () => {
    const dir = gatedRepo();
    const target = join(dir, "forged-output.txt");
    handJournal(dir, ID, { commits: [`--output=${target}`] });
    const r = await accept(dir, ID);
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(existsSync(target)).toBe(false);
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });

  it("a hex word that is no commit of the repository is refused", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: ["deadbeefdeadbeef"] });
    const r = await accept(dir, ID);
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });
});

describe("accept: the mark (B2)", () => {
  it("B2: it prints the workflow, the commits, the files and each question, and writes the mark", async () => {
    const dir = gatedRepo();
    const c1 = commitFile(dir, "spec.md", "a\n");
    const c2 = commitFile(dir, "notes.md", "b\n");
    handJournal(dir, ID, { workflow: "spec", commits: [c1, c2], questions: ["Which store?"] });
    const r = await accept(dir, ID);
    expect(r.code, r.text).toBe(0);
    expect(r.text).toContain("spec");
    expect(r.text).toContain(c1);
    expect(r.text).toContain(c2);
    expect(r.text).toContain("spec.md");
    expect(r.text).toContain("notes.md");
    expect(r.text).toContain("question for a human: Which store?");
    const mark = JSON.parse(readFileSync(markPath(dir, ID), "utf8")) as Record<string, unknown>;
    expect(mark).toMatchObject({ run: ID, workflow: "spec", commits: [c1, c2], files: ["spec.md", "notes.md"] });
    expect(Number.isNaN(Date.parse(String(mark.time)))).toBe(false);
  });

  it("B2: a second accept of the same run says so and changes nothing", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
    await accept(dir, ID);
    const before = readFileSync(markPath(dir, ID), "utf8");
    const again = await accept(dir, ID);
    expect(again.code).toBe(0);
    expect(again.text).toContain("already accepted");
    expect(readFileSync(markPath(dir, ID), "utf8")).toBe(before);
  });

  it("B2: two runs are two marks", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [commitFile(dir, "a.md", "a\n")] });
    handJournal(dir, ID2, { commits: [commitFile(dir, "b.md", "b\n")] });
    expect((await accept(dir, ID)).code).toBe(0);
    expect((await accept(dir, ID2)).code).toBe(0);
    expect(existsSync(markPath(dir, ID2))).toBe(true);
  });
});
