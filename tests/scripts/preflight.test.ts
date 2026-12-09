import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

type Result = { status: number | null; output: string };
type Run = (cmd: string, args: string[]) => Result;
type Options = { root: string; argv: string[]; run: Run; log: (line: string) => void };
const scriptPath = "../../scripts/preflight.mjs";
const { preflight, validateConfig } = (await import(scriptPath)) as {
  preflight: (options: Options) => number;
  validateConfig: (parsed: unknown) => string | null;
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A temp repo root with the given .claude/gates.json (a string is written as is; undefined writes none). */
function repo(gates?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), "preflight-"));
  dirs.push(root);
  mkdirSync(join(root, ".claude"));
  if (gates !== undefined) {
    writeFileSync(join(root, ".claude/gates.json"), typeof gates === "string" ? gates : JSON.stringify(gates));
  }
  return root;
}

/** This repo's list from the spec Contract. */
const LIST = [
  { name: "release version", command: "node scripts/release-version-check.mjs {branch}" },
  { name: "typecheck", command: "pnpm typecheck" },
  { name: "build", command: "pnpm build" },
  { name: "test:fast", command: "pnpm test:fast" },
  { name: "defects --check", command: "pnpm defects --check" },
  { name: "commitlint", command: "pnpm exec commitlint --from {base} --to HEAD" },
  { name: "test:slow", command: "pnpm test:slow", slow: true },
  { name: "CHANGELOG.md heading", command: "node scripts/release-items.mjs changelog {version}", scope: "release" },
  { name: "retro", command: "node scripts/release-items.mjs retro {version}", scope: "release" },
  { name: "evals row", command: "node scripts/release-items.mjs evals {version}", scope: "release" },
];
const SHA = "1a2b3c4d5e6f";
const COMMITLINT = 'pnpm exec commitlint --from "$3" --to HEAD';

type Fake = { gates?: unknown; root?: string; branch?: string | null; base?: string | null; argv?: string[]; fail?: Record<string, Result> };

/** Runs preflight with a fake runner. A null branch or base makes that git call fail; `fail` is keyed by the sh command. */
function check(o: Fake = {}) {
  const calls: [string, string[]][] = [];
  const lines: string[] = [];
  const branch = o.branch === undefined ? "release/1.2.3" : o.branch;
  const base = o.base === undefined ? SHA : o.base;
  const answer = (value: string | null): Result =>
    value === null ? { status: 128, output: "fatal: not a git repository\n" } : { status: 0, output: `${value}\n` };
  const code = preflight({
    root: o.root ?? repo(o.gates ?? { preflight: LIST }),
    argv: o.argv ?? [],
    run: (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === "git") return answer(args[0] === "rev-parse" ? branch : base);
      return o.fail?.[args[1] ?? ""] ?? { status: 0, output: "" };
    },
    log: (line) => lines.push(line),
  });
  const commands = calls.filter(([cmd]) => cmd === "sh").map(([, args]) => args[1]);
  return { code, calls, commands, lines };
}

/** A runner that answers git with `branch` and runs everything else for real from `root`. */
const realRun =
  (root: string, branch: string): Run =>
  (cmd, args) => {
    if (cmd === "git") return { status: 0, output: `${branch}\n` };
    const r = spawnSync(cmd, args, { cwd: root, encoding: "utf8" });
    return { status: r.status, output: r.error ? r.error.message : `${r.stdout}\n${r.stderr}` };
  };

function realCheck(items: unknown[], branch: string) {
  const root = repo({ preflight: items });
  const lines: string[] = [];
  const code = preflight({ root, argv: [], run: realRun(root, branch), log: (line) => lines.push(line) });
  return { root, code, lines };
}

