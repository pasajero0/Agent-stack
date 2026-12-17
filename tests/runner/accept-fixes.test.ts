/** Fixes of brief 17 after the review: names with non-ASCII bytes, the question before the mark, bad marks, ids, dirty tree, rule paths, gates file names. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { commitFile, GATED_WORKFLOWS, gatedRepo, handJournal, ID, ID2, runLine, writeGates } from "./gate-fixtures.js";
import { commits, git, put, writes } from "./cycle-fixtures.js";
import { board, cleanProjects, project } from "./fixtures.js";

afterEach(cleanProjects);

const markPath = (dir: string, id: string): string => join(dir, ".agents", "accepted", `${id}.json`);
const reasons = (a: { kind: string; reasons?: string[] }): string => (a.kind === "refused" ? (a.reasons ?? []).join("\n") : "");

interface Opts {
  yes?: boolean;
  tty?: boolean;
  answer?: string;
}

async function accept(dir: string, id: string, o: Opts = {}) {
  const lines: string[] = [];
  const asked: string[] = [];
  const code = await acceptCommand(id, {
    projectDir: dir,
    out: (l) => lines.push(l),
    env: {},
    ...(o.yes === undefined ? {} : { yes: o.yes }),
    tty: o.tty ?? false,
    ask: async (q) => {
      asked.push(q);
      return o.answer ?? "";
    },
  });
  return { code, lines, text: lines.join("\n"), asked };
}

describe("point 1: a file name with a non-ASCII byte", () => {
  it("an en dash in a name: the mark holds the real name, and a later change refuses the start", async () => {
    const dir = gatedRepo();
    const name = "work–v1.txt";
    const spec = await runLine(dir, "spec", ID, { plays: [writes(dir, "good\n", undefined, () => put(dir, name, "one\n"))] });
    expect(spec.answer.kind).toBe("done");
    expect((await accept(dir, ID, { yes: true })).code).toBe(0);
    const mark = JSON.parse(readFileSync(markPath(dir, ID), "utf8")) as { files: string[] };
    expect(mark.files).toContain(name);
    commitFile(dir, name, "two\n");
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r.answer)).toContain(name);
    expect(r.calls).toHaveLength(0);
  });

  it("a name with brackets is a literal path, not a glob", async () => {
    const dir = gatedRepo();
    const name = "work[1].txt";
    const spec = await runLine(dir, "spec", ID, { plays: [writes(dir, "good\n", undefined, () => put(dir, name, "one\n"))] });
    expect(spec.answer.kind).toBe("done");
    await accept(dir, ID, { yes: true });
    commitFile(dir, name, "two\n");
    const r = await runLine(dir, "plan", ID2, { after: ID });
    expect(r.answer.kind).toBe("refused");
  });
});

describe("a journal with no workflow name in its answer (a run from before 0.7.0)", () => {
  it("is refused with a line that says so, and no mark is written", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")], noWorkflow: true });
    const r = await accept(dir, ID, { yes: true });
    expect(r.code).toBe(1);
    expect(r.text).toContain("names no workflow");
    expect(r.text).toContain("before 0.7.0");
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });
});

describe("point 2: accept asks before it writes", () => {
  function good(): string {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
    return dir;
  }

  it("with a terminal: it prints first, asks, and writes the mark after `yes`", async () => {
    const dir = good();
    const r = await accept(dir, ID, { tty: true, answer: "yes" });
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([`Accept run ${ID}? Type yes: `]);
    expect(r.lines).toContain("workflow: spec");
    expect(existsSync(markPath(dir, ID))).toBe(true);
  });

  it("with a terminal: a different answer is `not accepted`, exit 1, and nothing is written", async () => {
    const dir = good();
    const r = await accept(dir, ID, { tty: true, answer: "y" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("not accepted");
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });

  it("with no terminal and no --yes: refused, nothing asked, nothing written", async () => {
    const dir = good();
    const r = await accept(dir, ID, { tty: false });
    expect(r.code).toBe(1);
    expect(r.text).toContain("--yes");
    expect(r.asked).toEqual([]);
    expect(existsSync(markPath(dir, ID))).toBe(false);
  });

  it("--yes with no terminal writes the mark and asks nothing", async () => {
    const dir = good();
    const r = await accept(dir, ID, { tty: false, yes: true });
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([]);
    expect(existsSync(markPath(dir, ID))).toBe(true);
  });
});

describe("point 3: a bad mark is replaced", () => {
  it.each([["not JSON", "{ nope"], ["a mark of another run", JSON.stringify({ run: ID2, workflow: "spec", commits: ["abcdef1"], files: [], time: "x" })]])(
    "%s: a new accept writes a good mark",
    async (_what, text) => {
      const dir = gatedRepo();
      handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
      put(dir, `.agents/accepted/${ID}.json`, text);
      const r = await accept(dir, ID, { yes: true });
      expect(r.code, r.text).toBe(0);
      expect(r.text).not.toContain("already accepted");
      expect(JSON.parse(readFileSync(markPath(dir, ID), "utf8"))).toMatchObject({ run: ID, workflow: "spec" });
    },
  );

  it("a good mark is `already accepted`, and the file stays as it is", async () => {
    const dir = gatedRepo();
    handJournal(dir, ID, { commits: [commitFile(dir, "spec.md", "a\n")] });
    await accept(dir, ID, { yes: true });
    const before = readFileSync(markPath(dir, ID), "utf8");
    const again = await accept(dir, ID, { yes: true });
    expect(again.text).toContain("already accepted");
    expect(readFileSync(markPath(dir, ID), "utf8")).toBe(before);
  });
});

describe("point 4: the run id is checked before a path is built", () => {
  it("a forged mark reached through `../..` is refused as not a run id", async () => {
    const dir = gatedRepo();
    const id = "../../.claude/tmp/f";
    put(dir, ".claude/tmp/f.json", JSON.stringify({ run: id, workflow: "spec", commits: ["abcdef1"], files: [], time: "x" }));
    const r = await runLine(dir, "plan", ID2, { after: id });
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r.answer)).toContain("is not a run id");
    expect(r.calls).toHaveLength(0);
  });
});

describe("point 5: a mark never makes the tree dirty", () => {
  it("with no `.agents/` in .gitignore, the gated start runs after accept", async () => {
    const dir = gatedRepo();
    put(dir, ".gitignore", ".claude/\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: track the switchboard");
    expect((await runLine(dir, "spec", ID)).answer.kind).toBe("done");
    expect((await accept(dir, ID, { yes: true })).code).toBe(0);
    expect(git(dir, "status", "--porcelain")).toContain(".agents/accepted");
    const r = await runLine(dir, "plan", ID2, { after: ID, plays: [writes(dir, "good plan\n")] });
    expect(r.answer.kind, reasons(r.answer)).toBe("done");
    expect(r.answer.kind === "done" && r.answer.warnings.join("\n")).not.toContain("not committed");
  });
});

describe("point 6: a mark written during a run stops the run", () => {
  it("the role writes a file in .agents/accepted: blocked, no commit", async () => {
    const dir = gatedRepo();
    const before = commits(dir);
    const r = await runLine(dir, "spec", ID, { plays: [writes(dir, "good\n", undefined, () => put(dir, ".agents/accepted/r-20260101-000000.json", "{}"))] });
    expect(r.answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(r.answer.kind === "stop" && r.answer.reason).toContain(".agents/accepted");
    expect(commits(dir)).toBe(before);
  });
});

describe("point 8: lines about the gates file name it as the index does", () => {
  it("a mistake line never starts with a bare `gates.json:` when the index names another file", async () => {
    const dir = project({ workflows: GATED_WORKFLOWS });
    put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", gates: "./waits.json" }));
    put(dir, ".agents/switchboard/waits.json", JSON.stringify({ plan: { after: ["ghost"] } }));
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain("waits.json: plan.after");
    expect(r.text).not.toMatch(/(^|\n)gates\.json:/);
  });

  it("`after` that names only workflows with no commit step is a mistake: the gate never opens", async () => {
    const dir = project({ workflows: GATED_WORKFLOWS });
    writeGates(dir, { plan: { after: ["bare"] } });
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain("never opens");
    expect(r.text).toContain("bare");
  });

  it("one workflow with a commit step among the names is enough", async () => {
    const dir = project({ workflows: GATED_WORKFLOWS });
    writeGates(dir, { plan: { after: ["bare", "spec"] } });
    const r = await board(dir);
    expect(r.code, r.text).toBe(0);
  });
});
