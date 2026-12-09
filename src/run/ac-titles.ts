/**
 * Q1, defect 127: the tests of a diff that pin an acceptance criterion and were changed. A test pins a criterion if
 * its title names an AC id (AC-3, AC_3). A change is a removed or changed title line, or a removed or changed expect
 * or assert call inside such a test. Fixture data and comments are not a change.
 */

const AC_ID = /(?:^|[^A-Za-z0-9])AC[-_]\d+(?![0-9])/;
const JS_TEST = /(?<![\w$.])(?:it|test|describe)((?:\s*\.\s*\w+)*)\s*(?=[(`])/g;
/** The modifiers whose first call (or template) is a table or a condition; the title is in the second call. */
const TWO_CALLS = /\.\s*(?:each|for|skipIf|runIf)\b/;
const JS_ASSERT = /(?<![\w$.])(?:expect|assert\w*)(?:\s*\.\s*\w+)*\s*\(/g;
/** Titles with no call brackets: bats and Ruby. */
const BARE_TEST = /^(?:@test|it|test|describe)\s+["']/;
const PY_DEF = /^\s*(?:async\s+)?def\s+\w+\s*\(/;
const PY_ASSERT = /^(?:assert\b|self\.assert\w*\s*\(|(?:with\s+)?pytest\.raises\b)/;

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
function mask(src: string, python: boolean): { code: string; bare: string } {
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
    if (python ? c === "#" : src.startsWith("//", i) || src.startsWith("/*", i)) {
      const block = src[i + 1] === "*" && !python;
      const found = src.indexOf(block ? "*/" : "\n", i + 2);
      const end = found < 0 ? src.length : found + (block ? 2 : 0);
      blank(code, i, end);
      blank(bare, i, end);
      i = end;
      continue;
    }
    const triple = python && (src.startsWith('"""', i) || src.startsWith("'''", i));
    const regex = !python && c === "/" && /^$|[(,=:[!&|?{};+\-*%~^}>]/.test(last);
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
    if (c === "`" && !python) {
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

/** The pinned tests that are read line by line: a Python `def` (body by indentation), and bats and Ruby titles. */
function lineTests(code: string, bare: string): PinnedTest[] {
  const lines = code.split("\n");
  const shown = bare.split("\n");
  const indent = (l: string): number => l.length - l.trimStart().length;
  return lines.flatMap((line, i) => {
    const title = (shown[i] ?? "").trim();
    const def = PY_DEF.test(line);
    if (!(def || BARE_TEST.test(line.trim())) || !AC_ID.test(title)) return [];
    const asserts: string[] = [];
    for (let j = i + 1; def && j < lines.length; j++) {
      const text = (lines[j] ?? "").trim();
      if (text !== "" && indent(lines[j] ?? "") <= indent(line) && !/^[)\]"']/.test(text)) break;
      if (!PY_ASSERT.test(text)) continue;
      let end = j;
      for (let d = depth(text); d > 0 && end + 1 < lines.length; ) d += depth(lines[++end] ?? "");
      asserts.push(squash(shown.slice(j, end + 1).join("\n")));
      j = end;
    }
    return [{ title, asserts }];
  });
}

function pinnedTests(lines: string[]): PinnedTest[] {
  const src = lines.join("\n");
  const python = lines.some((l) => PY_DEF.test(l) && /:\s*(?:#.*)?$/.test(l));
  const { code, bare } = mask(src, python);
  return [...(python ? [] : jsTests(code, bare)), ...lineTests(code, bare)];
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
export function removedAcTitles(diff: string): string[] {
  const lines = diff.split(/\r?\n/);
  const side = (mark: "-" | "+"): string[] =>
    lines.filter((l) => (l.startsWith(mark) && !l.startsWith(mark.repeat(3))) || l.startsWith(" ")).map((l) => l.slice(1));
  const after = byTitle(pinnedTests(side("+")));
  return [...byTitle(pinnedTests(side("-")))]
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
