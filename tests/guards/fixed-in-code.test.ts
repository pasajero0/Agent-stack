/**
 * Brief 11, point 4: what the code of the runner must not fix by itself. The test reads each file of the six folders of the runner and the two commands
 * of the runner, without comments, and goes red on the name of a model, a number of minutes, turns, attempts or calls, and on a path under
 * `.claude/` or `.agents/` that is not in the list below. The list shows what is still fixed in the code: it is not moved in this brief.
 * An exception that is no longer in the code is red too, so the list cannot rot.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const COMMANDS = ["src/commands/start.ts", "src/commands/switchboard.ts"];

/** Every `.ts` file of the six folders of the runner, and the two commands of the runner. */
const FOLDERS = ["src/runner", "src/guards", "src/checks", "src/roles", "src/switchboard", "src/journal"];

/** Every `.ts` file under a folder, with the files of its sub-folders. */
function under(dir: string, root = ROOT): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) return under(rel, root);
    return rel.endsWith(".ts") ? [rel] : [];
  });
}

function files(): string[] {
  return [...FOLDERS.flatMap((d) => under(d)), ...COMMANDS].sort();
}

type Kind = "model" | "number" | "path";
interface Found {
  file: string;
  kind: Kind;
  text: string;
}

const MODEL = /\b(opus|sonnet|haiku|fable)\b/i;
/** A string that is a path of its own (no spaces) with `.claude` or `.agents` as a part. A message that quotes a path has spaces. */
const PATH = /^(:\([a-z]+\))?[^\s]*\.(claude|agents)(\/[^\s]*)?$/;
/** The words of a name that tell a number is a limit: `stepTimeoutMin`, `CALLS`, `attempts`, `STEP_SECONDS`, `timeoutHours`, `maxFiles`. */
const LIMIT_WORDS = new Set([
  "min", "mins", "minute", "minutes", "second", "seconds", "sec", "secs", "ms", "hour", "hours",
  "turn", "turns", "attempt", "attempts", "call", "calls", "timeout", "quiet", "max",
]);

const wordsOf = (name: string): string[] => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/);
const isLimitName = (name: string): boolean => wordsOf(name).some((w) => LIMIT_WORDS.has(w));

/** The last name of an expression: `run.workflow.attempts` gives `attempts`. */
function lastName(e: ts.Node): string | null {
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  return null;
}

/** The expression inside parentheses, `as`, `!` and `satisfies`. */
function unwrap(e: ts.Expression): ts.Expression {
  let cur = e;
  while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur) || ts.isNonNullExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isTypeAssertionExpression(cur)) cur = cur.expression;
  return cur;
}

/** A number, with a minus sign, or a product of such numbers: `30 * 60_000`. */
function isPlainNumber(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (ts.isNumericLiteral(x)) return true;
  if (ts.isPrefixUnaryExpression(x) && x.operator === ts.SyntaxKind.MinusToken) return isPlainNumber(x.operand);
  return ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.AsteriskToken && isPlainNumber(x.left) && isPlainNumber(x.right);
}

/** The whole value a number belongs to: out of `(`, `as`, a minus sign, and a product of numbers only. `cfg.min * 60_000` is a conversion, not a number. */
function valueOf(n: ts.Expression): ts.Expression {
  let cur = n;
  while (cur.parent !== undefined && ts.isExpression(cur.parent) && isPlainNumber(cur.parent) && !ts.isNumericLiteral(cur.parent)) cur = cur.parent;
  return cur;
}

/** The first number of a value: the one that reports it, so a product is found once. */
function firstNumber(e: ts.Expression): ts.Node {
  const x = unwrap(e);
  if (ts.isPrefixUnaryExpression(x)) return firstNumber(x.operand);
  return ts.isBinaryExpression(x) ? firstNumber(x.left) : x;
}

