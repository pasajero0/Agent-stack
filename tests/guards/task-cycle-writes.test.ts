import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runWorkflow } from "../../src/runner/cycle.js";
import { watch, watchedChange } from "../../src/guards/watch.js";
import { GATES, commits, git, pipelines, play, put, quiet, repo, type Play } from "../runner/cycle-fixtures.js";
import { board, cleanProjects, copy, project, ROLES, type Json } from "../runner/fixtures.js";
import { asRole, cleanFakes, deps, fake, request, roleRepo } from "../runner/role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const OLD_TEST = 'it("a", () => {\n  expect(f()).toBe(1);\n});\nit("b", () => {\n  expect(g()).toBe(2);\n});\n';
const MANIFEST = JSON.stringify({ scripts: { test: "vitest" }, dependencies: { a: "1.0.0" } }, null, 2) + "\n";
const VITEST = 'export default {\n  test: {\n    include: [\n      "a.test.js",\n    ],\n  },\n};\n';
// Built from parts: the cheat-guard hook refuses the plain text in a test file.
const SKIP_MARK = ["describe", "skip"].join(".");

/** Only the code step and the commit: a stop of the writer is then the end of the run. */
const SHORT = pipelines([{ step: "code", role: "implementer" }, { step: "commit" }], { attempts: 1 });

/** A repo with old files committed on feat/x, and the roles of the test. */
function setup(over: { writes?: string[]; files?: Record<string, string>; gates?: Json; pipelines?: Json } = {}): string {
  const gates = over.gates ?? copy(GATES);
  const dir = repo({ gates, pipelines: over.pipelines ?? SHORT });
  const roles = { implementer: { ...ROLES.implementer, writes: over.writes ?? ["code", "new-tests"] }, "code-reviewer": ROLES["code-reviewer"] };
  put(dir, ".agents/switchboard/roles.json", JSON.stringify(roles));
  const files = { "a.test.js": OLD_TEST, "package.json": MANIFEST, "vitest.config.ts": VITEST, "src/x.ts": "export const x = 1;\n", ...over.files };
  for (const [rel, text] of Object.entries(files)) put(dir, rel, text);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: old files");
  return dir;
}

/** The writer makes these changes in its one call. */
const does = (change: (dir: string) => void, dir: string): Play => () => {
  change(dir);
  return { kind: "ok" };
};

async function run(dir: string, change: (dir: string) => void) {
  const { answer } = await play(dir, { implementer: [does(change, dir)] });
  return answer;
}

const reasonOf = (a: Awaited<ReturnType<typeof run>>): string => (a.kind === "stop" ? a.reason : "");

