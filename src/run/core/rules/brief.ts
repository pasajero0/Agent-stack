/**
 * The task brief's content checks and its file text (taskplan1 Contract, AC-7). Pure: no git, no fs; the caller passes
 * the allow list check and neverFails. The shape (fields, enums) is briefOf's in schemas.ts. Spec: docs/specs/taskplan1/SPEC.md.
 */
import { MAX_BRIEF_FILES, MAX_BRIEF_GOAL } from "../config/lists.js";
import { briefOf, type Brief } from "./schemas.js";

/** The verify checks the caller owns: each returns why the command is refused, or null. */
interface VerifyChecks {
  /** The allow list (`.claude/bin/allowed`): the refusal reason, or null when allowed. */
  allowed: (cmd: string) => string | null;
  /** The pattern that keeps the command from failing, or null. */
  neverFails: (cmd: string) => string | null;
}

/** Why a text field cannot be written to the brief file and read back, or null. */
function textProblem(v: string): string | null {
  if (v.trim() === "") return "must not be empty";
  if (/[\r\n]/.test(v)) return "must be one line";
  const ch = /[`|<>]/.exec(v)?.[0];
  return ch === undefined ? null : `must not hold ${ch}`;
}

/** Why a path may not be in a brief (m8): absolute, a `..` segment, or under .git/ or .claude/; or null. */
function pathProblem(p: string): string | null {
  if (/^([/\\~]|[A-Za-z]:)/.test(p)) return "is absolute";
  const segments = p.split(/[/\\]/);
  if (segments.includes("..")) return "has a .. segment";
  // Lower case: on macOS `.Claude/` is the same folder as `.claude/`.
  const first = segments.find((s) => s !== "" && s !== ".")?.toLowerCase();
  return first === ".git" || first === ".claude" ? `is under ${first}/` : null;
}

const withoutDotSlash = (p: string): string => p.replace(/^(\.\/)+/, "");

/** Every problem of the brief's content (AC-7), in field order; [] when it is valid. */
export function checkBrief(brief: Brief, checks: VerifyChecks): string[] {
  const problems: string[] = [];
  const text = (name: string, v: string): boolean => {
    const p = textProblem(v);
    if (p !== null) problems.push(`${name} ${p}`);
    return p === null;
  };
  const path = (name: string, v: string): void => {
    if (!text(name, v)) return;
    const p = pathProblem(v);
    if (p !== null) problems.push(`${name} ${p}`);
  };
  if (text("goal", brief.goal) && brief.goal.length > MAX_BRIEF_GOAL) problems.push(`goal must be at most ${MAX_BRIEF_GOAL} characters`);
  if (brief.files.length < 1 || brief.files.length > MAX_BRIEF_FILES)
    problems.push(`files must name 1 to ${MAX_BRIEF_FILES} paths; it names ${brief.files.length}`);
  const seen = new Set<string>();
  brief.files.forEach((f, i) => {
    const name = `files[${i}] ${JSON.stringify(f)}`;
    path(name, f);
    const key = withoutDotSlash(f);
    if (seen.has(key)) problems.push(`${name} names ${key} twice`);
    seen.add(key);
  });
  brief.newThings.forEach((t, i) => {
    text(`newThings[${i}].name`, t.name);
    path(`newThings[${i}].folder`, t.folder);
    text(`newThings[${i}].extends`, t.extends);
  });
  if (text("verify", brief.verify)) {
    const refused = checks.allowed(brief.verify);
    if (refused !== null) problems.push(`verify is refused by the allow list: ${refused}`);
    const never = checks.neverFails(brief.verify);
    if (never !== null) problems.push(`verify cannot fail (${never})`);
  }
  return problems;
}

/** The brief file text in the Contract format; the New things section holds `none` when there is no new thing. */
export function renderBrief(runId: string, brief: Brief): string {
  const things =
    brief.newThings.length === 0
      ? ["none"]
      : [
          "| Kind | Name | Folder | Extends |",
          "| --- | --- | --- | --- |",
          ...brief.newThings.map((t) => `| ${t.kind} | ${t.name} | \`${t.folder}\` | ${t.extends} |`),
        ];
  return [
    `# Task brief ${runId}`,
    "",
    `Goal: ${brief.goal}`,
    `Size: ${brief.tier} · ${brief.complexity}`,
    `Verify: \`${brief.verify}\``,
    "",
    "## Files",
    "",
    ...brief.files.map((f) => `- \`${f}\``),
    "",
    "## New things",
    "",
    ...things,
    "",
  ].join("\n");
}

const BODY =
  /^Goal: (.*)\nSize: (.*) · (.*)\nVerify: `(.*)`\n\n## Files\n\n((?:- `.*`\n)*)\n## New things\n\n(?:none\n|\| Kind \| Name \| Folder \| Extends \|\n\| --- \| --- \| --- \| --- \|\n((?:\|.*\|\n)+))$/;
const ROW = /^\| ([^|]*) \| ([^|]*) \| `([^|]*)` \| ([^|]*) \|$/;
const NOT_CONTRACT = "the brief file is not in the Contract format (docs/specs/taskplan1/SPEC.md)";

/** The raw fields of a brief file text, or why the text is not in the Contract format. */
function fieldsOf(text: string, runId: string): Record<string, unknown> | string {
  const head = `# Task brief ${runId}\n\n`;
  if (!text.startsWith(head)) return `the brief file must start with the line "# Task brief ${runId}"`;
  const m = BODY.exec(text.slice(head.length));
  if (m === null) return NOT_CONTRACT;
  const files = (m[5] ?? "").split("\n").filter((l) => l !== "").map((l) => l.slice("- `".length, -1));
  const newThings: unknown[] = [];
  for (const line of (m[6] ?? "").split("\n").filter((l) => l !== "")) {
    const r = ROW.exec(line);
    if (r === null) return NOT_CONTRACT;
    newThings.push({ kind: r[1], name: r[2], folder: r[3], extends: r[4] });
  }
  return { goal: m[1], tier: m[2], complexity: m[3], verify: m[4], files, newThings };
}

/** Reads a brief file text (LF or CRLF) back and checks it with checkBrief; the brief, or its problems. */
export function readBrief(
  text: string,
  runId: string,
  checks: VerifyChecks
): { ok: true; brief: Brief } | { ok: false; problems: string[] } {
  const lf = text.split("\r\n").join("\n");
  const fields = fieldsOf(lf, runId);
  if (typeof fields === "string") return { ok: false, problems: [fields] };
  const brief = briefOf(fields);
  if (typeof brief === "string") return { ok: false, problems: [brief] };
  const problems = checkBrief(brief, checks);
  if (problems.length > 0) return { ok: false, problems };
  // The text must be exactly what renderBrief writes, so a brief reads back equal.
  return renderBrief(runId, brief) === lf ? { ok: true, brief } : { ok: false, problems: [NOT_CONTRACT] };
}
