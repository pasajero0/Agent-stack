#!/usr/bin/env node
// Move source files by a map and keep every reference right. Run from the repo root.
// Usage: node scripts/move-layers.mjs <map.json> [--write]
// The map: { "<old path>": "<new path>" | null }; null deletes the file. Paths are from the repo root.
// Without --write it changes nothing and prints four counts. With --write it runs git mv and git rm, then rewrites:
// - relative module specifiers (import, export from, dynamic import, vi.mock) in ts, mts and mjs files under
//   src, tests and scripts, when the file that holds one moved or the file it points at moved;
// - old repo paths written as plain text in files under tests and scripts, json files included.
// Exit 0 on success, 1 with one reason line when it refuses to start, 2 on bad arguments.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const posix = path.posix;
const CODE = /\.(?:ts|mts|mjs)$/;
const TEXT = /\.(?:ts|mts|mjs|js|cjs|json)$/;

const args = process.argv.slice(2);
const write = args.includes("--write");
const rest = args.filter((a) => a !== "--write");
if (rest.length !== 1 || rest[0].startsWith("-")) {
  console.log("usage: node scripts/move-layers.mjs <map.json> [--write]");
  process.exit(2);
}
// The map path from the repo root, so the plain-path rewrite can leave the map file as it is.
const mapFile = path.relative(process.cwd(), path.resolve(rest[0])).split(path.sep).join("/");

function fail(reason) {
  console.error(`move-layers: ${reason}`);
  process.exit(1);
}

function git(gitArgs) {
  return execFileSync("git", gitArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

if (!existsSync(mapFile)) fail(`${mapFile} does not exist`);
let map;
try {
  map = JSON.parse(readFileSync(mapFile, "utf8"));
} catch (e) {
  fail(`${mapFile} is not valid JSON: ${e.message}`);
}
if (map === null || typeof map !== "object" || Array.isArray(map)) fail(`${mapFile} is not an object`);

if (git(["status", "--porcelain"]).trim() !== "") fail("the git tree is not clean");

const tracked = git(["ls-files", "-z"]).split("\0").filter(Boolean);
const known = new Set(tracked);

/** @type {Map<string, string | null>} old path -> new path, or null for a deleted file. */
const moves = new Map();
const targets = new Set();
for (const [from, to] of Object.entries(map)) {
  if (to !== null && typeof to !== "string") fail(`the value of ${from} is not a string or null`);
  if (!existsSync(from)) fail(`${from} does not exist`);
  if (!known.has(from)) fail(`${from} is not a file git tracks`);
  if (to !== null) {
    if (existsSync(to)) fail(`${to} already exists`);
    if (targets.has(to)) fail(`${to} is named twice`);
    targets.add(to);
  }
  moves.set(from, to);
}

const under = (file, dirs) => dirs.some((d) => file.startsWith(`${d}/`));
/** Where a file is after the move: its new path, itself, or null when it is deleted. */
const after = (file) => (moves.has(file) ? moves.get(file) : file);

// How a specifier names a file: the spec ends with `strip`; the file is the spec's path minus `strip` plus `add`.
const FORMS = [
  ["", ""],
  [".js", ".ts"],
  [".js", ".tsx"],
  [".mjs", ".mts"],
  [".cjs", ".cts"],
  ["", ".ts"],
  ["", ".mts"],
  ["", ".mjs"],
  ["", "/index.ts"],
];

/** The repo path and form of the file a relative specifier in `file` points at, or null. */
function resolve(file, spec) {
  const p = posix.normalize(posix.join(posix.dirname(file), spec));
  if (p.startsWith("../")) return null;
  for (const [strip, add] of FORMS) {
    if (!p.endsWith(strip)) continue;
    const target = p.slice(0, p.length - strip.length) + add;
    if (known.has(target)) return { target, strip, add };
  }
  return null;
}

function relative(fromFile, to) {
  const r = posix.relative(posix.dirname(fromFile), to);
  return r.startsWith(".") ? r : `./${r}`;
}

// import ... from "x", export ... from "x", import "x", import("x"), vi.mock("x"), vi.doMock, vi.importActual.
const SPEC =
  /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bvi\.(?:mock|doMock|importActual)(?:<[^>()]*>)?\(\s*)(["'])(\.\.?\/[^"'\n]*)\2/g;

const warnings = [];
let importCount = 0;

/** The text of `file` with its specifiers rewritten for the move. */
function rewriteImports(file, text) {
  const newFile = after(file);
  return text.replace(SPEC, (all, head, quote, spec) => {
    const hit = resolve(file, spec);
    if (!hit) return all;
    const newTarget = after(hit.target);
    if (newTarget === null) {
      warnings.push(`${file} points at the deleted ${hit.target}`);
      return all;
    }
    if (newFile === file && newTarget === hit.target) return all;
    if (!newTarget.endsWith(hit.add)) fail(`${file}: cannot rewrite ${spec}, ${newTarget} does not end with ${hit.add}`);
    const next = relative(newFile, newTarget.slice(0, newTarget.length - hit.add.length)) + hit.strip;
    if (next === spec) return all;
    importCount++;
    return `${head}${quote}${next}${quote}`;
  });
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const renamed = [...moves].filter(([, to]) => to !== null);
// An old path counts only at a path start and end: not inside lib/src/a.ts, not as the start of src/a.tsx.
const OLD = renamed.length
  ? new RegExp(`(?<![\\w./-])(?:${renamed.map(([from]) => escape(from)).join("|")})(?![\\w/-])`, "g")
  : null;
let pathCount = 0;

/** The text of `file` with plain old repo paths replaced by the new ones. */
function rewritePaths(text) {
  if (!OLD) return text;
  return text.replace(OLD, (old) => {
    pathCount++;
    return moves.get(old);
  });
}

/** old path -> new text, for every file whose text changes. */
const edits = new Map();
for (const file of tracked) {
  if (after(file) === null || file === mapFile || !existsSync(file)) continue;
  const code = CODE.test(file) && under(file, ["src", "tests", "scripts"]);
  const plain = TEXT.test(file) && under(file, ["tests", "scripts"]);
  if (!code && !plain) continue;
  const before = readFileSync(file, "utf8");
  let text = before;
  if (code) text = rewriteImports(file, text);
  if (plain) text = rewritePaths(text);
  if (text !== before) edits.set(file, text);
}

const moving = renamed.length;
const deleting = moves.size - moving;
console.log(`files to move: ${moving}`);
console.log(`files to delete: ${deleting}`);
console.log(`import lines to rewrite: ${importCount}`);
console.log(`path strings to rewrite: ${pathCount}`);
for (const w of warnings) console.error(`move-layers: warning: ${w}`);
if (!write) process.exit(0);

for (const [from, to] of renamed) {
  mkdirSync(posix.dirname(to), { recursive: true });
  git(["mv", "--", from, to]);
}
for (const [from, to] of moves) if (to === null) git(["rm", "-q", "--", from]);
for (const [file, text] of edits) writeFileSync(after(file), text);
console.log("done: review with git status and git diff");
