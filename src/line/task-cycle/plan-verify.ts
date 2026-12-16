/** The Verify command of a task of a plan: one plain command that names its test file and can fail. */
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { neverFails } from "../../run/adapters/run/plan-file.js";
import { checkAllowed } from "../../run/core/config/allow-list.js";

interface Scan {
  words: string[];
  operators: string[];
  current: string | null;
  quote: string | null;
  i: number;
}

/** The operators that join commands, the longest first. */
const OPERATORS = ["&&", "||", "|", ";", "\n"];

function flush(s: Scan): void {
  if (s.current !== null) s.words.push(s.current);
  s.current = null;
}

function push(s: Scan, c: string): void {
  s.current = (s.current ?? "") + c;
}

/** A character inside quotes: a backslash escapes only in double quotes. */
function inQuote(s: Scan, text: string): void {
  const c = text[s.i]!;
  if (c === s.quote) s.quote = null;
  else if (c === "\\" && s.quote === '"' && text[s.i + 1] !== undefined) push(s, text[++s.i]!);
  else push(s, c);
}

function outside(s: Scan, text: string): void {
  const c = text[s.i]!;
  const op = OPERATORS.find((o) => text.startsWith(o, s.i));
  if (c === "'" || c === '"') {
    s.quote = c;
    push(s, "");
  } else if (c === "\\" && text[s.i + 1] !== undefined) push(s, text[++s.i]!);
  else if (op !== undefined) {
    s.operators.push(op === "\n" ? "a newline" : op);
    flush(s);
    s.i += op.length - 1;
  } else if (/\s/.test(c)) flush(s);
  else push(s, c);
}

/** The words of a command and the operators that join commands, both read outside quotes only. */
function scan(command: string): { words: string[]; operators: string[] } {
  const s: Scan = { words: [], operators: [], current: null, quote: null, i: 0 };
  for (; s.i < command.length; s.i++) (s.quote === null ? outside : inQuote)(s, command);
  flush(s);
  return { words: s.words, operators: [...new Set(s.operators)] };
}

const kindOf = (dir: string, path: string): "folder" | "file" | "none" => {
  try {
    const s = statSync(resolve(dir, path));
    return s.isDirectory() ? "folder" : "file";
  } catch {
    return "none";
  }
};

/** A word that looks like a path to a file: it has an extension. A test file that the task will write does not exist yet. */
const looksLikeFile = (text: string): boolean => /^[\w@%+=,./-]*[\w-]\.[A-Za-z0-9]+$/.test(text);

/** Options whose next word is their value, not a path of the command. */
const VALUE_OPTIONS = new Set(["-t", "--testNamePattern", "--config", "-c", "--root", "--dir", "-C", "--filter"]);

/** A verify with this flag passes when its test file is missing, so it cannot fail. */
const PASS_WITH_NO_TESTS = /--(?:passWithNoTests|pass-with-no-tests)(?![\w-])/;

/** The words that are left after the program, the words of the allow-list entry that matched, the options and their values. */
function positional(words: string[], entries: string[]): string[] {
  const matched = entries.map((e) => e.split(/\s+/).filter((w) => w !== "")).filter((e) => e.every((w, i) => words[i] === w));
  const skip = Math.max(1, ...matched.map((e) => e.length));
  const out: string[] = [];
  for (let i = skip; i < words.length; i++) {
    if (VALUE_OPTIONS.has(words[i]!)) i++;
    else if (!words[i]!.startsWith("-")) out.push(words[i]!);
  }
  return out;
}

/** The problems of one Verify command, each as the text after `Task <n>: `. `entries` is the allow list of the project. */
export function verifyProblems(dir: string, verify: string, entries: string[]): { problems: string[]; blocked: string[] } {
  const shown = verify.replace(/\n/g, "\\n");
  const out: string[] = [];
  const never = neverFails(verify) ?? (PASS_WITH_NO_TESTS.test(verify) ? "--passWithNoTests" : null);
  if (never !== null) out.push(`Verify "${shown}" cannot fail (${never}); remove it`);
  const { words, operators } = scan(verify);
  if (operators.length > 0) {
    out.push(`Verify "${shown}" is more than one plain command (it has ${operators.join(", ")}); write one command`);
    return { problems: out, blocked: [] };
  }
  const allowed = checkAllowed(dir, verify);
  if (allowed.kind === "refused") out.push(`Verify "${shown}" is not allowed (${allowed.why}); use a command of run.allowedCommands in .claude/gates.json`);
  const blocked = allowed.kind === "failed" ? [`the allow list check failed for "${shown}": ${allowed.why}`] : [];
  const paths = positional(words, entries).filter((w) => w.includes("/") || w.includes("."));
  const folders = paths.filter((w) => w.endsWith("/") || kindOf(dir, w) === "folder");
  for (const f of folders) out.push(`Verify "${shown}" runs the folder ${f}; name its test file`);
  if (folders.length === 0 && !paths.some((w) => kindOf(dir, w) === "file" || looksLikeFile(w))) {
    out.push(`Verify "${shown}" names no file; name the test file it runs`);
  }
  return { problems: out, blocked };
}
