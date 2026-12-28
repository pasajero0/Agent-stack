import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listProblems, type PlantedEntry } from "../../src/planted/list.js";
import { baseProblems } from "../../src/planted/bases.js";
import { addedLines, countOf, lineSpan } from "../../src/planted/place.js";
import { plantedSettings } from "../../src/switchboard/run-config.js";
import { RunError } from "../../src/shared/errors.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tmp(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "planted1-")));
  dirs.push(d);
  return d;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const entry = (over: Partial<Record<keyof PlantedEntry, unknown>> = {}): unknown => ({
  id: "condition-1",
  type: "condition",
  from: "hand",
  base: "b1",
  file: "src/a.ts",
  find: "return x > 1;",
  replace: "return x >= 1;",
  ...over,
});

describe("planted1 list checks", () => {
  it("planted1 AC-9: a valid list gives no problem", () => {
    expect(listProblems([entry(), entry({ id: "boundary-1", type: "boundary", from: "defects.md #12", file: "lib/x.mjs" })])).toEqual([]);
  });

  it("planted1 AC-9: a value that is not a list gives a line", () => {
    expect(listProblems({})).toHaveLength(1);
  });

  it("planted1 AC-9: a missing, empty or non-string field gives a line", () => {
    const { find: _f, ...noFind } = entry() as Record<string, unknown>;
    expect(listProblems([noFind])[0]).toContain("find");
    expect(listProblems([entry({ replace: "" })])[0]).toContain("replace");
    expect(listProblems([entry({ base: 3 })])[0]).toContain("base");
    expect(listProblems([5])).toHaveLength(1);
  });

  it("planted1 AC-9: an unknown type, a double id, a bad from and a bad file each give a line", () => {
    expect(listProblems([entry({ type: "typo" })])).toEqual(["entry condition-1: unknown type"]);
    expect(listProblems([entry(), entry()])).toEqual(["entry condition-1: the id is used twice"]);
    expect(listProblems([entry({ from: "defects.md 12" })])).toHaveLength(1);
    expect(listProblems([entry({ file: "src/a.py" })])).toHaveLength(1);
  });
});

describe("planted1 place helpers", () => {
  it("planted1 AC-9: count, line span and added lines", () => {
    expect(countOf("aXaXa", "a")).toBe(3);
    expect(countOf("abc", "")).toBe(0);
    expect(lineSpan("one\ntwo\nthree\n", "two\nthree")).toEqual({ first: 2, last: 3 });
    expect(lineSpan("one\ntwo\n", "two\n")).toEqual({ first: 2, last: 2 });
    expect(lineSpan("one", "zzz")).toBeUndefined();
    expect([...addedLines("@@ -1,0 +3,2 @@\n+a\n+b\n@@ -9 +12 @@\n+c\n@@ -5,1 +5,0 @@\n-d\n")]).toEqual([3, 4, 12]);
  });
});

