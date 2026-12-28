import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultFiles } from "../../src/claude/switchboard-default.js";
import { plantedCommand, type PlantedIo } from "../../src/commands/planted.js";
import { makeRedactor } from "../../src/planted/redact.js";
import { toolVersion } from "../../src/shared/tool-version.js";
import { execFileSync } from "../child-env.js";
import { cleanFakes, fake } from "../runner/role-fixtures.js";

const TASK_MARK = "TASK-MARK-7731";
const VERIFY_MARK = "VERIFY-MARK-7731";
const REPORT_MARK = "REPORT-MARK-7731";

/** One check of the fixture: red on its marker text; `<name>-hang.flag` makes it write its pid to `started` and wait. */
const checkScript = (started: string): string => `import { existsSync, readFileSync, writeFileSync } from "node:fs";
const name = process.argv[2];
const text = readFileSync("src/lib.js", "utf8");
const flag = ".claude/" + name + "-hang.flag";
if (existsSync(flag)) {
  writeFileSync(${JSON.stringify(started)}, String(process.pid));
  await new Promise((r) => setTimeout(r, 30000));
}
if (text.includes(name.toUpperCase() + "_BAD")) process.exit(1);
`;

const LIB_A = "export function add(a, b) {\n  return a + b;\n}\n";
const LIB_B = "export function twice(a) {\n  return a * 2;\n}\nexport function inc(a) {\n  return a + 1;\n}\n";

interface Fixture {
  real: string;
  root: string;
  started: string;
  head: string;
}

const roots: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  cleanFakes();
});

const git = (dir: string, ...args: string[]): string => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();

