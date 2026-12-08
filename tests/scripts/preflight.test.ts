import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

type Result = { status: number | null; output: string };
type Options = { root: string; argv: string[]; run: (cmd: string, args: string[]) => Result; log: (line: string) => void };
const scriptPath = "../../scripts/preflight.mjs";
const { preflight, validateConfig } = (await import(scriptPath)) as {
  preflight: (options: Options) => number;
  validateConfig: (parsed: unknown) => string | null;
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A repo folder with all release items for 1.2.3; no git and no pnpm, the runner is fake. */
function repo(files: Record<string, string | null> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "preflight-"));
  dirs.push(root);
  mkdirSync(join(root, "docs/retro"), { recursive: true });
  mkdirSync(join(root, "docs/metrics"), { recursive: true });
  const all: Record<string, string | null> = {
    "package.json": JSON.stringify({ version: "1.2.3" }),
    "CHANGELOG.md": "# Changelog\n\n## 1.2.3 — A title\n\ntext\n",
    "docs/retro/1.2.3.md": "retro\n",
    "docs/metrics/evals.csv": "format,file,started_at,release,commit\n1,a.json,2026-01-01,1.2.3,abc\n",
    ...files,
  };
  for (const [name, text] of Object.entries(all)) if (text !== null) writeFileSync(join(root, name), text);
  return root;
}

function check(options: { root?: string; branch?: string; argv?: string[]; fail?: Record<string, Result> } = {}) {
  const calls: string[] = [];
  const lines: string[] = [];
  const code = preflight({
    root: options.root ?? repo(),
    argv: options.argv ?? [],
    run: (cmd, args) => {
      const line = [cmd, ...args].join(" ");
      if (cmd === "git") return { status: 0, output: `${options.branch ?? "release/1.2.3"}\n` };
      calls.push(line);
      return options.fail?.[line] ?? { status: 0, output: "" };
    },
    log: (line) => lines.push(line),
  });
  return { code, calls, lines, text: lines.join("\n") };
}

const COMMITLINT = "pnpm exec commitlint --from main --to HEAD";

