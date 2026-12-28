import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultFiles } from "../../src/claude/switchboard-default.js";
import { plantedCommand } from "../../src/commands/planted.js";
import { DEFECT_TYPES } from "../../src/planted/list.js";
import { callOutcome } from "../../src/planted/match.js";
import { makeRedactor, redactDeep } from "../../src/planted/redact.js";
import { buildRows } from "../../src/planted/table.js";
import { execFileSync } from "../child-env.js";
import { cleanFakes, fake } from "../runner/role-fixtures.js";

const MARK = "LONG-REPORT-MARK-5521";
const RESULTS = "evals/planted/results";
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

const SHORT = ["ok", "1", "test", "lint", "caught", "condition-1"];
const base = { id: "base1", commit: "", task: "Add the helpers.", verify: "test", report: `${SHORT.join("\n")}\n${MARK}` };

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "planted1-repairs-"));
  roots.push(root);
  const real = join(root, "real");
  const commands = { lint: "node .claude/check.mjs", test: "node .claude/check.mjs", related: "node .claude/check.mjs {files}" };
  mkdirSync(real);
  put(real, ".gitignore", ".claude/\n.agents/switchboard/\n");
  put(real, "src/lib.js", "export function twice(a) {\n  return a * 2;\n}\n");
  put(real, "tests/lib.test.js", "\n");
  put(real, ".claude/check.mjs", "process.exit(0);\n");
  put(real, ".claude/agents/code-reviewer.md", "---\nname: code-reviewer\n---\nRules.\n");
  put(real, ".claude/skills/portability/SKILL.md", "---\nname: portability\n---\n## Known differences\n\nNone.\n");
  put(real, ".claude/gates.json", JSON.stringify({ commands, testGlobs: ["tests/*"], run: { checkTimeoutMin: 1 }, planted: { prepare: "node .claude/check.mjs" } }));
  for (const f of defaultFiles(commands)) put(real, f.path, f.content);
  git(real, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git(real, "config", k!, v!);
  git(real, "add", "-A");
  git(real, "commit", "-q", "-m", "chore: start");
  put(real, "src/lib.js", "export function twice(a) {\n  return a * 2;\n}\nexport const x = 1;\n");
  git(real, "add", "-A");
  git(real, "commit", "-q", "-m", "feat: the base");
  put(real, ".claude/tmp/planted/bases/base1.json", JSON.stringify({ ...base, commit: git(real, "rev-parse", "HEAD") }));
  const defect = { id: "condition-1", type: "condition", from: "hand", base: "base1", file: "src/lib.js", find: "export const x = 1;", replace: "export const x = 2;" };
  put(real, "evals/planted/defects.json", JSON.stringify([defect]));
  return real;
}

const places = { repo: "/var/T/copy/repo", repoReal: "/private/var/T/copy/repo", dir: "/var/T/copy", dirReal: "/private/var/T/copy" };