/** The name a value is given to: `const CALLS = 2`, `{ attempts: 1 }`, `x.attempts ?? 1`, `attempts = 1`. Null for a number in a sum or a loop. */
function nameOfValue(v: ts.Expression): string | null {
  const p = v.parent;
  if (ts.isVariableDeclaration(p) && p.initializer === v) return lastName(p.name) ?? null;
  if (ts.isPropertyAssignment(p) && p.initializer === v) return p.name.getText();
  if (ts.isPropertyDeclaration(p) && p.initializer === v) return p.name.getText();
  if (ts.isParameter(p) && p.initializer === v) return p.name.getText();
  if (ts.isBinaryExpression(p) && p.right === v) {
    const op = p.operatorToken.kind;
    const gives = op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.EqualsToken;
    return gives ? lastName(p.left) : null;
  }
  return null;
}

/** A top-level constant whose name is in capitals (letters, digits, underscores): `const TAIL_LINES = 50`. Its words do not matter: a rename must not hide a limit. */
function isTopConstant(v: ts.Expression): boolean {
  const p = v.parent;
  if (!ts.isVariableDeclaration(p) || p.initializer !== v || !ts.isIdentifier(p.name)) return false;
  const statement = p.parent.parent;
  return ts.isVariableStatement(statement) && ts.isSourceFile(statement.parent) && /^[A-Z][A-Z0-9_]*$/.test(p.name.text);
}

const FLAG = /^--?[A-Za-z][\w-]*$/;
const FLAG_VALUE = /^--?([A-Za-z][\w-]*)=(-?\d+)$/;
const DIGITS = /^-?\d+$/;

/** A flag and its number in a list: `"--max-turns", "40"`, or `"--max-turns=40"`. */
function flagNumbers(list: readonly ts.Expression[]): string[] {
  const out: string[] = [];
  list.forEach((e, i) => {
    if (!ts.isStringLiteral(e)) return;
    const next = list[i + 1];
    const value = next !== undefined && (ts.isStringLiteral(next) || ts.isNumericLiteral(next)) && DIGITS.test(next.text) ? next.text : null;
    if (FLAG.test(e.text) && isLimitName(e.text) && value !== null) out.push(`${e.text} ${value}`);
  });
  return out;
}

/** The strings of the source, without comments (comments are not nodes), and the numbers that name a limit. */
function scanText(file: string, text: string): Found[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
  const out: Found[] = [];
  const word = (value: string): void => {
    if (MODEL.test(value)) out.push({ file, kind: "model", text: value });
    if (PATH.test(value)) out.push({ file, kind: "path", text: value });
    const joined = FLAG_VALUE.exec(value);
    if (joined !== null && isLimitName(joined[1] ?? "")) out.push({ file, kind: "number", text: value });
  };
  const number = (n: ts.NumericLiteral): void => {
    const v = valueOf(n);
    if (firstNumber(v) !== n) return;
    const name = nameOfValue(v);
    // 0 starts a counter or a sum; it is not a limit.
    if (name !== null && v.getText() !== "0" && (isLimitName(name) || isTopConstant(v))) out.push({ file, kind: "number", text: `${name} = ${v.getText()}` });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) word(node.text);
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) word(node.text);
    else if (ts.isNumericLiteral(node)) number(node);
    else if (ts.isArrayLiteralExpression(node)) out.push(...flagNumbers(node.elements).map((t) => ({ file, kind: "number" as const, text: t })));
    else if (ts.isCallExpression(node)) out.push(...flagNumbers(node.arguments).map((t) => ({ file, kind: "number" as const, text: t })));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

const scan = (file: string): Found[] => scanText(file, readFileSync(join(ROOT, file), "utf8"));

interface Exception extends Found {
  /** In plain words: why the code may fix this. */
  why: string;
  /** How many times the code has it; a second use is a new finding. One when absent. */
  uses?: number;
}