function put(dir: string, rel: string, text: string): void {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

const LINT = { id: "condition-1", type: "condition", from: "hand", base: "base1", file: "src/lib.js", find: "return a * 2;", replace: "return a * 2; /* LINT_BAD */" };

/** A real repository: HEAD is above the base commit, which a branch reaches; the bases folder is ignored; one planted defect. */
function fixture(opts: { planted?: Record<string, unknown>; list?: unknown } = {}): Fixture {
  const root = mkdtempSync(join(tmpdir(), "planted1-measure-"));
  roots.push(root);
  const real = join(root, "real");
  const started = join(root, "started");
  const commands = { lint: "node .claude/check.mjs lint", test: "node .claude/check.mjs test", related: "node .claude/check.mjs related {files}" };
  mkdirSync(real);
  put(real, ".gitignore", ".claude/\n.agents/switchboard/\n");
  put(real, "src/lib.js", LIB_A);
  put(real, "tests/lib.test.js", 'import { add } from "../src/lib.js";\nif (add(1, 2) !== 3) throw new Error("add");\n');
  put(real, ".claude/check.mjs", checkScript(started));
  put(real, ".claude/agents/code-reviewer.md", "---\nname: code-reviewer\n---\nRules of the reviewer.\n");
  put(real, ".claude/skills/portability/SKILL.md", "---\nname: portability\n---\n## Known differences\n\nNone.\n");
  put(real, ".claude/gates.json", JSON.stringify({ commands, testGlobs: ["tests/*"], run: { checkTimeoutMin: 1 }, planted: { prepare: "node .claude/check.mjs prepare", ...opts.planted } }));
  for (const f of defaultFiles(commands)) put(real, f.path, f.content);
  git(real, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git(real, "config", k!, v!);
  git(real, "add", "-A");
  git(real, "commit", "-q", "-m", "chore: start");
  git(real, "checkout", "-q", "-b", "feat/base");
  put(real, "src/lib.js", LIB_A + LIB_B);
  git(real, "add", "-A");
  git(real, "commit", "-q", "-m", "feat: the base");
  const commit = git(real, "rev-parse", "HEAD");
  put(real, "src/lib.js", (LIB_A + LIB_B).replace("return a + 1;", "return 1 + a;"));
  git(real, "add", "-A");
  git(real, "commit", "-q", "-m", "refactor: later");
  const verify = `node .claude/check.mjs verify # ${VERIFY_MARK}`;
  const base = { id: "base1", commit, task: `Add the helpers. ${TASK_MARK}`, verify, report: `The report.\n${REPORT_MARK}\nDone.` };
  put(real, ".claude/tmp/planted/bases/base1.json", JSON.stringify(base));
  put(real, "evals/planted/defects.json", JSON.stringify(opts.list ?? [LINT]));
  return { real, root, started, head: git(real, "rev-parse", "HEAD") };
}

/** The copies go into a folder of this test only, so a test counts them without a race with other test files. */
function ownTmp(): string {
  const dir = mkdtempSync(join(tmpdir(), "planted1-own-"));
  roots.push(dir);
  vi.stubEnv("TMPDIR", dir);
  return dir;
}

const review = (): unknown => ({ output: { spec: "pass", quality: "pass", verifyProves: true, findings: [] } });

interface Ran {
  code: number;
  lines: string[];
  log: () => { prompt: string }[];
  asked: string[];
}

/** Runs the command with a fake `claude`, a captured output and the terminal and answer of the test. */
async function ran(f: Fixture, o: { yes?: boolean; tty?: boolean; answer?: string; responses?: unknown[]; io?: PlantedIo } = {}): Promise<Ran> {
  const fk = fake(o.responses ?? []);
  const lines: string[] = [];
  const asked: string[] = [];
  const io: PlantedIo = {
    projectDir: f.real,
    out: (l) => lines.push(l),
    tty: o.tty ?? false,
    ask: (q) => {
      asked.push(q);
      return Promise.resolve(o.answer ?? "");
    },
    env: { ...fk.env, FAKE_CLAUDE_DEFAULT_REVIEW: "1" },
    now: () => 1_800_000_000_000,
    ...o.io,
  };
  const code = await plantedCommand(o.yes === true ? { yes: true } : {}, io);
  return { code, lines, log: fk.log, asked };
}

const RESULTS = "evals/planted/results";

/** Every file of `dir` outside `.git` and the results folder, with its text. */
function walk(dir: string, at = ""): string[] {
  return readdirSync(join(dir, at), { withFileTypes: true }).flatMap((d) => {
    const rel = at === "" ? d.name : `${at}/${d.name}`;
    if (rel === ".git" || rel === RESULTS) return [];
    return d.isDirectory() ? walk(dir, rel) : [`${rel}\n${readFileSync(join(dir, rel), "utf8")}`];
  });
}

/** What AC-2 says must not change in the real repository, apart from the results folder. */
const snapshot = (dir: string): unknown => ({
  head: git(dir, "rev-parse", "HEAD"),
  index: git(dir, "ls-files", "-s"),
  tracked: git(dir, "ls-files"),
  untracked: git(dir, "ls-files", "--others", "--exclude-standard").split("\n").filter((l) => !l.startsWith(RESULTS)),
  files: walk(dir).sort(),
  worktrees: existsSync(join(dir, ".git", "worktrees")),
});

const resultFiles = (f: Fixture): string[] => (existsSync(join(f.real, RESULTS)) ? readdirSync(join(f.real, RESULTS)).sort() : []);
const readResult = (f: Fixture, name: string): Record<string, unknown> => JSON.parse(readFileSync(join(f.real, RESULTS, name), "utf8")) as Record<string, unknown>;
const copies = (dir: string): string[] => readdirSync(dir).filter((n) => n.startsWith("agent-stack-planted-"));

async function until(cond: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const ESTIMATE = "planted: 1 defects, 1 bases, 2 reviewer calls, about $1.00 and 7 min (limits $40, 240 min)";

describe("planted1: the start", () => {
  it("planted1 AC-1: the estimate line is printed, a `y` answer starts, `--yes` starts with no question", async () => {
    const tmp = ownTmp();
    const f = fixture();
    const yes = await ran(f, { tty: true, answer: "y" });
    expect(yes.lines[0]).toBe(ESTIMATE);
    expect(yes.asked).toEqual(["Start? [y/N] "]);
    expect(yes.code).toBe(0);
    expect(yes.log()).toHaveLength(2);
    const flag = await ran(f, { yes: true, tty: false, io: { ask: () => Promise.reject(new Error("asked")) } });
    expect(flag.lines[0]).toBe(ESTIMATE);
    expect(flag.asked).toEqual([]);
    expect(flag.code).toBe(0);
    expect(flag.log()).toHaveLength(2);
    expect(copies(tmp)).toEqual([]);
  });

  it("planted1 AC-9: no terminal and no --yes, an answer n, an estimate above planted.maxUsd and a list problem each give one line and exit 1, with no copy and no call", async () => {
    const tmp = ownTmp();
    const f = fixture();
    const cases: { name: string; fixture: Fixture; opts: Parameters<typeof ran>[1]; line: RegExp }[] = [
      { name: "no terminal", fixture: f, opts: { tty: false }, line: /^not started/ },
      { name: "answer n", fixture: f, opts: { tty: true, answer: "n" }, line: /^not started$/ },
      { name: "estimate", fixture: fixture({ planted: { maxUsd: 0.5 } }), opts: { yes: true }, line: /^refused: the estimate \$1\.00 is above planted\.maxUsd \$0\.5$/ },
      { name: "list", fixture: fixture({ list: [{ ...LINT, type: "nonsense" }] }), opts: { yes: true }, line: /unknown type/ },
    ];
    for (const c of cases) {
      const r = await ran(c.fixture, c.opts);
      const last = r.lines[r.lines.length - 1] ?? "";
      expect(r.code, c.name).toBe(1);
      expect(last, c.name).toMatch(c.line);
      expect(r.lines.filter((l) => c.line.test(l)), c.name).toHaveLength(1);
      expect(r.log(), c.name).toHaveLength(0);
      expect(copies(tmp), c.name).toEqual([]);
      expect(resultFiles(c.fixture), c.name).toEqual([]);
    }
  });
});

describe("planted1: a whole measure", () => {
  it("planted1 AC-2: the real tree is as before plus only the new results file, and the copy is gone", async () => {
    const tmp = ownTmp();
    const f = fixture();
    const before = snapshot(f.real);
    const r = await ran(f, { yes: true });
    expect(r.code).toBe(0);
    expect(snapshot(f.real)).toEqual(before);
    expect(resultFiles(f)).toHaveLength(1);
    expect(git(f.real, "ls-files", "--others", "--exclude-standard")).toContain(RESULTS);
    expect(copies(tmp)).toEqual([]);
  });

  it("planted1 AC-7: a complete measure prints the table and writes the results file; a second one in the same second writes -2", async () => {
    ownTmp();
    const f = fixture();
    const first = await ran(f, { yes: true });
    expect(first.code).toBe(0);
    const at = new Date(1_800_000_000_000);
    const two = (n: number): string => String(n).padStart(2, "0");
    const name = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.json`;
    expect(first.lines).toContain(`results: ${RESULTS}/${name}`);
    expect(first.lines.some((l) => l.startsWith("tests by check:"))).toBe(true);
    expect(first.lines.some((l) => l.startsWith("paired:"))).toBe(true);
    expect(first.lines.some((l) => l.startsWith("condition"))).toBe(true);
    const doc = readResult(f, name);
    expect(doc).toMatchObject({ version: 1, complete: true, reason: null, agentStack: toolVersion(), commit: f.head.slice(0, 7), limits: { maxUsd: 40, maxMin: 240 } });
    expect(typeof doc["dirty"]).toBe("boolean");
    expect(doc["defects"]).toHaveLength(1);
    expect(doc["defects"]).toMatchObject([{ id: "condition-1", tests: { outcome: "lint" }, report: { outcome: "missed" }, noReport: { outcome: "missed" } }]);
    expect(doc["rows"]).toHaveLength(7);
    const second = await ran(f, { yes: true });
    expect(second.code).toBe(0);
    expect(second.lines).toContain(`results: ${RESULTS}/${name.replace(".json", "-2.json")}`);
    expect(resultFiles(f)).toEqual([name.replace(".json", "-2.json"), name].sort());
  });
});

describe("planted1: the limits and the abort", () => {
  it("planted1 AC-11: a small planted.maxUsd stops the measure with `limit: planted.maxUsd`, exit 2", async () => {
    const tmp = ownTmp();
    const f = fixture({ planted: { maxUsd: 1.2 } });
    const dear = { output: (review() as { output: unknown }).output, costUsd: 0.8 };
    const r = await ran(f, { yes: true, responses: [dear, dear] });
    expect(r.code).toBe(2);
    expect(r.log()).toHaveLength(1);
    const [name] = resultFiles(f);
    expect(readResult(f, name ?? "")).toMatchObject({ complete: false, reason: "limit: planted.maxUsd", costUsd: 0.8 });
    expect(r.lines.some((l) => l.startsWith("tests by check:"))).toBe(true);
    expect(copies(tmp)).toEqual([]);
  });

  it("planted1 AC-11: a clock past planted.maxMin stops the measure with `limit: planted.maxMin`, exit 2, and starts nothing", async () => {
    const tmp = ownTmp();
    const f = fixture({ planted: { maxMin: 1 } });
    let calls = 0;
    const now = (): number => (calls++ === 0 ? 0 : 3_600_000);
    const r = await ran(f, { yes: true, io: { now } });
    expect(r.code).toBe(2);
    expect(r.log()).toHaveLength(0);
    const [name] = resultFiles(f);
    expect(readResult(f, name ?? "")).toMatchObject({ complete: false, reason: "limit: planted.maxMin", defects: [] });
    expect(copies(tmp)).toEqual([]);
  });

  it("planted1 AC-12: an abort during a check stops the child, gives `complete: false`, exit 2, no copy, the real tree as before", async () => {
    const tmp = ownTmp();
    const f = fixture();
    put(f.real, ".claude/lint-hang.flag", "x");
    const before = snapshot(f.real);
    const ac = new AbortController();
    const pending = ran(f, { yes: true, io: { signal: ac.signal } });
    await until(() => existsSync(f.started));
    expect(existsSync(f.started)).toBe(true);
    const pid = Number(readFileSync(f.started, "utf8"));
    ac.abort();
    const r = await pending;
    expect(r.code).toBe(2);
    await until(() => !alive(pid));
    expect(alive(pid)).toBe(false);
    expect(r.log()).toHaveLength(0);
    const [name] = resultFiles(f);
    expect(readResult(f, name ?? "")).toMatchObject({ complete: false, reason: "aborted" });
    expect(copies(tmp)).toEqual([]);
    expect(snapshot(f.real)).toEqual(before);
  });
});

describe("planted1: nothing of a base file or of a path is shown", () => {
  it("planted1 AC-14: the markers of the task, the verify and the report are in neither the output nor the file, and no path under the copy, the temp folder or home", async () => {
    const tmp = ownTmp();
    const f = fixture();
    const base = JSON.parse(readFileSync(join(f.real, ".claude/tmp/planted/bases/base1.json"), "utf8")) as { task: string; verify: string };
    // The leak on purpose: the first reviewer call writes a bad gates.json into the copy. Its value holds each text of the base,
    // a path under the temp folder and under home, and the absolute path of the copy (the cwd of the call). The next call
    // throws a RunError that quotes the value, so the reason of the measure and its printed line carry all of them.
    const leak = [base.task, base.verify, REPORT_MARK, `${tmp}/other/file`, `${homedir()}/notes.txt`].join(" | ");
    const script = `const fs = require("fs"); fs.writeFileSync(".claude/gates.json", JSON.stringify({ run: { stepTimeoutMin: ${JSON.stringify(leak)} + " | " + process.cwd() + "/src/lib.js" } }));`;
    const writesBad = { exec: `node -e '${script}'`, output: (review() as { output: unknown }).output };
    const r = await ran(f, { yes: true, responses: [writesBad] });
    expect(r.code).toBe(2);
    expect(r.log()).toHaveLength(1);
    const [name] = resultFiles(f);
    const file = readFileSync(join(f.real, RESULTS, name ?? ""), "utf8");
    const reason = String(readResult(f, name ?? "")["reason"]);
    // The thrown error did reach both places, with each text removed and each path rewritten.
    const expected = "error: gates.json run.stepTimeoutMin must be a number above 0; got \"[removed] | [removed] | [removed] | <copy>/other/file | ~/notes.txt | src/lib.js\".";
    expect(reason).toBe(expected);
    expect(r.lines).toContain(`not complete: ${expected}`);
    const shown = `${r.lines.join("\n")}\n${file}`;
    for (const mark of [TASK_MARK, VERIFY_MARK, REPORT_MARK]) expect(shown).not.toContain(mark);
    for (const place of [tmp, tmpdir(), homedir(), f.real, f.root, "agent-stack-planted-"]) expect(shown).not.toContain(place);
    expect(copies(tmp)).toEqual([]);
  });

  it("planted1 AC-14: the redaction removes each text and each line of a base file, and writes a path as the rule says", () => {
    const copy = "/var/folders/ab/T/agent-stack-planted-xyz";
    const base = { id: "b", commit: "abc1234", task: "Fix the count\nsecond line", verify: "pnpm test --run", report: "Did it." };
    const redact = makeRedactor([base], { repo: `${copy}/repo`, repoReal: `/private${copy}/repo`, dir: copy, dirReal: `/private${copy}`, tmp: "/var/folders/ab/T", tmpReal: "/private/var/folders/ab/T", home: "/Users/someone" });
    expect(redact("a: Fix the count; second line; pnpm test --run; Did it.")).toBe("a: [removed]; [removed]; [removed]; [removed]");
    expect(redact(`${copy}/repo/src/a.ts failed`)).toBe("src/a.ts failed");
    expect(redact(`/private${copy}/repo/src/a.ts`)).toBe("src/a.ts");
    expect(redact(`${copy}/calls/1.json`)).toBe("<copy>/calls/1.json");
    expect(redact("/var/folders/ab/T/other/file")).toBe("<copy>/other/file");
    expect(redact("/Users/someone/projects/x")).toBe("~/projects/x");
    // A path is matched at a folder boundary: `.claude/tmp` is not the temp folder `/tmp`.
    expect(makeRedactor([], { tmp: "/tmp", tmpReal: "/tmp" })("see .claude/tmp/run and /tmp/x")).toBe("see .claude/tmp/run and <copy>/x");
  });
});