describe("validateConfig", () => {
  const good = { name: "a", command: "true" };
  const items = (...list: unknown[]) => validateConfig({ preflight: list });

  it("AC-9: accepts a good config, a missing or empty list and unknown fields", () => {
    expect(validateConfig({})).toBeNull();
    expect(validateConfig({ preflight: [] })).toBeNull();
    expect(validateConfig({ baseBranch: "main", other: 1 })).toBeNull();
    expect(items(good, { name: "b", command: "true", scope: "all", slow: false })).toBeNull();
    expect(items({ ...good, scope: "release", slow: true, extra: 1 })).toBeNull();
  });

  // Each row is wrapped: it.each spreads an array row into arguments.
  it.each([[null], [[]], ["x"]])("AC-9: rejects %j as not an object", (parsed) => {
    expect(validateConfig(parsed)).toBe("preflight: .claude/gates.json must be an object");
  });

  it.each(["", 1, null])("AC-9: rejects baseBranch %j, before it looks at the list", (baseBranch) => {
    expect(validateConfig({ baseBranch, preflight: "x" })).toBe(
      "preflight: .claude/gates.json → baseBranch must be a non-empty string",
    );
  });

  it.each([null, {}, "x"])("AC-9: rejects preflight %j as not a list", (preflight) => {
    expect(validateConfig({ preflight })).toBe("preflight: .claude/gates.json → preflight must be a list");
  });

  it.each([[null], [[]], ["x"]])("AC-9: names item %j as not an object", (item) => {
    expect(items(good, item)).toBe("preflight: bad item 2 (no name): not an object");
  });

  it.each([undefined, "", 1])("AC-9: rejects the name %j, before the command", (name) => {
    expect(items({ name })).toBe("preflight: bad item 1 (no name): name must be a non-empty string");
  });

  it.each([undefined, "", 1])("AC-9: rejects the command %j, before the scope", (cmd) => {
    expect(items({ name: "a", command: cmd, scope: "x" })).toBe(
      "preflight: bad item 1 (a): command must be a non-empty string",
    );
  });

  it("AC-9: rejects another scope, before slow", () => {
    expect(items({ ...good, scope: "main", slow: 1 })).toBe('preflight: bad item 1 (a): scope must be "all" or "release"');
  });

  it("AC-9: rejects a slow that is not true or false, before a repeated name", () => {
    expect(items(good, { ...good, slow: "yes" })).toBe("preflight: bad item 2 (a): slow must be true or false");
  });

  it("AC-9: names the later item and the earlier one for a repeated name", () => {
    expect(items({ name: "b", command: "true" }, good, good)).toBe("preflight: bad item 3 (a): name repeats item 2");
  });

  it("AC-9: names only the first bad item", () => {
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

describe("gates.json preflight list (AC-12)", () => {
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

  it("AC-12: this repo's preflight list, if any, is valid and names existing scripts", () => {
    expect(gatesProblems(fileURLToPath(new URL("../..", import.meta.url)))).toEqual([]);
  });

  it("AC-12: a missing gates.json passes with nothing to check", () => {
    expect(gatesProblems(gatesRepo(null))).toEqual([]);
  });

  it("AC-12: a gates.json without the preflight key passes with nothing to check", () => {
    expect(gatesProblems(gatesRepo({ baseBranch: "main" }))).toEqual([]);
  });

  it("AC-12: a valid list whose node scripts exist passes", () => {
    const preflight = [
      { name: "ok", command: "node scripts/ok.mjs {branch}" },
      { name: "pnpm", command: "pnpm typecheck", scope: "release", slow: true },
    ];
    expect(gatesProblems(gatesRepo({ preflight }))).toEqual([]);
  });

  it("AC-12: a node script that does not exist fails and is named", () => {
    const preflight = [
      { name: "ok", command: "node scripts/ok.mjs" },
      { name: "gone", command: "node scripts/gone.mjs changelog {version}" },
    ];
    expect(gatesProblems(gatesRepo({ preflight }))).toEqual(["scripts/gone.mjs does not exist"]);
  });

  it("AC-12: a list that fails the AC-9 validation fails with the AC-9 line", () => {
    const preflight = [{ name: "ok", command: "node scripts/ok.mjs", scope: "main" }];
    expect(gatesProblems(gatesRepo({ preflight }))).toEqual([
      'preflight: bad item 1 (ok): scope must be "all" or "release"',
    ]);
  });
});

describe("preflight", () => {
  it("runs the CI steps in order and exits 0 when every item is ok", () => {
    const r = check();
    expect(r.calls).toEqual(["pnpm typecheck", "pnpm build", "pnpm test:fast", "pnpm defects --check", COMMITLINT, "pnpm test:slow"]);
    expect(r.code).toBe(0);
    expect(r.lines.slice(0, -1).every((l) => l.startsWith("ok "))).toBe(true);
    expect(r.lines).toHaveLength(11); // 7 steps, 3 release items, the summary
    expect(r.lines.at(-1)).toBe("preflight: 10 ok, 0 failed");
  });

  it("--skip-slow does not run the slow tests and the summary says so", () => {
    const r = check({ argv: ["--skip-slow"] });
    expect(r.calls).not.toContain("pnpm test:slow");
    expect(r.code).toBe(0);
    expect(r.lines.at(-1)).toBe("preflight: 9 ok, 0 failed; test:slow skipped (--skip-slow)");
  });

  it("goes on after a failure, gives the reason on one line and exits 1", () => {
    const r = check({
      fail: {
        "pnpm typecheck": { status: 2, output: "> tsc --noEmit\n\u001b[31msrc/a.ts(1,1): error TS2322: no\u001b[0m\nELIFECYCLE\n" },
        "pnpm build": { status: null, output: "spawn pnpm ENOENT" },
      },
    });
    expect(r.calls).toContain("pnpm test:slow");
    expect(r.code).toBe(1);
    expect(r.lines).toContain("failed  typecheck: exit 2: src/a.ts(1,1): error TS2322: no");
    expect(r.lines).toContain("failed  build: did not run: spawn pnpm ENOENT");
    expect(r.lines.at(-1)).toBe("preflight: 8 ok, 2 failed");
  });

  it("names the bad commit and the broken rule when commitlint fails", () => {
    const output = "⧗   input: bad message\n✖   subject may not be empty [subject-empty]\n\n✖   found 1 problems, 0 warnings\nⓘ   Get help: url\n";
    const r = check({ fail: { [COMMITLINT]: { status: 1, output } } });
    expect(r.text).toContain("failed  commitlint main..HEAD: exit 1: input: bad message; subject may not be empty [subject-empty]");
    expect(r.code).toBe(1);
  });

  it("fails the version check when package.json names another version", () => {
    const r = check({ root: repo({ "package.json": JSON.stringify({ version: "1.2.2" }) }) });
    expect(r.text).toMatch(/^failed {2}release version: .*1\.2\.3.*1\.2\.2/m);
    expect(r.code).toBe(1);
  });

  it("fails each missing release item with its reason", () => {
    const root = repo({
      "CHANGELOG.md": "## 1.2.30 — other\n\nmentions 1.2.3\n",
      "docs/retro/1.2.3.md": null,
      "docs/metrics/evals.csv": "format,file,started_at,release,commit\r\n1,1.2.3.json,x,1.2.2,abc\r\n",
    });
    const r = check({ root });
    expect(r.lines).toContain("failed  CHANGELOG.md heading: no heading for 1.2.3");
    expect(r.lines).toContain("failed  retro: docs/retro/1.2.3.md does not exist");
    expect(r.lines).toContain("failed  evals row: docs/metrics/evals.csv has no row for 1.2.3");
    expect(r.code).toBe(1);
  });

  it("reports a missing file as a failed item, not as a crash", () => {
    const r = check({ root: repo({ "CHANGELOG.md": null, "docs/metrics/evals.csv": null }) });
    expect(r.text).toMatch(/^failed {2}CHANGELOG\.md heading: .*ENOENT/m);
    expect(r.text).toMatch(/^failed {2}evals row: .*ENOENT/m);
    expect(r.lines.at(-1)).toBe("preflight: 8 ok, 2 failed");
  });

  it("does not check the release items on another branch", () => {
    const r = check({ branch: "hotfix/1.2.3", root: repo({ "docs/retro/1.2.3.md": null }) });
    expect(r.text).not.toContain("retro");
    expect(r.lines.at(-1)).toBe("preflight: 7 ok, 0 failed");
    expect(r.code).toBe(0);
  });

  it("refuses an unknown option and runs nothing", () => {
    const r = check({ argv: ["--skip-slwo"] });
    expect(r.calls).toEqual([]);
    expect(r.text).toContain("unknown option --skip-slwo");
    expect(r.code).toBe(2);
  });

  it("is the package.json script preflight and CONTRIBUTING.md names it in the release order", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts.preflight).toBe("node scripts/preflight.mjs");
    const doc = readFileSync(new URL("../../CONTRIBUTING.md", import.meta.url), "utf8");
    const order = doc.slice(doc.indexOf("**Release order**"), doc.indexOf("## Defects"));
    expect(order).toContain("pnpm preflight");
  });
});
