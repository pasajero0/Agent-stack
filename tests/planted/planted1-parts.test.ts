import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultFiles } from "../../src/claude/switchboard-default.js";
import { makeCopy, removeCopy, type Copy } from "../../src/planted/copy.js";
import type { PlantedEntry } from "../../src/planted/list.js";
import { reviewerPart } from "../../src/planted/reviewer-part.js";
import { testsPart } from "../../src/planted/tests-part.js";
import { CAUGHT_BY_TESTS, type BaseInput, type DefectRecord } from "../../src/planted/types.js";
import { execFileSync } from "../child-env.js";
import { cleanFakes, fake, valueAfter } from "../runner/role-fixtures.js";

/** One check of the fixture: logs what marker texts the source holds, is red on its marker or on a flag file. */
const CHECK = `import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
const name = process.argv[2];
const MARK = { prepare: "PREPARE_BAD", lint: "LINT_BAD", verify: "VERIFY_BAD", test: "TEST_BAD", related: "REL_BAD" };
const text = ["src/lib.js", "src/solo.js"].map((f) => readFileSync(f, "utf8")).join("\\n");
const seen = (text.match(/[A-Z]+_(?:BAD|HANG)/g) ?? []).join(",");
appendFileSync(join(process.cwd(), "..", "checks.log"), name + ":" + seen + "\\n");
const redFlag = ".claude/" + name + "-red.flag";
if (existsSync(redFlag)) process.exit(3);
if (name === "related" && text.includes("REL_HANG")) await new Promise((r) => setTimeout(r, 20000));
if (text.includes(MARK[name])) process.exit(1);
`;

const LIB_A = "export function add(a, b) {\n  return a + b;\n}\n";
const LIB_B = [
  "export function twice(a) {\n  return a * 2;\n}\n",
  "export function thrice(a) {\n  return a * 3;\n}\n",
  "export function half(a) {\n  return a / 2;\n}\n",
  "export function neg(a) {\n  return -a;\n}\n",
  "export function inc(a) {\n  return a + 1;\n}\n",
  "export function dec(a) {\n  return a - 1;\n}\n",
  "export function sq(a) {\n  return a * a;\n}\n",
].join("");
const REPORT = "REPORT-MARK-91";

interface Fixture {
  real: string;
  bases: Map<string, BaseInput>;
  head: string;
}

const roots: string[] = [];
const copies: Copy[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const c of copies.splice(0)) removeCopy(c);
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  cleanFakes();
});

const git = (dir: string, ...args: string[]): string => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();

