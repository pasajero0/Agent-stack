/**
 * Q1, defect 127: the tests of a diff that pin an acceptance criterion and were changed. A test pins a criterion if
 * its title names an AC id (AC-3, AC_3). A change is a removed or changed title line, or a removed or changed expect
 * or assert call inside such a test. Fixture data and comments are not a change. The file extension picks the
 * language, never the text, so a fixture in another language does not change how the file is read.
 */

import { extname } from "node:path";

type Language = "js" | "py" | "bats" | "ruby";

const EXTENSIONS: Record<string, Language> = {
  ".ts": "js",
  ".js": "js",
  ".mjs": "js",
  ".cjs": "js",
  ".tsx": "js",
  ".jsx": "js",
  ".py": "py",
  ".bats": "bats",
  ".rb": "ruby",
};

const AC_ID = /(?:^|[^A-Za-z0-9])AC[-_]\d+(?![0-9])/;
const JS_TEST = /(?<![\w$.])(?:it|test|describe)((?:\s*\.\s*\w+)*)\s*(?=[(`])/g;
/** The modifiers whose first call (or template) is a table or a condition; the title is in the second call. */
const TWO_CALLS = /\.\s*(?:each|for|skipIf|runIf)\b/;
const JS_ASSERT = /(?<![\w$.])(?:expect|assert\w*)(?:\s*\.\s*\w+)*\s*\(/g;
/** Titles with no call brackets: bats and Ruby. */
const BARE_TEST = /^(?:@test|it|test|describe)\s+["']/;
const PY_DEF = /^\s*(?:async\s+)?def\s+\w+\s*\(/;
const PY_ASSERT = /^(?:assert\b|self\.assert\w*\s*\(|(?:with\s+)?pytest\.raises\b)/;
const BATS_TEST = /^@test\s+["']/;
/** A bats assertion: a `[` or `[[` test command, `run`, or an assert helper. */
const BATS_ASSERT = /(?:^|[\s;&|!(])\[\[?(?=\s)|(?<![\w$./-])(?:run|assert\w*)(?![\w=-])/;
const RUBY_TEST = /^(?:(?:RSpec\.)?(?:it|test|describe)(?:\s*\(\s*|\s+)["']|def\s+test_\w+)/;
const RUBY_ASSERT = /(?<![\w$.:@])(?:expect|assert\w*)(?![\w:])|^(?:end|\})\s*\.\s*(?:to|not_to|to_not)\b/;
const HEREDOC = /(?<!<)<<[-~]?\s*\\?["']?([A-Za-z_]\w*)/;

/** One test whose title names an AC id: its title line and the expect and assert calls of its body. */
interface PinnedTest {
  title: string;
  asserts: string[];
}

/** The index after the literal that closes with `end`, on the same line only unless `multiline`; -1 if none. */
function literalEnd(src: string, from: number, end: string, multiline: boolean): number {
  let inClass = false;
  for (let i = from; i < src.length; i++) {
    if (src[i] === "\\") i++;
    else if (!multiline && src[i] === "\n") return -1;
    else if (end === "/" && (src[i] === "[" || src[i] === "]")) inClass = src[i] === "[";
    else if (!inClass && src.startsWith(end, i)) return i + end.length;
  }
  return -1;
}

/**
 * Two copies of the source with the same length and lines: `bare` has the comments blanked; `code` also has the
 * insides of strings and regexes blanked, so only real brackets and names are left.
 */
function mask(src: string, language: Language | undefined): { code: string; bare: string } {
  const python = language === "py";
  /** `#` starts a comment; in bats and Ruby only at the start of a word, so `$#` is none. */
  const hash = python || language === "bats" || language === "ruby";
  const comment = (at: number): boolean =>
    hash
      ? src[at] === "#" && (python || /^[\s;]?$/.test(src[at - 1] ?? ""))
      : src.startsWith("//", at) || src.startsWith("/*", at);
  const code = src.split("");
  const bare = src.split("");
  const blank = (chars: string[], from: number, to: number): void => {
    for (let k = from; k < to; k++) if (chars[k] !== "\n") chars[k] = " ";
  };
  /** The open brace count of each `${` of a template that is still open. */
  const holes: number[] = [];
  let last = "";
  /** Reads template text from `from`; returns the index of the next code character. */
  const template = (from: number): number => {
    let i = from;
    while (i < src.length && src[i] !== "`" && !src.startsWith("${", i)) i += src[i] === "\\" ? 2 : 1;
    blank(code, from, Math.min(i, src.length));
    if (src[i] !== "$") return i + 1;
    holes.push(0);
    return i + 2;
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i] ?? "";
    if (comment(i)) {
      const block = !hash && src[i + 1] === "*";
      const found = src.indexOf(block ? "*/" : "\n", i + 2);
      const end = found < 0 ? src.length : found + (block ? 2 : 0);
      blank(code, i, end);
      blank(bare, i, end);
      i = end;
      continue;
    }
    const triple = python && (src.startsWith('"""', i) || src.startsWith("'''", i));
    const regex = !hash && c === "/" && /^$|[(,=:[!&|?{};+\-*%~^}>]/.test(last);
    if (c === '"' || c === "'" || regex) {
      const quote = triple ? c.repeat(3) : c;
      const end = literalEnd(src, i + quote.length, quote, triple);
      if (end > 0) {
        blank(code, i + quote.length, end - quote.length);
        i = end;
        last = "a";
        continue;
      }
    }
    if (c === "`" && !hash) {
      i = template(i + 1);
      last = "a";
      continue;
    }
    const open = holes.length - 1;
    if (c === "}" && holes[open] === 0) {
      holes.pop();
      i = template(i + 1);
      continue;
    }
    if (open >= 0 && (c === "{" || c === "}")) holes[open] = (holes[open] ?? 0) + (c === "{" ? 1 : -1);
    if (!/\s/.test(c)) last = c;
    i++;
  }
  return { code: code.join(""), bare: bare.join("") };
}

/** How much the bracket depth changes over the text. */
function depth(text: string): number {
  return (text.match(/[([{]/g)?.length ?? 0) - (text.match(/[)\]}]/g)?.length ?? 0);
}

/** The index of the bracket that closes the one at `open`; the text length if none does. */
function closing(code: string, open: number): number {
  let d = 0;
  for (let i = open; i < code.length; i++) {
    d += depth(code[i] ?? "");
    if (d === 0) return i;
  }
  return code.length;
}

const squash = (text: string): string => text.split("\n").map((l) => l.trim()).filter((l) => l !== "").join(" ");
const lineStart = (text: string, at: number): number => text.lastIndexOf("\n", at) + 1;
const lineAt = (text: string, at: number): string => {
  const end = text.indexOf("\n", at);
  return text.slice(lineStart(text, at), end < 0 ? text.length : end).trim();
};

/** The expect and assert calls between `from` and `to`, each with its whole matcher chain. */
function jsAsserts(code: string, bare: string, from: number, to: number): string[] {
  return [...code.slice(from, to).matchAll(JS_ASSERT)].map((m) => {
    const at = from + m.index;
    let end = closing(code, at + m[0].length - 1);
    for (;;) {
      const next = /^\s*(?:\??\.\s*\w+\s*)?\(|^\s*\??\.\s*\w+/.exec(code.slice(end + 1));
      if (!next) break;
      end = next[0].endsWith("(") ? closing(code, end + next[0].length) : end + next[0].length;
    }
    return squash(bare.slice(Math.max(lineStart(bare, at), from), end + 1));
  });
}

/** The pinned tests written as calls: `it("…", …)`, also `.each(table)("…", …)`. */
function jsTests(code: string, bare: string): PinnedTest[] {
  const out: PinnedTest[] = [];
  for (const m of code.matchAll(JS_TEST)) {
    let open = m.index + m[0].length;
    if (TWO_CALLS.test(m[1] ?? "")) {
      const first = code[open] === "`" ? code.indexOf("`", open + 1) : closing(code, open);
      const second = /^\s*\(/.exec(code.slice(first + 1));
      if (first < 0 || !second) continue;
      open = first + second[0].length;
    }
    if (code[open] !== "(") continue;
    const arg = open + 1 + (/^\s*/.exec(code.slice(open + 1))?.[0].length ?? 0);
    const quote = code[arg] ?? "";
    if (!/["'`]/.test(quote)) continue;
    const argEnd = code.indexOf(quote, arg + 1);
    if (argEnd < 0 || !AC_ID.test(bare.slice(arg, argEnd))) continue;
    out.push({ title: lineAt(bare, arg), asserts: jsAsserts(code, bare, argEnd + 1, closing(code, open)) });
  }
  return out;
}

const indent = (l: string): number => l.length - l.trimStart().length;

/** The last line of the assertion that starts at line `from`. */
function assertEnd(lines: string[], from: number, language: Language | undefined): number {
  let end = from;
  const text = (at: number): string => (lines[at] ?? "").trim();
  if (language === "bats") {
    while (text(end).endsWith("\\") && end + 1 < lines.length) end++;
    return end;
  }
  const ruby = language === "ruby";
  for (let d = depth(text(end)); end + 1 < lines.length; d += depth(text(++end))) {
    if (d <= 0 && !(ruby && (/[\\,.]$/.test(text(end)) || text(end + 1).startsWith(".")))) break;
  }
  return end;
}

/** The assertions of the body of the test whose title is at line `at`. */
function bodyAsserts(lines: string[], shown: string[], at: number, language: Language | undefined): string[] {
  const bats = language === "bats";
  const assert = bats ? BATS_ASSERT : language === "ruby" ? RUBY_ASSERT : PY_ASSERT;
  const base = indent(lines[at] ?? "");
  const asserts: string[] = [];
  for (let j = at + 1; j < lines.length; j++) {
    const text = (lines[j] ?? "").trim();
    const outer = text !== "" && indent(lines[j] ?? "") <= base;
    // A bats body ends at its closing brace, so it need not be indented; the others end by indentation.
    if (bats ? (outer && text.startsWith("}")) || BATS_TEST.test(text) : outer && !/^[)\]"']/.test(text)) break;
    const end = assert.test(text) ? assertEnd(lines, j, language) : j;
    if (assert.test(text)) asserts.push(squash(shown.slice(j, end + 1).join("\n")));
    j = end;
    // The text of a bats heredoc is data: it holds no assertion and does not end the body.
    const word = bats && text.includes("<<") ? HEREDOC.exec(shown[j] ?? "")?.[1] : undefined;
    const close = word === undefined ? -1 : shown.findIndex((l, k) => k > j && l.trim() === word);
    if (close > 0) j = close;
  }
  return asserts;
}

/** The pinned tests that are read line by line: Python, bats and Ruby. */
function lineTests(code: string, bare: string, language: Language | undefined): PinnedTest[] {
  const lines = code.split("\n");
  const shown = bare.split("\n");
  const isTitle = (line: string): boolean => {
    if (language === "py") return PY_DEF.test(line);
    if (language === "bats") return BATS_TEST.test(line.trim());
    if (language === "ruby") return RUBY_TEST.test(line.trim());
    return PY_DEF.test(line) || BARE_TEST.test(line.trim());
  };
  return lines.flatMap((line, i) => {
    const title = (shown[i] ?? "").trim();
    if (!isTitle(line) || !AC_ID.test(title)) return [];
    // With no known language, only a `def` has a body that can be read.
    const body = language !== undefined || PY_DEF.test(line);
    return [{ title, asserts: body ? bodyAsserts(lines, shown, i, language) : [] }];
  });
}

/** A file with an unknown extension is masked as JS and searched for both kinds of title. */
function pinnedTests(lines: string[], language: Language | undefined): PinnedTest[] {
  const { code, bare } = mask(lines.join("\n"), language);
  return [
    ...(language === undefined || language === "js" ? jsTests(code, bare) : []),
    ...(language === "js" ? [] : lineTests(code, bare, language)),
  ];
}

/** For each title: how many tests carry it, and their assertions. */
function byTitle(tests: PinnedTest[]): Map<string, { count: number; asserts: string[] }> {
  const map = new Map<string, { count: number; asserts: string[] }>();
  for (const t of tests) {
    const seen = map.get(t.title) ?? { count: 0, asserts: [] };
    map.set(t.title, { count: seen.count + 1, asserts: [...seen.asserts, ...t.asserts] });
  }
  return map;
}

/**
 * Q1: the title lines of the pinned tests that a unified diff of one test file removes or changes. A test is inside
 * the diff only as far as the diff shows it, so the caller asks git for the whole file as context. It compares the
 * old and the new side by title, so a test that only moved or was indented again is no change; a new assertion is none.
 */
export function removedAcTitles(diff: string, file = ""): string[] {
  const language = EXTENSIONS[extname(file).toLowerCase()];
  const lines = diff.split(/\r?\n/);
  const side = (mark: "-" | "+"): string[] =>
    lines.filter((l) => (l.startsWith(mark) && !l.startsWith(mark.repeat(3))) || l.startsWith(" ")).map((l) => l.slice(1));
  const after = byTitle(pinnedTests(side("+"), language));
  return [...byTitle(pinnedTests(side("-"), language))]
    .filter(([title, before]) => {
      const now = after.get(title);
      if (!now || now.count < before.count) return true;
      const left = [...now.asserts];
      return before.asserts.some((a) => {
        const at = left.indexOf(a);
        if (at >= 0) left.splice(at, 1);
        return at < 0;
      });
    })
    .map(([title]) => title);
}