const CLAUDE_ADAPTER = "the Claude adapter can start these models only; a role that names another model is refused";
const GATES_DEFAULT = "the value of a key of gates.json when the project sets none; the project can change it there";
const RULE_PATH = "the check after each step watches this path: a task that changes it stops";
const CLAUDE_CODE = "a path of Claude Code that holds role texts and skills; Claude Code decides it, not us";

export const EXCEPTIONS: Exception[] = [
  { file: "src/roles/answer-schemas.ts", kind: "number", text: "minLength = 1", why: "the JSON schema of a writer's answer: an empty commit subject is refused" },
  { file: "src/roles/problems.ts", kind: "model", text: "opus", why: CLAUDE_ADAPTER },
  { file: "src/roles/problems.ts", kind: "model", text: "sonnet", why: CLAUDE_ADAPTER },
  { file: "src/roles/problems.ts", kind: "model", text: "haiku", why: CLAUDE_ADAPTER },
  { file: "src/roles/call-role.ts", kind: "number", text: "CALLS = 2", why: "a step makes at most two calls of its role: the first, and one more when the first answer is not valid" },
  { file: "src/roles/problems.ts", kind: "path", text: ".claude/agents/", why: CLAUDE_CODE },
  { file: "src/roles/problems.ts", kind: "path", text: ".claude/skills/", why: CLAUDE_CODE },
  { file: "src/roles/diff.ts", kind: "number", text: "MAX_FILE_CHARS = 20_000", why: "a new file is cut at this many characters when a reader gets the diff of the task" },
  { file: "src/roles/diff.ts", kind: "path", text: ":(exclude).claude/tmp", why: "the diff that a reader gets leaves out the temporary files of the tools" },
  { file: "src/switchboard/run-config.ts", kind: "number", text: "maxTurns = 60", why: GATES_DEFAULT },
  { file: "src/switchboard/run-config.ts", kind: "number", text: "stepTimeoutMin = 30", why: GATES_DEFAULT },
  { file: "src/switchboard/run-config.ts", kind: "number", text: "checkTimeoutMin = 15", why: GATES_DEFAULT },
  { file: "src/switchboard/run-config.ts", kind: "number", text: "quietTimeoutMin = 5", why: GATES_DEFAULT },
  { file: "src/switchboard/run-config.ts", kind: "number", text: "maxLoad = 40", why: GATES_DEFAULT },
  { file: "src/switchboard/run-config.ts", kind: "path", text: ".claude/tmp/planted/bases", why: GATES_DEFAULT },
  { file: "src/switchboard/run-config.ts", kind: "number", text: "maxUsd = 40", why: GATES_DEFAULT },
  { file: "src/switchboard/run-config.ts", kind: "number", text: "maxMin = 240", why: GATES_DEFAULT },
  { file: "src/checks/evidence-mask.ts", kind: "number", text: "MIN_VALUE = 8", why: "a shorter value would mask usual words" },
  { file: "src/switchboard/index-file.ts", kind: "path", text: ".agents/switchboard", why: "the folder of the switchboard: the one place that names it" },
  { file: "src/switchboard/index-file.ts", kind: "path", text: ".agents", why: "the check that the parent folder of the switchboard is not a link" },
  { file: "src/guards/work-tree.ts", kind: "path", text: ":(exclude).claude/tmp", why: "the tree of the work tree leaves out the temporary files of the runner, as the old driver does" },
  { file: "src/journal/run-folder.ts", kind: "path", text: ".claude", why: "the folder of the runs of the runner, `.claude/tmp/workflow-runs`: the one place that names it; the hooks read the same path" },
  { file: "src/journal/health-table.ts", kind: "path", text: ".claude/tmp/health.jsonl", why: "the health log that `bin/health` of the harness writes: `health.csv` reads it from this path" },
  { file: "src/guards/guard-check.ts", kind: "path", text: ".claude/settings.json", why: "the settings where the guard of the switchboard must be registered" },
  { file: "src/guards/guard-check.ts", kind: "path", text: ".claude/settings.local.json", why: "the personal settings: `disableAllHooks` may be set there" },
  { file: "src/guards/guard-check.ts", kind: "path", text: ".claude/hooks/guard-file.sh", why: "the file of the guard of the switchboard" },
  { file: "src/guards/guard-check.ts", kind: "path", text: ".claude/hooks/gates-lib.sh", why: "the shell library of the hooks: spec-gate needs runner_run_on_branch from it" },
  { file: "src/guards/watch.ts", kind: "path", text: ".agents/switchboard", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".agents/accepted", why: RULE_PATH },
  { file: "src/guards/allow-list.ts", kind: "path", text: ".claude/bin/allowed", why: "the one matcher of the allow list, a script of the harness: the one place of the runner that names it" },
  { file: "src/guards/allow-list.ts", kind: "number", text: "ALLOWED_TIMEOUT_MS = 10_000", why: "the time limit of one call of the allow list script, a constant of allow1 with no key in gates.json" },
  { file: "src/guards/acceptance-mark.ts", kind: "path", text: ".agents/accepted", why: "the folder of the acceptance marks: the one place that names it; the hooks and the sandbox close the same path" },
  { file: "src/guards/watch.ts", kind: "path", text: ".agents/skills", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/gates.json", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/settings.json", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/settings.local.json", why: "the personal settings: its permissions, hooks, env and sandbox can open a role" },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/bin", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/hooks", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/agents", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/skills", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/rules", why: RULE_PATH },
  { file: "src/guards/watch.ts", kind: "path", text: ".claude/commands", why: RULE_PATH },
  { file: "src/checks/run-check.ts", kind: "number", text: "FAILING_MAX_LINES = 40", why: "how many failing lines of a red check are kept, a constant of defect 60 with no key in gates.json" },
  { file: "src/checks/run-check.ts", kind: "number", text: "FAILING_MAX_CHARS = 300", why: "the length of one kept failing line, a constant of defect 60 with no key in gates.json" },
  { file: "src/checks/norms.ts", kind: "path", text: ".claude/bin/health", why: "the script of the harness that the built-in run name `norms` runs: the one place that names it" },
  { file: "src/runner/start.ts", kind: "number", text: "attempts = 1", why: "a workflow that has no `attempts` gets one try: the first, with no way back" },
  { file: "src/runner/resume.ts", kind: "number", text: "attempts = 1", why: "a resumed run with a comment gets the tries of its workflow again; a workflow with no `attempts` has one" },
  { file: "src/runner/start.ts", kind: "number", text: "attempt = 1", why: "the counter of the attempt of a new run: the first try is number 1" },
  { file: "src/checks/hidden-writer.ts", kind: "number", text: "attempt = 1", why: "the one call of the hidden writer is its first attempt: the number 1, with no retry" },
  { file: "src/guards/machine.ts", kind: "number", text: "pollMs = 15_000", why: "while the load is above maxLoad the run reads it every 15 seconds (Owner, 16/12); the hold time is that of the old load guard" },
  { file: "src/guards/machine.ts", kind: "number", text: "MAX_NAMES = 5", why: "the warning of a cleanup names at most five processes, so a line stays short" },
  { file: "src/checks/evidence-text.ts", kind: "number", text: "LINE_CHARS = 300", why: "the longest line of the output that the evidence file keeps; a longer line is cut" },
  { file: "src/checks/run-check.ts", kind: "number", text: "TAIL_LINES = 50", why: "a red check keeps the last 50 lines of its output, so the report stays short" },
  { file: "src/guards/frozen-manifest.ts", kind: "number", text: "SHOWN = 80", why: "the longest manifest value shown in a change line; a longer one is cut and keyed by its hash" },
  { file: "src/journal/csv.ts", kind: "number", text: "METRICS_FORMAT = 1", why: "the version of the format of the metrics files, the first column of every row; a new column at the end does not change it" },
  { file: "src/journal/defects-table.ts", kind: "number", text: "CELLS = 9", why: "the number of cells of a row of the defects table in docs/defects.md; another number is a bad row" },
  { file: "src/journal/stats-task-runs.ts", kind: "number", text: "WINDOW = 20", why: "the error budget counts the newest 20 task runs, a constant with no key in gates.json" },
  { file: "src/roles/diff.ts", kind: "number", text: "REVIEW_DIFF_LIMIT = 400_000", why: "a diff from a review base longer than this is cut at a file border, and the left-out files are named" },
  { file: "src/roles/diff.ts", kind: "number", text: "NAMED_FILES = 100", why: "the note of the left-out files of a cut diff names at most 100 files, so the note stays short" },
  { file: "src/switchboard/diagram.ts", kind: "number", text: "LINE_WIDTH = 60", why: "the diagram breaks a text into lines of about 60 characters, so a box stays narrow" },
];

