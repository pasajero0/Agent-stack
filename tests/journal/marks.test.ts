/** Piece B3: a role cannot delete a file; it marks it, and the answer of task-cycle lists the files that this task marked. */
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runWorkflow } from "../../src/runner/cycle.js";
import { GATES, git, pipelines, play, put, repo, type Play } from "../runner/cycle-fixtures.js";
import { copy, cleanProjects, ROLES, type Json } from "../runner/fixtures.js";
import { asRole, cleanFakes, deps, doneWith, fake, request, roleRepo } from "../runner/role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const SHORT = pipelines([{ step: "code", role: "implementer" }, { step: "commit" }], { attempts: 1 });
const MARK = (reason: string): string => `// @deprecated delete: ${reason}\nexport const old = 1;\n`;

function setup(files: Record<string, string> = {}): string {
  const dir = repo({ gates: copy(GATES), pipelines: SHORT });
  const roles = { implementer: { ...ROLES.implementer, writes: ["code", "new-tests"] }, "code-reviewer": ROLES["code-reviewer"] };
  put(dir, ".agents/switchboard/roles.json", JSON.stringify(roles));
  const all = { "a.test.js": 'it("a", () => {});\n', "src/x.ts": "export const x = 1;\n", ...files };
  for (const [rel, text] of Object.entries(all)) put(dir, rel, text);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: old files");
  return dir;
}

const does = (dir: string, change: () => void, answer: Json = { kind: "ok", commit: { type: "feat", subject: "the work" } }): Play => () => {
  change();
  return answer as never;
};

const warningsOf = (a: { kind: string }): string[] => ("warnings" in a ? (a as { warnings: string[] }).warnings : []);
const marks = (a: { kind: string }): string[] => warningsOf(a).filter((w) => w.includes("marked for deletion"));

describe("the prompt of a writer (B3)", () => {
  it("says a writer cannot delete a file, how to mark one, and to say it in the report", async () => {
    const dir = roleRepo();
    const f = fake([doneWith()]);
    await deps(dir, f.env).callRole(request(dir, "implementer", asRole(ROLES.implementer as Json)));
    const prompt = f.log()[0]!.prompt;
    expect(prompt).toContain("You cannot delete a file");
    expect(prompt).toContain("@deprecated delete: <reason>");
    expect(prompt).toContain("first line");
    expect(prompt).toContain("#!");
    expect(prompt).toContain("Never mark a test file");
    expect(prompt).toMatch(/say it in the report/i);
  });

  it("a reader does not get the rule", async () => {
    const dir = roleRepo();
    const f = fake([{ output: { spec: "pass", quality: "pass", verifyProves: true, findings: [] } }]);
    await deps(dir, f.env).callRole(request(dir, "code-reviewer", asRole(ROLES["code-reviewer"] as Json), { diff: "", report: "" } as never));
    expect(f.log()[0]!.prompt).not.toContain("You cannot delete a file");
  });
});

describe("the answer lists the files that this task marked (B3)", () => {
  it("done: path, reason and the command that removes them", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does(dir, () => put(dir, "src/x.ts", MARK("the task made it unneeded")))] });
    expect(answer.kind).toBe("done");
    const m = marks(answer);
    expect(m).toHaveLength(1);
    expect(m[0]).toContain("src/x.ts");
    expect(m[0]).toContain("the task made it unneeded");
    expect(m[0]).toContain("agent-stack clean-deprecated");
  });

  it("stop: the same warning", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does(dir, () => put(dir, "src/x.ts", MARK("unneeded")), { kind: "blocked", reason: "no" })] });
    expect(answer.kind).toBe("stop");
    expect(marks(answer).join("\n")).toContain("src/x.ts");
  });

  it("a mark that was in the base commit is not listed", async () => {
    const dir = setup({ "src/gone.ts": MARK("marked long ago") });
    const { answer } = await play(dir, { implementer: [does(dir, () => put(dir, "src/new.ts", MARK("this task")))] });
    const text = marks(answer).join("\n");
    expect(text).toContain("src/new.ts");
    expect(text).not.toContain("src/gone.ts");
  });

  it("no mark, no warning", async () => {
    const dir = setup({ "src/gone.ts": MARK("marked long ago") });
    const { answer } = await play(dir, { implementer: [does(dir, () => put(dir, "src/y.ts", "export const y = 1;\n"))] });
    expect(answer.kind).toBe("done");
    expect(marks(answer)).toEqual([]);
  });
});

describe("a mark in an old test file (B3)", () => {
  it("is a change of an old test: stop old-test", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does(dir, () => put(dir, "a.test.js", '// @deprecated delete: unneeded\nit("a", () => {});\n'))] });
    expect(answer.kind).toBe("stop");
    expect(answer.kind === "stop" && answer.name).toBe("old-test");
    expect(answer.kind === "stop" && answer.reason).toContain("a.test.js");
  });
});

describe("the text of the warning (fix round)", () => {
  it("names the command without --yes, and says it first shows all marked files of the project", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does(dir, () => put(dir, "src/x.ts", MARK("unneeded")))] });
    const text = marks(answer).join("\n");
    expect(text).toContain("agent-stack clean-deprecated");
    expect(text).not.toContain("--yes");
    expect(text).toContain("all marked files of the project");
  });

  it("says which files still import the marked one", async () => {
    const dir = setup({ "src/user.ts": 'import { x } from "./x.js";\nexport const u = x;\n' });
    const { answer } = await play(dir, { implementer: [does(dir, () => put(dir, "src/x.ts", MARK("unneeded")))] });
    expect(marks(answer).join("\n")).toContain("still imported by src/user.ts");
  });
});

describe("the mark rule in the prompt (fix round)", () => {
  it("is there only when the role may write code", async () => {
    const roles = copy(ROLES);
    (roles.implementer as Json).writes = ["new-tests"];
    const dir = roleRepo({ roles });
    const f = fake([doneWith()]);
    await deps(dir, f.env).callRole(request(dir, "implementer", asRole(roles.implementer as Json)));
    expect(f.log()[0]!.prompt).not.toContain("@deprecated delete");
  });
});

describe("the answer of an aborted run (fix round)", () => {
  it("holds the warning too", async () => {
    const dir = setup();
    const ctl = new AbortController();
    const { answer } = await play(dir, { implementer: [does(dir, () => { put(dir, "src/x.ts", MARK("unneeded")); ctl.abort(); })] }, { signal: ctl.signal });
    expect(answer.kind).toBe("aborted");
    expect(marks(answer).join("\n")).toContain("src/x.ts");
  });
});

describe("a start in a sub-folder of the repository (fix round)", () => {
  it("is refused, with the root named, and nothing is left behind", async () => {
    const dir = setup();
    mkdirSync(join(dir, "sub"));
    const before = git(dir, "status", "--porcelain", "--ignored");
    const list = readdirSync(dir).sort();
    const a = await runWorkflow({ projectDir: join(dir, "sub"), pipeline: "task-cycle", task: { id: "t1", text: "t", verify: "true" } }, { callRole: async () => ({ kind: "ok" }) });
    expect(a.kind).toBe("refused");
    const text = a.kind === "refused" ? a.reasons.join("\n") : "";
    expect(text).toContain("root of the repository");
    expect(text).toContain(dir.replace(/^\/private/, ""));
    expect(git(dir, "status", "--porcelain", "--ignored")).toBe(before);
    expect(readdirSync(dir).sort()).toEqual(list);
  });

  it("the root of the repository is not refused for that reason", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does(dir, () => put(dir, "src/y.ts", "export const y = 1;\n"))] });
    expect(answer.kind).toBe("done");
  });
});