function put(dir: string, rel: string, text: string): void {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

/** A real repository: HEAD is above the base commit, which only a branch reaches. `.claude/` and the switchboard are ignored. */
function fixture(opts: { flags?: string[]; checkTimeoutMin?: number } = {}): Fixture {
  const root = mkdtempSync(join(tmpdir(), "planted1-parts-"));
  roots.push(root);
  const real = join(root, "real");
  const commands = { lint: "node .claude/check.mjs lint", test: "node .claude/check.mjs test", related: "node .claude/check.mjs related {files}" };
  mkdirSync(real);
  put(real, ".gitignore", ".claude/\n.agents/switchboard/\n");
  put(real, "src/lib.js", LIB_A);
  put(real, "src/solo.js", "export const solo = 1;\n");
  put(real, "tests/lib.test.js", 'import { add } from "../src/lib.js";\nif (add(1, 2) !== 3) throw new Error("add");\n');
  put(real, ".claude/check.mjs", CHECK);
  put(real, ".claude/agents/code-reviewer.md", "---\nname: code-reviewer\n---\nRules of the reviewer.\n");
  put(real, ".claude/skills/portability/SKILL.md", "---\nname: portability\n---\n## Known differences\n\nNone.\n");
  put(
    real,
    ".claude/gates.json",
    JSON.stringify({
      commands,
      testGlobs: ["tests/*"],
      run: { checkTimeoutMin: opts.checkTimeoutMin ?? 1 },
      planted: { prepare: "node .claude/check.mjs prepare" },
    }),
  );
  for (const f of defaultFiles(commands)) put(real, f.path, f.content);
  for (const flag of opts.flags ?? []) put(real, `.claude/${flag}-red.flag`, "x");
  // Left out of the copy: the runs of the tools and the settings of this machine.
  put(real, ".claude/tmp/old-run.json", "{}");
  put(real, ".claude/settings.local.json", "{}");
  git(real, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git(real, "config", k!, v!);
  git(real, "add", "-A");
  git(real, "commit", "-q", "-m", "chore: start");
  git(real, "checkout", "-q", "-b", "feat/base");
  put(real, "src/lib.js", LIB_A + LIB_B);
  put(real, "src/solo.js", "export const solo = 1;\nexport const solo2 = 2;\n");
  git(real, "add", "-A");
  git(real, "commit", "-q", "-m", "feat: the base");
  const commit = git(real, "rev-parse", "HEAD");
  put(real, "src/lib.js", (LIB_A + LIB_B).replace("return a * a;", "return a ** 2;"));
  git(real, "add", "-A");
  git(real, "commit", "-q", "-m", "refactor: later");
  const base: BaseInput = { id: "base1", commit, task: "Add the helpers.", verify: "node .claude/check.mjs verify", report: REPORT };
  return { real, bases: new Map([["base1", base]]), head: git(real, "rev-parse", "HEAD") };
}

const entry = (id: string, find: string, replace: string, file = "src/lib.js"): PlantedEntry => ({ id, type: "condition", from: "hand", base: "base1", file, find, replace });
const LINT = entry("condition-1", "return a * 2;", "return a * 2; /* LINT_BAD */");
const VERIFY = entry("condition-2", "return a * 3;", "return a * 3; /* VERIFY_BAD */");
const TEST = entry("condition-3", "return a / 2;", "return a / 2; /* TEST_BAD */");
const REL_ONLY = entry("condition-4", "return -a;", "return -a; /* REL_BAD */");
const SURVIVES = entry("condition-5", "return a + 1;", "return a + 2;");
const SURVIVES_2 = entry("condition-6", "return a - 1;", "return a - 2;");
const HANGS = entry("condition-7", "return a - 1;", "return a - 1; /* REL_HANG */");
const NO_IMPORTER = entry("condition-8", "solo2 = 2", "solo2 = 3", "src/solo.js");
const STALE = entry("condition-9", "return a * a;", "return a * a + 1;");

const logOf = (c: Copy): string[] => readFileSync(join(c.dir, "checks.log"), "utf8").trim().split("\n");
const outcomes = (r: DefectRecord[]): string[] => r.map((x) => x.tests?.outcome ?? (x.stale === true ? "stale" : "none"));

function copyOf(f: Fixture): Copy {
  const c = makeCopy(f.real);
  copies.push(c);
  return c;
}

const run = (c: Copy, f: Fixture, entries: PlantedEntry[]): Promise<DefectRecord[]> => testsPart({ copy: c, entries, bases: f.bases, runId: "r-test" });

/** Every file of `dir` outside `.git`, with its text. */
function walk(dir: string, at = ""): string[] {
  return readdirSync(join(dir, at), { withFileTypes: true }).flatMap((d) => {
    const rel = at === "" ? d.name : `${at}/${d.name}`;
    if (rel === ".git") return [];
    return d.isDirectory() ? walk(dir, rel) : [`${rel}\n${readFileSync(join(dir, rel), "utf8")}`];
  });
}

/** What AC-2 says must not change in the real repository. */
const snapshot = (dir: string): unknown => ({
  head: git(dir, "rev-parse", "HEAD"),
  index: git(dir, "ls-files", "-s"),
  tracked: git(dir, "ls-files"),
  untracked: git(dir, "ls-files", "--others", "--exclude-standard"),
  files: walk(dir).sort(),
  worktrees: existsSync(join(dir, ".git", "worktrees")),
});

const review = (findings: { severity: string }[]): unknown => ({
  output: { spec: "pass", quality: findings.some((f) => f.severity === "critical") ? "fail" : "pass", verifyProves: true, findings },
});

/** The reviewer part with the fake `claude` that gives `responses`, then a passing answer. */
async function reviewed(f: Fixture, c: Copy, entries: PlantedEntry[], responses: unknown[] = []) {
  const fk = fake(responses);
  const records = await reviewerPart({ copy: c, entries, bases: f.bases, runId: "r-test", env: { ...fk.env, FAKE_CLAUDE_DEFAULT_REVIEW: "1" } });
  return { records, log: fk.log() };
}

describe("planted1: the copy", () => {
  it("planted1 AC-2: the copy is under os.tmpdir(), the real tree stays as it was, and the copy is removed", async () => {
    const f = fixture();
    const before = snapshot(f.real);
    const c = makeCopy(f.real);
    expect(realpathSync(c.dir).startsWith(realpathSync(tmpdir()) + sep)).toBe(true);
    expect(git(c.repo, "rev-parse", "HEAD")).toBe(f.head);
    expect(c.calls.startsWith(c.repo)).toBe(false);
    expect(existsSync(join(c.repo, ".claude/check.mjs"))).toBe(true);
    expect(existsSync(join(c.repo, ".agents/switchboard/workflows.json"))).toBe(true);
    expect(existsSync(join(c.repo, ".claude/tmp"))).toBe(false);
    expect(existsSync(join(c.repo, ".claude/settings.local.json"))).toBe(false);
    copies.push(c);
    await run(c, f, [LINT, SURVIVES]);
    await reviewed(f, c, [LINT]);
    expect(statSync(c.dir).isDirectory()).toBe(true);
    removeCopy(c);
    expect(existsSync(c.dir)).toBe(false);
    expect(snapshot(f.real)).toEqual(before);
  });
});

describe("planted1: the tests part", () => {
  it("planted1 AC-3: the checks run in order on the clean copy and on each defect, the first red check stops, no model starts", async () => {
    const f = fixture();
    const c = copyOf(f);
    const fk = fake([]);
    vi.stubEnv("AGENT_STACK_CLAUDE", fk.env["AGENT_STACK_CLAUDE"] ?? "");
    vi.stubEnv("FAKE_CLAUDE_LOG", fk.env["FAKE_CLAUDE_LOG"] ?? "");
    vi.stubEnv("FAKE_CLAUDE_SCRIPT", fk.env["FAKE_CLAUDE_SCRIPT"] ?? "");
    const records = await run(c, f, [LINT, VERIFY, TEST]);
    expect(outcomes(records)).toEqual(["lint", "verify", "test"]);
    // Each line shows the markers in the source at that time: the marker of an earlier defect is gone.
    expect(logOf(c)).toEqual([
      "prepare:", "lint:", "verify:", "test:",
      "lint:LINT_BAD",
      "lint:VERIFY_BAD", "verify:VERIFY_BAD",
      "lint:TEST_BAD", "verify:TEST_BAD", "test:TEST_BAD",
    ]);
    expect(git(c.repo, "rev-parse", "HEAD")).toBe(f.head);
    expect(git(c.repo, "status", "--porcelain")).toBe("");
    expect(fk.log()).toHaveLength(0);
  });

  it("planted1 AC-4: a survivor of the three checks is `related only` when red, else `survived`; none is caught", async () => {
    const f = fixture();
    const c = copyOf(f);
    const records = await run(c, f, [REL_ONLY, SURVIVES, SURVIVES_2]);
    expect(outcomes(records)).toEqual(["related only", "survived", "survived"]);
    expect(records.some((r) => CAUGHT_BY_TESTS.some((o) => o === r.tests?.outcome))).toBe(false);
    // The clean run of `related` comes once for the file, before the first related check of a defect.
    const related = logOf(c).filter((l) => l.startsWith("related:"));
    expect(related).toEqual(["related:", "related:REL_BAD", "related:", "related:"]);
  });

  it("planted1 AC-4: a related check that stops at its time limit is `survived` with the note `related timeout`", async () => {
    const f = fixture({ checkTimeoutMin: 0.03 });
    const c = copyOf(f);
    const [record] = await run(c, f, [HANGS]);
    expect(record?.tests).toEqual({ outcome: "survived", note: "related timeout" });
  });

  it("planted1 AC-4: a red clean run of `related` gives `survived` with `baseline red: related`, never `related only`", async () => {
    const f = fixture({ flags: ["related"] });
    const c = copyOf(f);
    const records = await run(c, f, [REL_ONLY]);
    expect(records[0]?.tests).toEqual({ outcome: "survived", note: "baseline red: related" });
    expect(logOf(c).filter((l) => l.startsWith("related:"))).toHaveLength(1);
  });

  it("planted1 AC-15: a file with no direct importer is `survived` with the note `no related test`", async () => {
    const f = fixture();
    const c = copyOf(f);
    const records = await run(c, f, [NO_IMPORTER]);
    expect(records[0]?.tests).toEqual({ outcome: "survived", note: "no related test" });
    expect(logOf(c).some((l) => l.startsWith("related:"))).toBe(false);
  });
});

describe("planted1: a red check on the clean copy", () => {
  const cases: { flag: string; note: string }[] = [
    { flag: "prepare", note: "baseline red: planted.prepare (exit 3)" },
    { flag: "lint", note: "baseline red: lint (exit 3)" },
    { flag: "test", note: "baseline red: test (exit 3)" },
    { flag: "verify", note: "baseline red: verify base1" },
  ];
  for (const { flag, note } of cases) {
    it(`planted1 AC-10: a red ${flag} on the clean copy plants no defect, and the reviewer part goes on`, async () => {
      const f = fixture({ flags: [flag] });
      const c = copyOf(f);
      const records = await run(c, f, [LINT]);
      expect(records[0]?.tests).toEqual({ outcome: "baseline red", note });
      expect(logOf(c).join("\n")).not.toMatch(/_BAD/);
      const after = await reviewed(f, c, [LINT]);
      expect(after.log).toHaveLength(2);
      expect(after.records[0]?.report?.outcome).toBe("missed");
    });
  }

  it("planted1 AC-10: a stale entry is not planted, and the reviewer part goes on", async () => {
    const f = fixture();
    const c = copyOf(f);
    const records = await run(c, f, [STALE, LINT]);
    expect(records[0]).toMatchObject({ id: "condition-9", stale: true });
    expect(records[0]?.tests).toBeUndefined();
    expect(records[1]?.tests?.outcome).toBe("lint");
    const after = await reviewed(f, c, [STALE]);
    expect(after.log).toHaveLength(2);
    expect(after.records[0]?.report?.outcome).toBe("missed");
  });
});

describe("planted1: the reviewer part", () => {
  it("planted1 AC-5: two calls for each defect, with the report first for an odd number, on the base commit with the defect", async () => {
    const f = fixture();
    const c = copyOf(f);
    const { records, log } = await reviewed(f, c, [LINT, VERIFY]);
    expect(log).toHaveLength(4);
    const withReport = log.map((l) => l.prompt.includes(REPORT));
    expect(withReport).toEqual([true, false, false, true]);
    expect(log.map((l) => l.prompt.includes("(no report)"))).toEqual([false, true, true, false]);
    expect(valueAfter(log[0]?.argv ?? [], "--model")).toBe("opus");
    expect(log[0]?.prompt).toContain("LINT_BAD");
    expect(log[2]?.prompt).toContain("VERIFY_BAD");
    expect(records.map((r) => [r.report?.outcome, r.noReport?.outcome])).toEqual([["missed", "missed"], ["missed", "missed"]]);
    expect(git(c.repo, "rev-parse", "HEAD")).toBe(f.head);
    expect(git(c.repo, "status", "--porcelain")).toBe("");
  });

  it("planted1 AC-6: the findings of the call record decide the outcome, and a record keeps no text", async () => {
    const f = fixture();
    const c = copyOf(f);
    const at = { file: "src/lib.js", line: 6 };
    const { records } = await reviewed(f, c, [LINT], [
      review([{ severity: "critical", text: "SECRET-WORDS", ...at }, { severity: "critical", text: "SECRET-WORDS", file: "src/solo.js", line: 1 }]),
      review([{ severity: "warning", text: "SECRET-WORDS", ...at }]),
    ]);
    expect(records[0]?.report).toMatchObject({ outcome: "caught", otherCritical: 1 });
    expect(records[0]?.noReport).toMatchObject({ outcome: "named", otherCritical: 0 });
    expect(JSON.stringify(records)).not.toContain("SECRET-WORDS");
  });

  it("planted1 AC-13: a call whose answer does not parse is `no answer` with its reason, and the other call goes on", async () => {
    const f = fixture();
    const c = copyOf(f);
    const bad = { output: { nonsense: true }, costUsd: 0.02 };
    const { records } = await reviewed(f, c, [LINT], [bad, bad]);
    expect(records[0]?.report?.outcome).toBe("no answer");
    expect(records[0]?.report?.note).toMatch(/blocked/);
    expect(records[0]?.report?.costUsd).toBeGreaterThan(0);
    expect(records[0]?.noReport?.outcome).toBe("missed");
  });
});