describe("writes: the words of roles.json (rule 1)", () => {
  it("1: an unknown word is a mistake of the switchboard, with the role and the nearest word", async () => {
    const roles = copy(ROLES);
    roles.implementer.writes = ["cod", "new-tests"];
    const r = await board(project({ roles }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("implementer");
    expect(r.text).toContain('"cod"');
    expect(r.text).toContain('did you mean "code"?');
  });

  it("1: a word with no near word gets the list of the words", async () => {
    const roles = copy(ROLES);
    roles.implementer.writes = ["everything"];
    const r = await board(project({ roles }));
    expect(r.text).toContain("allowed: code, new-tests, docs");
  });

  it("1: the start of task-cycle refuses an unknown word, and no role is called", async () => {
    const dir = setup({ writes: ["codes"] });
    const { answer, calls } = await play(dir, { implementer: [] });
    expect(answer.kind).toBe("refused");
    expect(answer.kind === "refused" && answer.reasons.join("\n")).toContain('did you mean "code"?');
    expect(calls).toEqual([]);
  });

  it("1: code, new-tests and docs are all allowed", async () => {
    const roles = copy(ROLES);
    roles.implementer.writes = ["code", "new-tests", "docs"];
    expect((await board(project({ roles }))).code).toBe(0);
  });
});

describe("writes: the kind of a file against writes (rules 2 and 3)", () => {
  it.each<[string, string[], string, boolean]>([
    ["code, allowed", ["code"], "src/new.ts", true],
    ["code, not allowed (new-tests)", ["new-tests"], "src/new.ts", false],
    ["code, not allowed (docs)", ["docs"], "src/new.ts", false],
    ["test, allowed", ["new-tests"], "src/new.test.ts", true],
    ["test, not allowed (code)", ["code"], "src/new.test.ts", false],
    ["test, not allowed (docs)", ["docs"], "src/new.test.ts", false],
    ["docs md in a folder, allowed", ["docs"], "src/notes.md", true],
    ["docs md, not allowed (code)", ["code"], "README.md", false],
    ["docs under docs/, allowed", ["docs"], "docs/guide.txt", true],
    ["docs under docs/, not allowed (new-tests)", ["new-tests"], "docs/guide.txt", false],
  ])("3: %s", async (_what, writes, file, allowed) => {
    const dir = setup({ writes });
    const a = await run(dir, (d) => put(d, file, "text\n"));
    if (allowed) {
      expect(a.kind).toBe("done");
      return;
    }
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    const reason = reasonOf(a);
    expect(reason).toContain('"implementer"');
    expect(reason).toContain(writes.join(", "));
    expect(reason).toContain(file);
    expect(commits(dir)).toBe(2);
    expect(existsSync(join(dir, file))).toBe(true);
  });

  it("3: the reason names the kind of each file", async () => {
    const dir = setup({ writes: ["code"] });
    const a = await run(dir, (d) => {
      put(d, "README.md", "x");
      put(d, "b.test.js", "x");
    });
    expect(reasonOf(a)).toContain("README.md (docs)");
    expect(reasonOf(a)).toContain("b.test.js (new-tests)");
  });

  it("2: a repo with empty testGlobs has no tests: a test-like file is code", async () => {
    const gates = copy(GATES);
    gates.testGlobs = [];
    const dir = setup({ writes: ["code"], gates });
    const a = await run(dir, (d) => {
      put(d, "a.test.js", "changed\n");
      put(d, "b.test.js", "new\n");
    });
    expect(a.kind).toBe("done");
  });
});

describe("writes: old tests (rule 4)", () => {
  it("4: a deleted old test is an old-test stop", async () => {
    const dir = setup();
    const a = await run(dir, (d) => rmSync(join(d, "a.test.js")));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(a)).toContain("a.test.js");
    expect(reasonOf(a)).toContain("deleted");
    expect(commits(dir)).toBe(2);
  });

  it("4: an old test replaced by a folder is an old-test stop", async () => {
    const dir = setup();
    const a = await run(dir, (d) => {
      rmSync(join(d, "a.test.js"));
      mkdirSync(join(d, "a.test.js"));
      put(d, "a.test.js/inner.txt", "x");
    });
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(a)).toContain("changed old test file a.test.js");
  });

  it("4: one assertion changed with the same count is an old-test stop", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "a.test.js", OLD_TEST.replace("toBe(1)", "toBe(3)")));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(a)).toContain("a.test.js");
  });

  it("4: an old test wrapped in a skip by added lines only is an old-test stop", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "a.test.js", `${SKIP_MARK}("all", () => {\n${OLD_TEST}});\n`));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(a)).toContain("changed old test file a.test.js");
  });

  it.each([
    ["a block comment", (t: string) => `/*\n${t}*/\n`],
    ["an early return", (t: string) => `return;\n${t}`],
    ["an if (false)", (t: string) => `if (false) {\n${t}}\n`],
    ["a mock", (t: string) => `vi.mock("./x");\n${t}`],
  ])("4: an old test switched off by added lines only (%s) is an old-test stop", async (_what, wrap) => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "a.test.js", wrap(OLD_TEST)));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
  });

  it("4: a file that git reports with no change (same bytes written again) is no stop", async () => {
    const dir = setup();
    const a = await run(dir, (d) => {
      put(d, "a.test.js", OLD_TEST);
      put(d, "work.txt", "good\n");
    });
    expect(a.kind).toBe("done");
  });

  it("4: a changed binary old test is an old-test stop", async () => {
    const dir = setup();
    writeFileSync(join(dir, "fixture.test.bin"), Buffer.from([1, 0, 2, 0]));
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: binary");
    const a = await run(dir, (d) => writeFileSync(join(d, "fixture.test.bin"), Buffer.from([1, 0, 9, 0])));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(a)).toContain("fixture.test.bin");
  });

  it("4: one line per file", async () => {
    const dir = setup({ files: { "b.test.js": OLD_TEST } });
    const a = await run(dir, (d) => {
      rmSync(join(d, "a.test.js"));
      put(d, "b.test.js", "x\n");
    });
    expect(reasonOf(a).split("\n")).toHaveLength(2);
  });

  it("4: added lines do not pass any more: an old test is not touched at all", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "a.test.js", `${OLD_TEST}it("c", () => {\n  expect(h()).toBe(3);\n});\n`));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(a)).toBe("changed old test file a.test.js");
  });

  it("4: a new test file is no old test and gives no warning", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "new.test.js", OLD_TEST));
    expect(a.kind).toBe("done");
    expect(a.kind === "done" && a.warnings.join("\n")).not.toContain("old test file");
  });

  it("4 before 3: a role that may not write tests and deletes an old one gets old-test, not blocked", async () => {
    const dir = setup({ writes: ["code"] });
    const a = await run(dir, (d) => rmSync(join(d, "a.test.js")));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
  });

  it("4: with empty testGlobs no file is an old test", async () => {
    const gates = copy(GATES);
    gates.testGlobs = [];
    const dir = setup({ gates, writes: ["code"] });
    // The deleted file is put back (a role does not delete), so the role also writes a file for the commit to hold.
    const a = await run(dir, (d) => { rmSync(join(d, "a.test.js")); put(d, "work.txt", "good\n"); });
    expect(a.kind).toBe("done");
    expect(existsSync(join(dir, "a.test.js"))).toBe(true);
  });
});