describe("validateConfig", () => {
  const good = { name: "a", command: "true" };
  const items = (...list: unknown[]) => validateConfig({ preflight: list });

  it("preflight1 AC-9: accepts a good config, a missing or empty list and unknown fields", () => {
    expect(validateConfig({})).toBeNull();
    expect(validateConfig({ preflight: [] })).toBeNull();
    expect(validateConfig({ baseBranch: "main", other: 1 })).toBeNull();
    expect(items(good, { name: "b", command: "true", scope: "all", slow: false })).toBeNull();
    expect(items({ ...good, scope: "release", slow: true, extra: 1 })).toBeNull();
  });

  // Each row is wrapped: it.each spreads an array row into arguments.
  it.each([[null], [[]], ["x"]])("preflight1 AC-9: rejects %j as not an object", (parsed) => {
    expect(validateConfig(parsed)).toBe("preflight: .claude/gates.json must be an object");
  });

  it.each(["", 1, null])("preflight1 AC-9: rejects baseBranch %j, before it looks at the list", (baseBranch) => {
    expect(validateConfig({ baseBranch, preflight: "x" })).toBe(
      "preflight: .claude/gates.json → baseBranch must be a non-empty string",
    );
  });

  it.each([null, {}, "x"])("preflight1 AC-9: rejects preflight %j as not a list", (preflight) => {
    expect(validateConfig({ preflight })).toBe("preflight: .claude/gates.json → preflight must be a list");
  });

  it.each([[null], [[]], ["x"]])("preflight1 AC-9: names item %j as not an object", (item) => {
    expect(items(good, item)).toBe("preflight: bad item 2 (no name): not an object");
  });

  it.each([undefined, "", 1])("preflight1 AC-9: rejects the name %j, before the command", (name) => {
    expect(items({ name })).toBe("preflight: bad item 1 (no name): name must be a non-empty string");
  });

  it.each([undefined, "", 1])("preflight1 AC-9: rejects the command %j, before the scope", (cmd) => {
    expect(items({ name: "a", command: cmd, scope: "x" })).toBe(
      "preflight: bad item 1 (a): command must be a non-empty string",
    );
  });

  it("preflight1 AC-9: rejects another scope, before slow", () => {
    expect(items({ ...good, scope: "main", slow: 1 })).toBe('preflight: bad item 1 (a): scope must be "all" or "release"');
  });

  it("preflight1 AC-9: rejects a slow that is not true or false, before a repeated name", () => {
    expect(items(good, { ...good, slow: "yes" })).toBe("preflight: bad item 2 (a): slow must be true or false");
  });

  it("preflight1 AC-9: names the later item and the earlier one for a repeated name", () => {
    expect(items({ name: "b", command: "true" }, good, good)).toBe("preflight: bad item 3 (a): name repeats item 2");
  });

  it("preflight1 AC-9: names only the first bad item", () => {
    expect(items(good, { name: "b" }, null)).toBe("preflight: bad item 2 (b): command must be a non-empty string");
  });

});

/**
 * The AC-12 check for one repo root: the validation line, then one line per `node scripts/<file>` that does not
 * exist. A missing gates.json or a missing `preflight` key gives no problem: CI has no .claude/ folder.
 */
