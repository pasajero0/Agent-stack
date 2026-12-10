/**
 * Path replacement and the secret scan for `agent-stack metrics archive` (spec metrics1, AC-5, AC-9, AC-15).
 * Pure: no file system. The caller passes each path both as given and by `realpath`.
 */

/** One path, or the same path in several forms (as given, by `realpath`). */
export type PathList = string | readonly string[];

export interface CleanPaths {
  repo: PathList;
  /** `os.tmpdir()`; the fixed temp folders (/var/folders/…/T, /private/tmp, /tmp) are always added. */
  tmp: PathList;
  home: PathList;
}

export type HitKind = "home path" | "api key" | "github token" | "private key" | "e-mail";

/** A hit names the line (from 1) and the kind; it never carries the matched text (AC-9). */
export interface Hit {
  line: number;
  kind: HitKind;
}

/** A path matches only when the next character is not one of `A-Za-z0-9._-` (AC-5). */
const NEXT_OK = "(?![A-Za-z0-9._-])";
/** `/private/tmp` and `/tmp` also need a previous character not one of `A-Za-z0-9._~-`, so `.claude/tmp` stays. */
const PREV_OK = "(?<![A-Za-z0-9._~-])";

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Non-empty forms without trailing slashes, longest first, so a longer form is not cut by a shorter one. */
function forms(list: PathList): string[] {
  const all = (typeof list === "string" ? [list] : [...list]).map((p) => p.replace(/\/+$/, ""));
  return [...new Set(all.filter((p) => p !== ""))].sort((a, b) => b.length - a.length);
}

/**
 * A given path matches only at a path start, as the fixed temp folders do: on Linux `os.tmpdir()` is `/tmp`, and
 * without PREV_OK it would also cut `.claude/tmp/runs` and `/private/tmp`.
 */
const literal = (path: string): RegExp => new RegExp(`${PREV_OK}${escapeRe(path)}${NEXT_OK}`, "g");

/** The fixed temp folders, in the order of AC-5. */
const FIXED_TMP: readonly RegExp[] = [
  new RegExp(`/private/var/folders/[^/\\s]+/[^/\\s]+/T${NEXT_OK}`, "g"),
  new RegExp(`/var/folders/[^/\\s]+/[^/\\s]+/T${NEXT_OK}`, "g"),
  new RegExp(`${PREV_OK}/private/tmp${NEXT_OK}`, "g"),
  new RegExp(`${PREV_OK}/tmp${NEXT_OK}`, "g"),
];

/** Replace, in this order (m4): the repo path → `<repo>`; the temp folders → `<tmp>`; the home folder → `~`. */
export function replacePaths(text: string, paths: CleanPaths): string {
  const steps: [RegExp, string][] = [
    ...forms(paths.repo).map((p): [RegExp, string] => [literal(p), "<repo>"]),
    ...forms(paths.tmp).map((p): [RegExp, string] => [literal(p), "<tmp>"]),
    ...FIXED_TMP.map((re): [RegExp, string] => [re, "<tmp>"]),
    ...forms(paths.home).map((p): [RegExp, string] => [literal(p), "~"]),
  ];
  return steps.reduce((out, [re, to]) => out.replace(re, to), text);
}

const API_KEY = /sk-ant-[A-Za-z0-9_-]{20,}/;
const GITHUB_TOKEN = /(?:gh[pos]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})/;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
/** One local-part character: `A-Za-z0-9._%+-`. */
const LOCAL_CHAR = /[A-Za-z0-9._%+-]/;
/** The domain, read from just after an `@` (sticky: it must start there). */
const DOMAIN = /((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})(?![A-Za-z0-9-])/y;

const SERVICE_ADDRESSES: ReadonlySet<string> = new Set([
  "noreply@anthropic.com",
  "noreply@github.com",
  "git@github.com",
]);
const RESERVED_DOMAINS = ["example.com", "example.org", "example.net"];
const RESERVED_ENDINGS = [".example", ".invalid", ".test", ".localhost"];

/** AC-15: reserved test domains and service addresses pass; every other address is a hit. */
function isAllowedEmail(address: string, domain: string): boolean {
  const a = address.toLowerCase();
  const d = domain.toLowerCase();
  if (SERVICE_ADDRESSES.has(a) || d === "users.noreply.github.com") return true;
  if (RESERVED_DOMAINS.some((r) => d === r || d.endsWith(`.${r}`))) return true;
  return RESERVED_ENDINGS.some((e) => d.endsWith(e));
}

/**
 * Each address of the line, found from its `@`. The local part runs left from the `@` over local-part characters,
 * but not into the address before it, so `a@example.com+b@mail.org` gives `a@example.com` and `+b@mail.org`.
 * Linear: a line with no `@` is not walked at all, and each left walk stops at the `@` before it.
 */
function* emails(line: string): Generator<{ address: string; domain: string }> {
  let floor = 0; // the end of the previous address
  for (let at = line.indexOf("@"); at !== -1; at = line.indexOf("@", at + 1)) {
    let start = at;
    while (start > floor && LOCAL_CHAR.test(line.charAt(start - 1))) start--;
    if (start === at) continue;
    DOMAIN.lastIndex = at + 1;
    const m = DOMAIN.exec(line);
    if (!m) continue;
    floor = DOMAIN.lastIndex;
    yield { address: line.slice(start, floor), domain: m[1] ?? "" };
  }
}

function hasRealEmail(line: string): boolean {
  for (const e of emails(line)) {
    if (!isAllowedEmail(e.address, e.domain)) return true;
  }
  return false;
}

/** One hit per line and kind, sorted by line; `home` is taken as given and by `realpath` (AC-9). */
export function findHits(text: string, paths: { home: PathList }): Hit[] {
  const homes = forms(paths.home);
  const hits: Hit[] = [];
  text.split("\n").forEach((line, i) => {
    const kinds: HitKind[] = [];
    if (API_KEY.test(line)) kinds.push("api key");
    if (GITHUB_TOKEN.test(line)) kinds.push("github token");
    if (PRIVATE_KEY.test(line)) kinds.push("private key");
    if (hasRealEmail(line)) kinds.push("e-mail");
    if (homes.some((h) => line.includes(h))) kinds.push("home path");
    for (const kind of kinds) hits.push({ line: i + 1, kind });
  });
  return hits;
}