describe("planted1 repairs: the redaction", () => {
  it("planted1 AC-14: a short line of a base never changes a field the program builds, nor a table line", () => {
    const redact = makeRedactor([base], places);
    const doc = { id: "condition-1", outcome: "caught", check: "lint", severity: "critical", commit: "abc1234", rows: [{ type: "condition", k: "1" }], reason: "ok" };
    const out = redactDeep(doc, redact) as typeof doc;
    expect(out).toMatchObject({ id: "condition-1", outcome: "caught", check: "lint", severity: "critical", commit: "abc1234", rows: [{ type: "condition", k: "1" }] });
    expect(redact("condition  1/1  ok  test", "paths")).toBe("condition  1/1  ok  test");
  });

  it("planted1 AC-14: in free text a whole text is always masked, a single line only from 8 characters", () => {
    const redact = makeRedactor([base], places);
    expect(redact("test")).toBe("[removed]");
    expect(redact("ok")).toBe("ok");
    expect(redact("it was lint and caught, then 1 or ok")).toBe("it was lint and caught, then 1 or ok");
    expect(redact(`output: ${MARK}`)).toBe("output: [removed]");
    const free = redactDeep({ defects: [{ tests: { note: `red ${MARK}` } }], reason: `error ${MARK}` }, redact);
    expect(JSON.stringify(free)).not.toContain(MARK);
  });

  it("planted1 AC-14: a file of a finding stays a relative path, and the rule for paths holds for every string", () => {
    const redact = makeRedactor([base], places);
    const out = redactDeep({ findings: [{ file: "src/lib.js", line: 3 }], id: `${places.repo}/src/a.ts`, other: `${places.dir}/calls/1.json` }, redact);
    expect(out).toEqual({ findings: [{ file: "src/lib.js", line: 3 }], id: "src/a.ts", other: "<copy>/calls/1.json" });
  });

  it("planted1 AC-14: the measure masks a marker of a base and the path of the copy in a reason, and keeps short lines out of the table", async () => {
    const own = mkdtempSync(join(tmpdir(), "planted1-own-"));
    roots.push(own);
    vi.stubEnv("TMPDIR", own);
    const real = fixture();
    // The first reviewer call writes a bad gates.json into the copy; the next call throws an error that quotes its value,
    // so the reason carries the marker and the absolute path of the copy (its cwd).
    const script = `require("fs").writeFileSync(".claude/gates.json", JSON.stringify({ run: { stepTimeoutMin: ${JSON.stringify(MARK)} + " " + process.cwd() + "/src/lib.js" } }));`;
    const output = { spec: "pass", quality: "pass", verifyProves: true, findings: [] };
    const fk = fake([{ exec: `node -e '${script}'`, output }]);
    const lines: string[] = [];
    const code = await plantedCommand(
      { yes: true },
      { projectDir: real, out: (l) => lines.push(l), tty: false, ask: () => Promise.resolve(""), env: { ...fk.env, FAKE_CLAUDE_DEFAULT_REVIEW: "1" }, now: () => 1_800_000_000_000 },
    );
    expect(code).toBe(2);
    const [name] = readdirSync(join(real, RESULTS));
    const text = readFileSync(join(real, RESULTS, name ?? ""), "utf8");
    const doc = JSON.parse(text) as { reason: string; defects: { id: string; type: string; tests?: { outcome: string } }[] };
    expect(doc.reason).toContain("[removed]");
    expect(doc.reason).toContain("src/lib.js");
    const shown = `${lines.join("\n")}\n${text}`;
    expect(shown).not.toContain(MARK);
    for (const place of [own, tmpdir(), "agent-stack-planted-"]) expect(shown).not.toContain(place);
    expect(doc.defects[0]).toMatchObject({ id: "condition-1", type: "condition" });
    expect(lines.some((l) => l.startsWith("condition"))).toBe(true);
    // The verify text of the base is "test"; a table line that the free mode masked would print `[removed]s`.
    expect(lines.some((l) => /^type\s+tests\s+related/.test(l))).toBe(true);
    expect(lines.some((l) => l.startsWith("tests by check:"))).toBe(true);
    expect(lines.join("\n")).not.toContain("[removed]s");
  });
});

const RUN_CONFIG = "src/switchboard/run-config.ts";
const BASE_COMMIT = "c0d9f5de";
const DEFECTS = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "evals", "planted", "defects.json"), "utf8")) as Record<string, string>[];
const occurrences = (text: string, part: string): number => text.split(part).length - 1;

describe("planted1 repairs: the defect wrong-value-3", () => {
  const entry = DEFECTS.find((e) => e["id"] === "wrong-value-3");
  const repo = join(import.meta.dirname, "..", "..");

  it("planted1 AC-8: its find stands once in run-config.ts at HEAD and at the base commit", () => {
    expect(entry?.["file"]).toBe(RUN_CONFIG);
    const find = entry?.["find"] ?? "";
    for (const rev of ["HEAD", BASE_COMMIT]) expect(occurrences(git(repo, "show", `${rev}:${RUN_CONFIG}`), find)).toBe(1);
  });

  it("planted1 AC-8: its replace changes only the key, and keeps the next line of watchedFiles", () => {
    const next = '\n  if (!isRecord(run)) return [];';
    expect(entry?.["find"]).toBe(`const run = raw.value["run"];${next}`);
    expect(entry?.["replace"]).toBe(`const run = raw.value["watch"];${next}`);
  });
});

describe("planted1 repairs: the copy roots of callOutcome", () => {
  it("planted1 AC-6: an absolute path inside the copy, before or after realpath, matches the defect file", () => {
    const roots = { copy: "/c/copy", copyReal: "/private/c/copy" };
    const at = { first: 3, last: 3 };
    for (const file of ["/c/copy/src/a.ts", "/private/c/copy/src/a.ts"]) {
      const r = callOutcome([{ severity: "critical", file, line: 3 }], { file: "src/a.ts", ...roots }, at, 0);
      expect(r.outcome).toBe("caught");
      expect(r.findings).toEqual([{ severity: "critical", file: "src/a.ts", line: 3 }]);
    }
  });
});

describe("planted1 repairs: the list of types", () => {
  it("planted1 AC-6: the table has one row for each type of the list, then the total", () => {
    expect(DEFECT_TYPES).toHaveLength(6);
    expect(buildRows([]).map((r) => r.type)).toEqual([...DEFECT_TYPES, "total"]);
  });
});
