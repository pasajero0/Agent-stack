/**
 * Brief 14, point 2: a role does not delete or rename a file. After the call of a role that may write, the program puts each
 * ordinary file that the call deleted back from the base (in the tree and in the index) and says so in a warning. Old tests,
 * check configs and manifests keep their own stop. A `run` step that deletes (a generator) is not touched.
 */
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GATES, committedFiles, git, pipelines, play, put, repo, type Play } from "../runner/cycle-fixtures.js";
import { cleanProjects, copy, ROLES, type Json } from "../runner/fixtures.js";
import { cleanFakes } from "../runner/role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const CODE_ONLY = pipelines([{ step: "code", role: "implementer" }, { step: "commit" }], { attempts: 1 });
const TWO_CALLS = pipelines([{ step: "code", role: "implementer" }, { step: "more", role: "implementer" }, { step: "commit" }], { attempts: 1 });

function setup(over: { pipelines?: Json; gates?: Json; files?: Record<string, string> } = {}): string {
  const dir = repo({ gates: over.gates ?? copy(GATES), pipelines: over.pipelines ?? CODE_ONLY });
  const roles = { implementer: { ...ROLES.implementer, writes: ["code", "new-tests", "docs"] }, "code-reviewer": ROLES["code-reviewer"] };
  put(dir, ".agents/switchboard/roles.json", JSON.stringify(roles));
  for (const [rel, text] of Object.entries({ "src/x.ts": "export const x = 1;\n", "docs/a.md": "a\n", ...over.files })) put(dir, rel, text);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: old files");
  return dir;
}

/** The change of a role, and a file of real work, so that the commit has something to hold. */
const does = (change: (dir: string) => void, dir: string): Play => () => {
  change(dir);
  put(dir, "work.txt", "good\n");
  return { kind: "ok" };
};

const X = "export const x = 1;\n";
const warningsOf = (a: Awaited<ReturnType<typeof play>>["answer"]): string[] => (a.kind === "refused" || a.kind === "aborted" ? [] : a.warnings);
const reasonOf = (a: Awaited<ReturnType<typeof play>>["answer"]): string => (a.kind === "stop" ? a.reason : "");
const back = (path: string): string => `the role "implementer" deleted ${path}: the file was put back; to delete it, a human does it at the end`;