const key = (f: Found): string => `${f.file} | ${f.kind} | ${f.text}`;

const found = files().flatMap(scan);
const allowed = new Set(EXCEPTIONS.map(key));
const counts = (list: Found[]): Map<string, number> => list.reduce((m, f) => m.set(key(f), (m.get(key(f)) ?? 0) + 1), new Map<string, number>());

describe("the code of the runner fixes no model, limit or path by itself (brief 11, point 4)", () => {
  it("4: the files of the runner are read", () => {
    expect(files().length).toBeGreaterThan(20);
    expect(files()).toContain("src/commands/start.ts");
    expect(files()).toContain("src/runner/cycle.ts");
  });

  it("4: every model, limit and path in the code is an exception with a reason", () => {
    const unknown = [...new Set(found.map(key))].filter((k) => !allowed.has(k));
    expect(unknown, `not in the list of exceptions (add it with a reason, or move it out of the code):\n${unknown.join("\n")}`).toEqual([]);
  });

  it("4: every exception is still in the code, and used as often as the list says", () => {
    const have = counts(found);
    const wrong = EXCEPTIONS.filter((e) => (have.get(key(e)) ?? 0) !== (e.uses ?? 1)).map((e) => `${key(e)}: ${have.get(key(e)) ?? 0} uses, the list says ${e.uses ?? 1}`);
    expect(wrong, `the list and the code differ (a second use is a new finding; a missing one must leave the list):\n${wrong.join("\n")}`).toEqual([]);
  });

  it("4: each exception has a reason in plain words", () => {
    for (const e of EXCEPTIONS) expect(e.why.split(/\s+/).length, key(e)).toBeGreaterThanOrEqual(4);
  });

  it("4: the list has no exception twice", () => {
    expect(allowed.size).toBe(EXCEPTIONS.length);
  });

  it("4: a second use of an exception is red (proved on the counts)", () => {
    const twice = counts(scanText("src/runner/lock.ts", "join(a, '.claude', 'x'); join(b, '.claude', 'cache');"));
    expect(twice.get("src/runner/lock.ts | path | .claude")).toBe(2);
  });

  describe("the scanner finds what it must (proved on small texts)", () => {
    const kinds = (text: string): string[] => scanText("a.ts", text).map((f) => `${f.kind}: ${f.text}`);

    it("a comment is not read", () => {
      expect(kinds("// opus .claude/x\n/* sonnet 5 minutes */\nconst a = 'x';")).toEqual([]);
    });
    it("a model in a string, a template and a list is found", () => {
      expect(kinds("const m = ['opus', `Sonnet`, \"claude-haiku-9\", 'fable'];")).toEqual(["model: opus", "model: Sonnet", "model: claude-haiku-9", "model: fable"]);
    });
    it("a word that only contains the name of a model is not found", () => {
      expect(kinds("const m = 'opusx and unsonneted';")).toEqual([]);
    });
    it("a path is found, in a string and in a template; a message that quotes a path is not", () => {
      expect(kinds("const a = '.claude/hooks'; const b = `.agents/skills/${n}`; const c = 'see .claude/gates.json now'; join(d, '.claude', 'tmp');")).toEqual([
        "path: .claude/hooks",
        "path: .agents/skills/",
        "path: .claude",
      ]);
    });
    it("a number that is given to a name of a limit is found", () => {
      const text = "const CALLS = 2; const o = { attempts: 3, timeoutMin: 10 }; const k = x.attempts ?? 1; function f(turns = 5) {}";
      expect(kinds(text)).toEqual(["number: CALLS = 2", "number: attempts = 3", "number: timeoutMin = 10", "number: attempts = 1", "number: turns = 5"]);
    });
    it("a top-level constant in capitals with a plain number is found, whatever the words of its name are", () => {
      expect(kinds("const SHORTEST_SECRET = 8;")).toEqual(["number: SHORTEST_SECRET = 8"]);
      expect(kinds("export const WINDOW = 20; const TAIL_LINES = 50;")).toEqual(["number: WINDOW = 20", "number: TAIL_LINES = 50"]);
    });
    it("a constant in capitals that is zero, inside a function, in lower case or not a number is not found", () => {
      expect(kinds("const ZERO = 0; function f() { const INNER = 5; } const small = 7; const NAME = 'x'; const SUM = A + 1;")).toEqual([]);
    });
    it("a zero that starts a counter is not a limit", () => {
      expect(kinds("let calls = 0; const o = { turns: 0 };")).toEqual([]);
    });
    it.each([
      ["a product of numbers", "const o = { timeoutMs: 30 * 60_000 };", ["number: timeoutMs = 30 * 60_000"]],
      ["a product with a number first or last", "const a = { timeoutMin: (2 * 3) * 4 };", ["number: timeoutMin = (2 * 3) * 4"]],
      ["as const", "const CALLS = 3 as const;", ["number: CALLS = 3 as const"]],
      ["a parenthesis", "const CALLS = (3);", ["number: CALLS = (3)"]],
      ["a negative number", "const o = { attempts: -1 };", ["number: attempts = -1"]],
      ["a flag and its number in a list", "const args = ['-p', '--max-turns', '40'];", ["number: --max-turns 40"]],
      ["a flag and its number in a call", "spawn('claude', '--max-turns', 40);", ["number: --max-turns 40"]],
      ["a flag with = and its number", "const a = '--max-turns=40';", ["number: --max-turns=40"]],
      ["seconds in the name", "const STEP_SECONDS = 1800;", ["number: STEP_SECONDS = 1800"]],
      ["hours in the name", "const o = { timeoutHours: 2 };", ["number: timeoutHours = 2"]],
      ["ms in the name", "const o = { delayMs: 500 };", ["number: delayMs = 500"]],
      ["max in the name", "const MAX_FILES = 20;", ["number: MAX_FILES = 20"]],
    ])("a limit is found: %s", (_name, text, expected) => {
      expect(kinds(text)).toEqual(expected);
    });
    it.each([
      ["a conversion of a configured value", "const o = { timeoutMs: cfg.stepTimeoutMin * 60_000 };"],
      ["a flag whose value is not a number", "const a = ['--max-turns', cfg.turns];"],
      ["a flag that is not a limit", "const a = ['--port', '8080'];"],
      ["a minus that is a subtraction", "const w = a - 5;"],
    ])("a limit is not found: %s", (_name, text) => {
      expect(kinds(text)).toEqual([]);
    });
    it("a second path in a file that has the exception is counted twice", () => {
      expect(scanText("a.ts", "join(d, '.claude', 'cache'); join(e, '.claude', 'tmp');").filter((f) => f.kind === "path")).toHaveLength(2);
    });
    it("a number in a sum, a loop or a conversion is not a limit", () => {
      expect(kinds("const s = a.calls + 1; for (let n = 1; n <= 3; n++) {} const ms = cfg.timeoutMin * 60_000; const w = 60;")).toEqual([]);
    });
  });
});