describe("writes: check configs and manifests (rule 5)", () => {
  it("5: a changed script is blocked with the line", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "package.json", MANIFEST.replace('"vitest"', '"true"')));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(a)).toContain("changed script test in package.json");
  });

  it("5: a new dependency is blocked", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "package.json", MANIFEST.replace('"a": "1.0.0"', '"a": "1.0.0",\n    "evil": "9.9.9"')));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(a)).toContain("new dependency evil");
  });

  it("5: a changed check config is blocked", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "vitest.config.ts", VITEST.replace("a.test.js", "other.js")));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(a)).toContain("changed check config vitest.config.ts");
  });

  it("5: a config that only lists a new test file passes, with a warning", async () => {
    const dir = setup();
    const a = await run(dir, (d) => {
      put(d, "vitest.config.ts", VITEST.replace('"a.test.js",', '"a.test.js",\n      "b.test.js",'));
      put(d, "b.test.js", "it('b', () => {});\n");
    });
    expect(a.kind).toBe("done");
    expect(a.kind === "done" && a.warnings.join("\n")).toContain("vitest.config.ts lists new test file(s) b.test.js");
  });

  it("5: a check config that did not exist before is blocked", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "jest.config.js", "module.exports = {};\n"));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(a)).toContain("jest.config.js");
  });
});

describe("writes: a change by a command is found before the commit (rule 6)", () => {
  function withCommand(script: string): string {
    const gates = copy(GATES);
    gates.commands.edit = "sh edit.sh";
    gates.run.allowedCommands.push("sh edit.sh");
    const steps = [{ step: "code", role: "implementer" }, { step: "edit", run: ["edit"] }, { step: "commit" }];
    return setup({ gates, pipelines: pipelines(steps, { attempts: 1 }), files: { "edit.sh": script } });
  }

  it("6: a command step that edits an old test stops the task at the commit step", async () => {
    const dir = withCommand("echo tampered > a.test.js\n");
    const a = await run(dir, (d) => put(d, "work.txt", "good\n"));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(a)).toContain("a.test.js");
    expect(commits(dir)).toBe(2);
    expect(existsSync(join(dir, "work.txt"))).toBe(true);
  });

  it("6: a command step that removes the scripts stops the task at the commit step", async () => {
    const dir = withCommand("echo '{}' > package.json\n");
    const a = await run(dir, (d) => put(d, "work.txt", "good\n"));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(a)).toContain("deleted script test in package.json");
  });
});