/** A repository with a base commit on `main` that adds a function to src/a.ts; `bases/` is git-ignored. */
function fixture(ignore = true): { repo: string; commit: string } {
  const repo = tmp();
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@example.com");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "commit.gpgsign", "false");
  mkdirSync(join(repo, "src"));
  mkdirSync(join(repo, "bases"));
  if (ignore) writeFileSync(join(repo, ".gitignore"), "bases/\n");
  writeFileSync(join(repo, "src", "a.ts"), "const a = 1;\nconst a2 = 1;\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "first");
  writeFileSync(join(repo, "src", "a.ts"), "const a = 1;\nconst a2 = 1;\nfunction f(x) {\n  return x > 1;\n}\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "base");
  return { repo, commit: git(repo, "rev-parse", "HEAD").trim() };
}

function writeBase(repo: string, id: string, commit: string, fileId = id): void {
  writeFileSync(join(repo, "bases", `${id}.json`), JSON.stringify({ id: fileId, commit, task: "t", verify: "v", report: "r" }));
}

const real = (over: Partial<Record<keyof PlantedEntry, unknown>> = {}): PlantedEntry => {
  // The entry helper gives a valid entry; the cast is for the test only.
  return entry(over) as PlantedEntry;
};

describe("planted1 base checks", () => {
  it("planted1 AC-9: a valid base gives no problem", () => {
    const { repo, commit } = fixture();
    writeBase(repo, "b1", commit);
    expect(baseProblems([real()], "bases", repo)).toEqual([]);
  });

  it("planted1 AC-9: a missing or invalid base file gives a line, and a base id that is not its file name gives a line", () => {
    const { repo, commit } = fixture();
    expect(baseProblems([real()], "bases", repo)).toEqual(["base b1: the base file is missing or invalid"]);
    writeFileSync(join(repo, "bases", "b1.json"), "{ not json");
    expect(baseProblems([real()], "bases", repo)).toEqual(["base b1: the base file is missing or invalid"]);
    writeBase(repo, "b1", commit, "other");
    expect(baseProblems([real()], "bases", repo)).toEqual(["base b1: the id in the base file is not its file name"]);
  });

  it("planted1 AC-9: a commit that no branch and no tag reaches gives a line", () => {
    const { repo } = fixture();
    git(repo, "checkout", "-q", "--detach");
    writeFileSync(join(repo, "src", "a.ts"), "lonely\n");
    git(repo, "commit", "-q", "-a", "-m", "lonely");
    const lonely = git(repo, "rev-parse", "HEAD").trim();
    git(repo, "checkout", "-q", "main");
    writeBase(repo, "b1", lonely);
    expect(baseProblems([real()], "bases", repo)).toEqual(["base b1: the commit is reached by no local branch and no tag"]);
  });

  it("planted1 AC-9: a find that is in the file twice gives a line", () => {
    const { repo, commit } = fixture();
    writeBase(repo, "b1", commit);
    const lines = baseProblems([real({ find: "const a" })], "bases", repo);
    expect(lines).toEqual(["base b1, defect condition-1, file src/a.ts: find is in the file 2 times at the base commit, not once"]);
  });

  it("planted1 AC-9: a find in lines the commit did not add gives a line that shows no text", () => {
    const { repo, commit } = fixture();
    writeBase(repo, "b1", commit);
    const lines = baseProblems([real({ find: "const a = 1;" })], "bases", repo);
    expect(lines).toEqual(["base b1, defect condition-1, file src/a.ts: find is in lines that the base commit did not add"]);
    expect(lines.join("\n")).not.toContain("const a = 1;");
  });

  it("planted1 AC-9: a bases folder that git does not ignore gives a line", () => {
    const { repo, commit } = fixture(false);
    writeBase(repo, "b1", commit);
    expect(baseProblems([real()], "bases", repo)).toEqual(["the planted.bases folder is not ignored by git"]);
  });
});

describe("planted1 settings", () => {
  function project(gates: unknown): string {
    const dir = tmp();
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify(gates));
    return dir;
  }

  it("planted1 AC-9: a gates.json with no planted key gives the defaults, and they equal the defaults of the schema", () => {
    const got = plantedSettings(project({ commands: { related: "pnpm vitest related" } }));
    const schema = JSON.parse(readFileSync(join(__dirname, "../../templates/claude/gates.schema.json"), "utf8"));
    const props = schema.properties.planted.properties as Record<string, { default: unknown }>;
    const { related, ...own } = got;
    expect(related).toBe("pnpm vitest related");
    expect(Object.keys(props).sort()).toEqual(Object.keys(own).sort());
    for (const [k, v] of Object.entries(own)) expect(props[k]!.default, k).toEqual(v);
    expect(own).toEqual({ bases: ".claude/tmp/planted/bases", maxUsd: 40, maxMin: 240, lineSlack: 3, prepare: "" });
  });

  it("planted1 AC-9: a bad planted value is refused with a message that names planted.<key>", () => {
    const refused = (planted: unknown): string => {
      try {
        plantedSettings(project({ planted }));
      } catch (e) {
        expect(e).toBeInstanceOf(RunError);
        expect((e as RunError).exitCode).toBe(1);
        return (e as RunError).message;
      }
      return "";
    };
    expect(refused({ maxUsd: -1 })).toContain("planted.maxUsd");
    expect(refused({ maxMin: "x" })).toContain("planted.maxMin");
    expect(refused({ lineSlack: 1.5 })).toContain("planted.lineSlack");
    expect(refused({ bases: 3 })).toContain("planted.bases");
    expect(refused({ prepare: 3 })).toContain("planted.prepare");
    expect(refused({ maxUsd: -1 })).not.toContain("run.");
    expect(plantedSettings(project({ planted: { lineSlack: 0, maxUsd: 5 } })).lineSlack).toBe(0);
  });
});