function gatesProblems(root: string): string[] {
  const file = join(root, ".claude/gates.json");
  if (!existsSync(file)) return [];
  const config = JSON.parse(readFileSync(file, "utf8")) as unknown;
  if (typeof config !== "object" || config === null || !("preflight" in config)) return [];
  const invalid = validateConfig(config);
  if (invalid) return [invalid];
  const list = (config as { preflight: { command: string }[] }).preflight;
  const scripts = list.flatMap((item) => [...item.command.matchAll(/\bnode\s+(scripts\/[^\s;&|"')]+)/g)].map((m) => m[1]));
  return scripts.filter((script) => !existsSync(join(root, script))).map((script) => `${script} does not exist`);
}

describe("gates.json preflight list (preflight1 AC-12)", () => {
  /** A repo root with `scripts/ok.mjs` and the given .claude/gates.json text (none for null). */
  function gatesRepo(gates: unknown): string {
    const root = mkdtempSync(join(tmpdir(), "preflight-gates-"));
    dirs.push(root);
    mkdirSync(join(root, "scripts"));
    writeFileSync(join(root, "scripts/ok.mjs"), "");
    if (gates !== null) {
      mkdirSync(join(root, ".claude"));
      writeFileSync(join(root, ".claude/gates.json"), JSON.stringify(gates));
    }
    return root;
  }

  it("preflight1 AC-12: this repo's preflight list, if any, is valid and names existing scripts", () => {
    expect(gatesProblems(fileURLToPath(new URL("../..", import.meta.url)))).toEqual([]);
  });

  it("preflight1 AC-12: a missing gates.json passes with nothing to check", () => {
    expect(gatesProblems(gatesRepo(null))).toEqual([]);
  });

  it("preflight1 AC-12: a gates.json without the preflight key passes with nothing to check", () => {
    expect(gatesProblems(gatesRepo({ baseBranch: "main" }))).toEqual([]);
  });

  it("preflight1 AC-12: a valid list whose node scripts exist passes", () => {
    const preflight = [
      { name: "ok", command: "node scripts/ok.mjs {branch}" },
      { name: "pnpm", command: "pnpm typecheck", scope: "release", slow: true },
    ];
    expect(gatesProblems(gatesRepo({ preflight }))).toEqual([]);
  });

  it("preflight1 AC-12: a node script that does not exist fails and is named", () => {
    const preflight = [
      { name: "ok", command: "node scripts/ok.mjs" },
      { name: "gone", command: "node scripts/gone.mjs changelog {version}" },
    ];
    expect(gatesProblems(gatesRepo({ preflight }))).toEqual(["scripts/gone.mjs does not exist"]);
  });

  it("preflight1 AC-12: a list that fails the AC-9 validation fails with the AC-9 line", () => {
    const preflight = [{ name: "ok", command: "node scripts/ok.mjs", scope: "main" }];
    expect(gatesProblems(gatesRepo({ preflight }))).toEqual([
      'preflight: bad item 1 (ok): scope must be "all" or "release"',
    ]);
  });
});

describe("preflight", () => {
  const one = (...items: unknown[]) => ({ preflight: items });

  it("preflight1 AC-1: runs each item in list order with sh -c, two lines per item, and exits 0", () => {
    const r = check();
    expect(r.calls.filter(([cmd]) => cmd === "sh").every(([, a]) => a[0] === "-c" && a[2] === "sh")).toBe(true);
    const release = ["changelog", "retro", "evals"].map((c) => `node scripts/release-items.mjs ${c} "$2"`);
    const middle = ["pnpm typecheck", "pnpm build", "pnpm test:fast", "pnpm defects --check", COMMITLINT, "pnpm test:slow"];
    expect(r.commands).toEqual(['node scripts/release-version-check.mjs "$1"', ...middle, ...release]);
    expect(r.lines.slice(0, 4)).toEqual(["running release version", "ok      release version", "running typecheck", "ok      typecheck"]);
    expect(r.lines).toHaveLength(21); // 10 items, two lines each, and the summary
    expect(r.lines.at(-1)).toBe("preflight: 10 ok, 0 failed");
    expect(r.code).toBe(0);
  });

  it("preflight1 AC-2: goes on after a failure, gives the reason on one line and exits 1", () => {
    const commitlint = "⧗   input: bad message\n✖   subject may not be empty [subject-empty]\n\n✖   found 1 problems\nⓘ   Get help: url\n";
    const r = check({
      fail: {
        "pnpm typecheck": { status: 2, output: "> tsc --noEmit\n\u001b[31msrc/a.ts(1,1): error TS2322: no\u001b[0m\nELIFECYCLE\n" },
        "pnpm build": { status: null, output: "spawn sh ENOENT" },
        [COMMITLINT]: { status: 1, output: commitlint },
      },
    });
    expect(r.commands).toContain("pnpm test:slow");
    expect(r.lines).toContain("failed  typecheck: exit 2: src/a.ts(1,1): error TS2322: no");
    expect(r.lines).toContain("failed  build: did not run: spawn sh ENOENT");
    expect(r.lines).toContain(
      "failed  commitlint (base 1a2b3c4): exit 1: input: bad message; subject may not be empty [subject-empty]",
    );
    expect(r.lines.at(-1)).toBe("preflight: 7 ok, 3 failed");
    expect(r.code).toBe(1);
  });

  it("preflight1 AC-2: a missing program fails with exit 127 from sh, not did not run", () => {
    const r = realCheck([{ name: "gone", command: "no-such-program-preflight" }, { name: "next", command: "true" }], "main");
    expect(r.lines[1]).toMatch(/^failed {2}gone: exit 127: .*not found$/);
    expect(r.lines.slice(2)).toEqual(["running next", "ok      next", "preflight: 1 ok, 1 failed"]);
    expect(r.code).toBe(1);
  });

  it("preflight1 AC-11: a failed release check reads as one line through preflight", () => {
    const script = fileURLToPath(new URL("../../scripts/release-items.mjs", import.meta.url));
    const item = { name: "retro", command: `"${process.execPath}" "${script}" retro {version}`, scope: "release" };
    const r = realCheck([item], "release/1.2.3");
    expect(r.lines).toEqual(["running retro", "failed  retro: exit 1: docs/retro/1.2.3.md does not exist", "preflight: 0 ok, 1 failed"]);
  });

  it("preflight1 AC-3: passes a branch as an argument after sh, never in the command text", () => {
    const r = check({ gates: one(LIST[0]), branch: "x;$(id)" });
    expect(r.calls.at(-1)).toEqual(["sh", ["-c", 'node scripts/release-version-check.mjs "$1"', "sh", "x;$(id)", "", ""]]);
  });

  it("preflight1 AC-3: gives each placeholder its own parameter and leaves other words as written", () => {
    const r = check({ gates: one({ name: "all", command: "echo {branch} {version} {base} {other}" }) });
    expect(r.calls.at(-1)).toEqual(["sh", ["-c", 'echo "$1" "$2" "$3" {other}', "sh", "release/1.2.3", "1.2.3", SHA]]);
  });

  it.each(["printf %s {branch} > out", 'printf %s "{branch}" > out'])("preflight1 AC-3: a real sh run of %s writes the branch exactly", (command) => {
    const branch = `x;$(id)'"`;
    const r = realCheck([{ name: "print", command }], branch);
    expect(readFileSync(join(r.root, "out"), "utf8")).toBe(branch);
    expect(r.code).toBe(0);
  });

  it("preflight1 AC-4: {version} off a release branch fails the item without running it", () => {
    const r = check({ gates: one({ name: "v", command: "echo {version}" }), branch: "main" });
    expect(r.commands).toEqual([]);
    expect(r.lines).toEqual(["running v", "failed  v: {version} needs a release/<version> branch", "preflight: 0 ok, 1 failed"]);
    expect(r.code).toBe(1);
  });

  it("preflight1 AC-4: {branch} fails the item when git cannot name the branch", () => {
    const r = check({ gates: one(LIST[0], { name: "t", command: "true" }), branch: null });
    expect(r.commands).toEqual(["true"]);
    expect(r.lines[1]).toBe("failed  release version: no branch name: fatal: not a git repository");
    expect(r.code).toBe(1);
  });

  it("preflight1 AC-5: takes {base} from git merge-base origin/<baseBranch> HEAD", () => {
    const r = check({ gates: { baseBranch: "develop", preflight: [LIST[5]] } });
    expect(r.calls).toContainEqual(["git", ["merge-base", "origin/develop", "HEAD"]]);
    expect(r.calls.at(-1)).toEqual(["sh", ["-c", COMMITLINT, "sh", "", "", SHA]]);
    expect(r.lines[1]).toBe("ok      commitlint (base 1a2b3c4)");
  });

  it("preflight1 AC-5: falls back to baseBranch, main by default, when git merge-base fails", () => {
    const r = check({ gates: one(LIST[5]), base: null });
    expect(r.calls).toContainEqual(["git", ["merge-base", "origin/main", "HEAD"]]);
    expect(r.calls.at(-1)).toEqual(["sh", ["-c", COMMITLINT, "sh", "", "", "main"]]);
    expect(r.lines[1]).toBe("ok      commitlint (base main)");
  });

  it("preflight1 AC-5: calls git merge-base only when an item that runs uses {base}", () => {
    const r = check({ gates: one({ ...LIST[5], scope: "release" }), branch: "main" });
    expect(r.calls.filter(([cmd, args]) => cmd === "git" && args[0] === "merge-base")).toEqual([]);
  });

  it.each(["hotfix/1.2.3", "release/1.2.3x", "HEAD", null])("preflight1 AC-6: skips release items without a line on branch %j", (branch) => {
    const r = check({ gates: one({ name: "a", command: "true" }, ...LIST.slice(7)), branch });
    expect(r.lines).toEqual(["running a", "ok      a", "preflight: 1 ok, 0 failed; 3 skipped (not a release branch)"]);
    expect(r.code).toBe(0);
  });

  it("preflight1 AC-7: --skip-slow skips slow items without a line; the scope skip comes first", () => {
    const slow = (name: string, scope = "all") => ({ name, command: `echo ${name}`, slow: true, scope });
    const r = check({ gates: one({ name: "a", command: "true" }, slow("s1"), slow("s2"), slow("r", "release")), branch: "main", argv: ["--skip-slow"] });
    expect(r.commands).toEqual(["true"]);
    expect(r.lines.at(-1)).toBe("preflight: 1 ok, 0 failed; 1 skipped (not a release branch); skipped (--skip-slow): s1, s2");
  });

  it.each([undefined, {}, { preflight: [] }])("preflight1 AC-8: gates.json %j has no items: one line, nothing runs, exit 0", (gates) => {
    const r = check({ root: repo(gates) });
    expect([r.code, r.lines, r.calls]).toEqual([0, ["preflight: no items in .claude/gates.json"], []]);
  });

  it("preflight1 AC-9: refuses an unknown option and runs nothing", () => {
    const r = check({ argv: ["--skip-slwo"] });
    expect([r.code, r.lines, r.calls]).toEqual([2, ["preflight: unknown option --skip-slwo", "usage: pnpm preflight [--skip-slow]"], []]);
  });

  it("preflight1 AC-9: a gates.json that is not valid JSON or cannot be read exits 2", () => {
    const bad = check({ root: repo("{ nope") });
    expect(bad.lines).toEqual([expect.stringMatching(/^preflight: cannot read \.claude\/gates\.json: .*JSON/)]);
    const root = repo();
    mkdirSync(join(root, ".claude/gates.json")); // a folder: reading it fails with EISDIR on macOS and Linux
    const unreadable = check({ root });
    expect(unreadable.lines).toEqual([expect.stringMatching(/^preflight: cannot read \.claude\/gates\.json: EISDIR/)]);
    expect([bad.code, unreadable.code, bad.calls.length + unreadable.calls.length]).toEqual([2, 2, 0]);
  });

  it.each([
    ["[]", "preflight: .claude/gates.json must be an object"],
    ['{"baseBranch": 5}', "preflight: .claude/gates.json → baseBranch must be a non-empty string"],
    ['{"preflight": [{"name": "a"}]}', "preflight: bad item 1 (a): command must be a non-empty string"],
  ])("preflight1 AC-9: gates.json %s exits 2 with one line and runs nothing", (text, line) => {
    const r = check({ root: repo(text) });
    expect([r.code, r.lines, r.calls]).toEqual([2, [line], []]);
  });

  it("NFR: 10 items in under 2 s", () => {
    const root = repo(one(...Array.from({ length: 10 }, (_, i) => ({ name: `t${i}`, command: "true" }))));
    mkdirSync(join(root, "scripts"));
    // realpath: Node resolves the main module's path, and macOS puts tmpdir under /var -> /private/var.
    const script = join(realpathSync(root), "scripts/preflight.mjs");
    copyFileSync(fileURLToPath(new URL(scriptPath, import.meta.url)), script);
    const start = performance.now();
    const r = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    const ms = performance.now() - start;
    expect(r.stdout.trim().split(/\r?\n/).at(-1)).toBe("preflight: 10 ok, 0 failed");
    expect(ms).toBeLessThan(2000);
  });

  it("preflight1 AC-14: is the package.json script preflight, and the docs say its items come from gates.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts.preflight).toBe("node scripts/preflight.mjs");
    const doc = readFileSync(new URL("../../CONTRIBUTING.md", import.meta.url), "utf8");
    const order = doc.slice(doc.indexOf("**Release order**"), doc.indexOf("## Defects"));
    expect(order).toContain("pnpm preflight");
    const step6 = order.slice(order.search(/^6\. /m));
    for (const word of ["pnpm preflight", ".claude/gates.json", "{branch}", "{version}", "{base}", "scope", "--skip-slow"]) {
      expect(step6).toContain(word);
    }
    expect(step6).not.toContain("pnpm test:slow");
    expect(step6).not.toContain("docs/metrics/evals.csv");
    const changelog = readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8");
    const section = changelog.split(/^## /m).find((part) => part.startsWith("0.6.12")) ?? "";
    expect(section.split(/\r?\n/).find((line) => line.includes("pnpm preflight"))).toContain("gates.json");
  });

  it("preflight1 AC-15: CI still runs the release version check and commitlint itself", () => {
    const ci = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
    expect(ci).toMatch(/run: node scripts\/release-version-check\.mjs /);
    expect(ci).toMatch(/run: pnpm exec commitlint /);
  });
});