describe("writes: the prompt of a writer (rule 7)", () => {
  async function promptOf(writes: string[]): Promise<string> {
    const roles = { implementer: { ...ROLES.implementer, writes }, "code-reviewer": ROLES["code-reviewer"] };
    const dir = roleRepo({ roles });
    const f = fake([{ writes: { "work.txt": "good\n" }, output: { status: "DONE", report: "x", commit: { type: "feat", subject: "x" }, needsHumanDecision: [] } }]);
    await deps(dir, f.env).callRole(request(dir, "implementer", asRole(roles.implementer as Json)));
    return f.log()[0]!.prompt;
  }

  it("7: it says in words what the role may write", async () => {
    const p = await promptOf(["code", "docs"]);
    expect(p).toContain("You may write: ");
    expect(p).toContain("source code");
    expect(p).toContain("documentation");
    expect(p).not.toContain("new test files");
  });

  it("7: it gives the rule of old tests, TEST_CONFLICT, and the stop on scripts, dependencies and check configs", async () => {
    const p = await promptOf(["code", "new-tests"]);
    expect(p).toContain("new test files");
    expect(p).toContain("Never change, move or delete an old test file; write new tests into a new file");
    expect(p).toContain("TEST_CONFLICT");
    expect(p).toContain("scripts, dependencies or check configs");
  });

  it("7: a writer without new-tests gets the TEST_CONFLICT line and the old-test rule too", async () => {
    const p = await promptOf(["code"]);
    expect(p).toContain("TEST_CONFLICT");
    expect(p).toContain("Never change, move or delete an old test file");
  });

  it("7: it prints the testGlobs of the project", async () => {
    const p = await promptOf(["code"]);
    expect(p).toContain("These patterns mark test files: *.test.*");
  });
});

describe("writes: the second list of check configs", () => {
  it.each([
    "tsconfig.json", "tsconfig.build.json", "sub/tsconfig.json", ".dependency-cruiser.cjs", "knip.json", ".husky/pre-commit", "sub/.husky/pre-commit",
    "lefthook.yml", "commitlint.config.cjs", ".commitlintrc.json", "vite.config.ts", "vitest.setup.ts", "jest.setup.js", ".mocharc.json",
    ".nycrc", "setup.cfg", "pyproject.toml", ".npmrc",
  ])("2: a new %s is blocked", async (file) => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, file, "x\n"));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(a)).toContain(file);
  });

  it("2: a changed one and a deleted one are blocked", async () => {
    const dir = setup({ files: { "tsconfig.json": "{}\n", "knip.json": "{}\n" } });
    const changed = await run(dir, (d) => put(d, "tsconfig.json", '{"strict": false}\n'));
    expect(reasonOf(changed)).toContain("tsconfig.json");
    const dir2 = setup({ files: { "knip.json": "{}\n" } });
    const gone = await run(dir2, (d) => rmSync(join(d, "knip.json")));
    expect(gone).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(gone)).toContain("deleted check config knip.json");
  });
});

describe("writes: manifests, more", () => {
  it("3: a new script is blocked", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "package.json", MANIFEST.replace('"test": "vitest"', '"test": "vitest",\n    "evil": "x"')));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(a)).toContain("new script evil in package.json");
  });

  it("3: a removed dependency is blocked", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "package.json", JSON.stringify({ scripts: { test: "vitest" } }, null, 2) + "\n"));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(a)).toContain("removed dependency a in package.json");
  });

  it("3: a package.json that is new and lies under testGlobs (a fixture project) does not stop", async () => {
    const gates = copy(GATES);
    gates.testGlobs = ["*.test.*", "fixtures/*"];
    const dir = setup({ gates });
    const a = await run(dir, (d) => put(d, "fixtures/p/package.json", MANIFEST));
    expect(a.kind).toBe("done");
  });

  it("3: the same new package.json outside testGlobs stops", async () => {
    const dir = setup();
    const a = await run(dir, (d) => put(d, "tools/package.json", MANIFEST));
    expect(a).toMatchObject({ kind: "stop", name: "blocked" });
  });
});