describe("a role does not delete a file: the program puts it back", () => {
  it("an ordinary file that is gone is back, with its text, and the commit does not hold the deletion", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does((d) => rmSync(join(d, "src/x.ts")), dir)] });
    expect(answer.kind).toBe("done");
    expect(warningsOf(answer)).toContain(back("src/x.ts"));
    expect(readFileSync(join(dir, "src/x.ts"), "utf8")).toBe(X);
    expect(committedFiles(dir)).toEqual(["work.txt"]);
    expect(git(dir, "status", "--porcelain")).toBe("");
  });

  it("a file that the role removed with git rm is back in the index too", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does((d) => git(d, "rm", "-q", "src/x.ts"), dir)] });
    expect(answer.kind).toBe("done");
    expect(git(dir, "ls-files", "src/x.ts")).toBe("src/x.ts");
    expect(warningsOf(answer)).toContain(back("src/x.ts"));
    expect(committedFiles(dir)).toEqual(["work.txt"]);
  });

  it("the mode of the file is back too", async () => {
    const dir = setup({ files: { "bin/run.sh": "#!/bin/sh\n" } });
    chmodSync(join(dir, "bin/run.sh"), 0o755);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: mode");
    const { answer } = await play(dir, { implementer: [does((d) => rmSync(join(d, "bin/run.sh")), dir)] });
    expect(answer.kind).toBe("done");
    expect(statSync(join(dir, "bin/run.sh")).mode & 0o111).not.toBe(0);
  });

  it("a documentation file that is gone is back too", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does((d) => rmSync(join(d, "docs/a.md")), dir)] });
    expect(warningsOf(answer)).toContain(back("docs/a.md"));
    expect(readFileSync(join(dir, "docs/a.md"), "utf8")).toBe("a\n");
  });

  it("a rename: the old file is back, the new file stays", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does((d) => renameSync(join(d, "src/x.ts"), join(d, "src/y.ts")), dir)] });
    expect(answer.kind).toBe("done");
    expect(existsSync(join(dir, "src/x.ts"))).toBe(true);
    expect(existsSync(join(dir, "src/y.ts"))).toBe(true);
    expect(warningsOf(answer)).toContain(back("src/x.ts"));
    expect(warningsOf(answer).filter((w) => w.includes("src/y.ts"))).toEqual([]);
    expect(committedFiles(dir).sort()).toEqual(["src/y.ts", "work.txt"]);
  });

  it("one warning for each file", async () => {
    const dir = setup();
    const { answer } = await play(dir, { implementer: [does((d) => { rmSync(join(d, "src/x.ts")); rmSync(join(d, "docs/a.md")); }, dir)] });
    expect(warningsOf(answer).filter((w) => w.includes("was put back"))).toHaveLength(2);
  });

  it("a file that an earlier call changed is put back with the text of that call, and it is committed", async () => {
    const dir = setup({ pipelines: TWO_CALLS });
    const { answer } = await play(dir, {
      implementer: [does((d) => put(d, "src/x.ts", "export const x = 2;\n"), dir), does((d) => rmSync(join(d, "src/x.ts")), dir)],
    });
    expect(answer.kind).toBe("done");
    expect(readFileSync(join(dir, "src/x.ts"), "utf8")).toBe("export const x = 2;\n");
    expect(warningsOf(answer)).toContain(back("src/x.ts"));
    expect(committedFiles(dir)).toContain("src/x.ts");
    expect(git(dir, "show", "HEAD:src/x.ts")).toBe("export const x = 2;");
  });

  it("a file that an earlier call made is the role's own: its removal by a later call is not put back", async () => {
    const dir = setup({ pipelines: TWO_CALLS });
    const { answer } = await play(dir, {
      implementer: [does((d) => put(d, "tmp-new.txt", "x\n"), dir), does((d) => rmSync(join(d, "tmp-new.txt")), dir)],
    });
    expect(answer.kind).toBe("done");
    expect(existsSync(join(dir, "tmp-new.txt"))).toBe(false);
    expect(warningsOf(answer).filter((w) => w.includes("was put back"))).toEqual([]);
    expect(committedFiles(dir)).not.toContain("tmp-new.txt");
  });

  it("an old test that is deleted keeps its own stop, and is not put back", async () => {
    const dir = setup({ files: { "a.test.js": "it('a', () => {});\n" } });
    const { answer } = await play(dir, { implementer: [does((d) => rmSync(join(d, "a.test.js")), dir)] });
    expect(answer).toMatchObject({ kind: "stop", name: "old-test" });
    expect(reasonOf(answer)).toContain("deleted old test file a.test.js");
    expect(existsSync(join(dir, "a.test.js"))).toBe(false);
  });

  it("a check config that is deleted keeps its own line, and is not put back", async () => {
    const dir = setup({ files: { "knip.json": "{}\n" } });
    const { answer } = await play(dir, { implementer: [does((d) => rmSync(join(d, "knip.json")), dir)] });
    expect(reasonOf(answer)).toContain("deleted check config knip.json");
    expect(existsSync(join(dir, "knip.json"))).toBe(false);
  });

  it("a file that is back is no longer among the changes: a role that may write only docs does not get blocked for it", async () => {
    const dir = setup();
    const roles = { implementer: { ...ROLES.implementer, writes: ["docs"] }, "code-reviewer": ROLES["code-reviewer"] };
    put(dir, ".agents/switchboard/roles.json", JSON.stringify(roles));
    const { answer } = await play(dir, { implementer: [() => { rmSync(join(dir, "src/x.ts")); put(dir, "docs/new.md", "n\n"); return { kind: "ok" }; }] });
    expect(answer.kind).toBe("done");
  });

  it("a put-back that fails stops the step as blocked, with the path and the reason of git", async () => {
    const dir = setup();
    try {
      const { answer } = await play(dir, {
        implementer: [does((d) => { rmSync(join(d, "src/x.ts")); chmodSync(join(d, "src"), 0o500); }, dir)],
      });
      expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
      expect(reasonOf(answer)).toContain("src/x.ts");
      expect(reasonOf(answer)).toContain("could not be put back");
    } finally {
      chmodSync(join(dir, "src"), 0o700);
    }
  });

  it("a manifest that no manifest rule reports is put back as an ordinary file", async () => {
    const dir = setup({ files: { "packages/t/package.json": '{"name":"t","main":"i.ts"}\n' } });
    const { answer } = await play(dir, { implementer: [does((d) => rmSync(join(d, "packages/t/package.json")), dir)] });
    expect(answer.kind).toBe("done");
    expect(warningsOf(answer)).toContain(back("packages/t/package.json"));
    expect(existsSync(join(dir, "packages/t/package.json"))).toBe(true);
  });

  it("a manifest with scripts keeps its stop, and is not put back", async () => {
    const dir = setup({ files: { "packages/t/package.json": '{"name":"t","scripts":{"build":"x"}}\n' } });
    const { answer } = await play(dir, { implementer: [does((d) => rmSync(join(d, "packages/t/package.json")), dir)] });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(reasonOf(answer)).toContain("deleted script build");
    expect(existsSync(join(dir, "packages/t/package.json"))).toBe(false);
  });
});

/** The generator of the test removes a file with node, so that no shell delete runs here. */
const CLEAN = 'import { rmSync } from "node:fs";\nrmSync("src/x.ts", { force: true });\n';

describe("a run step that deletes is not touched", () => {
  function withCommand(script: string, order: "before" | "after"): string {
    const gates = copy(GATES);
    gates.commands.clean = "node clean.mjs";
    gates.run.allowedCommands.push("node clean.mjs");
    const steps =
      order === "after"
        ? [{ step: "code", role: "implementer" }, { step: "clean", run: ["clean"] }, { step: "commit" }]
        : [{ step: "clean", run: ["clean"] }, { step: "code", role: "implementer" }, { step: "commit" }];
    return setup({ gates, pipelines: pipelines(steps, { attempts: 1 }), files: { "clean.mjs": script } });
  }

  it("a generator that cleans its folder after the role: done, the file stays gone", async () => {
    const dir = withCommand(CLEAN, "after");
    const { answer } = await play(dir, { implementer: [does(() => undefined, dir)] });
    expect(answer.kind).toBe("done");
    expect(existsSync(join(dir, "src/x.ts"))).toBe(false);
    expect(committedFiles(dir)).toContain("src/x.ts");
  });

  it("a file that a run step removed before the role is not the role's doing", async () => {
    const dir = withCommand(CLEAN, "before");
    const { answer } = await play(dir, { implementer: [does(() => undefined, dir)] });
    expect(answer.kind).toBe("done");
    expect(existsSync(join(dir, "src/x.ts"))).toBe(false);
    expect(warningsOf(answer).filter((w) => w.includes("was put back"))).toEqual([]);
    expect(committedFiles(dir)).toContain("src/x.ts");
  });
});