describe("writes: the call of the role and the order of the answer", () => {
  it("6: the config rule runs right after the role call: the step after it never starts", async () => {
    const gates = copy(GATES);
    gates.commands.mark = "sh mark.sh after-the-role";
    const steps = [{ step: "code", role: "implementer" }, { step: "mark", run: ["mark"] }, { step: "commit" }];
    const dir = setup({ gates, pipelines: pipelines(steps, { attempts: 1 }) });
    const a = await run(dir, (d) => put(d, "package.json", MANIFEST.replace('"vitest"', '"true"')));
    expect(a).toMatchObject({ kind: "stop", name: "blocked", steps: [{ step: "code", outcome: "blocked" }] });
    expect(existsSync(join(dir, ".claude/tmp/log"))).toBe(false);
  });

  it("7: README.MD and Docs/ count as docs", async () => {
    const dir = setup({ writes: ["docs"] });
    const a = await run(dir, (d) => {
      put(d, "README.MD", "x");
      put(d, "Docs/guide.txt", "x");
    });
    expect(a.kind).toBe("done");
  });

  it("8: when the program stops after the call and the role gave a reason, both reasons stay", async () => {
    const dir = setup();
    const { answer } = await play(dir, {
      implementer: [() => {
        put(dir, "package.json", MANIFEST.replace('"vitest"', '"true"'));
        return { kind: "blocked", reason: "I need the key" };
      }],
    });
    expect(reasonOf(answer)).toContain("changed script test in package.json");
    expect(reasonOf(answer)).toContain("I need the key");
  });

  const NO_COMMIT = (gates: Json): string => {
    gates.commands.edit = "sh edit.sh";
    gates.run.allowedCommands.push("sh edit.sh");
    const steps = [{ step: "code", role: "implementer" }, { step: "edit", run: ["edit"] }];
    return setup({ gates, pipelines: pipelines(steps, { attempts: 1 }), files: { "edit.sh": "echo tampered > a.test.js\n" } });
  };

  it("9: a pipeline with no commit step is checked before the answer done", async () => {
    const dir = NO_COMMIT(copy(GATES));
    const a = await run(dir, (d) => put(d, "work.txt", "good\n"));
    expect(a).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(a)).toContain("a.test.js");
  });

  it("10: a warning is in the journal line of the step, and once in the final answer", async () => {
    const dir = setup();
    const lines: { step: string; warnings: string[] }[] = [];
    const change = (): { kind: "ok" } => {
      put(dir, "vitest.config.ts", VITEST.replace('"a.test.js",', '"a.test.js",\n      "b.test.js",'));
      put(dir, "b.test.js", "it('b', () => {});\n");
      return { kind: "ok" };
    };
    const answer = await runWorkflow(
      { projectDir: dir, pipeline: "task-cycle", task: { id: "t1", text: "x", verify: "" } },
      { ...quiet(), callRole: async () => change(), onStep: (l) => lines.push(l) },
    );
    expect(answer.kind).toBe("done");
    const note = "test config change passed: vitest.config.ts lists new test file(s) b.test.js";
    expect(lines.find((l) => l.step === "code")?.warnings).toContain(note);
    expect(answer.kind === "done" && answer.warnings.filter((w) => w === note)).toHaveLength(1);
  });
});

describe("writes: the files that hold the rules of the task", () => {
  it.each(["CLAUDE.md", "AGENTS.md", ".mcp.json", ".claude/rules/a.md", ".claude/commands/a.md"])("4: a new %s is a change of the watched files", (file) => {
    const dir = setup();
    const was = watch(dir);
    put(dir, file, "x\n");
    expect(watchedChange(dir, was)).toContain(file);
  });

  it("4: the git config and the git hooks are watched", () => {
    const dir = setup();
    const was = watch(dir);
    git(dir, "config", "alias.zz", "status");
    expect(watchedChange(dir, was)).toContain("config");
    const was2 = watch(dir);
    put(dir, ".claude/git-hooks/pre-push", "#!/bin/sh\nexit 0\n");
    expect(watchedChange(dir, was2)).toContain("pre-push");
  });

  it("4: a normal run with its commit does not change the git config or the hooks", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [() => { put(dir, "work.txt", "good\n"); return { kind: "ok" }; }] });
    expect(answer).toMatchObject({ kind: "done" });
    expect(commits(dir)).toBe(3);
  });
});
