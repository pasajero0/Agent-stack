// Duplicate-rule-list rule (ratchet, baseline in scripts/arch-baseline.json). Finds string lists of 3+ items that two different files both carry.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { posix, walk } from "./core.mjs";

const MIN_ITEMS = 3;
const BRACKETS = /\[([^[\]]*)\]/g;
const ITEM = /^\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`\\\n$]*)`)\s*(?:,|$)/;

/** The string items of the text between brackets, or null when it is not a plain list of strings. */
function itemsOf(body) {
  const items = [];
  let rest = body.trim().replace(/,\s*$/, "");
  while (rest.length > 0) {
    const m = ITEM.exec(rest);
    if (!m) return null;
    items.push(m[1] ?? m[2] ?? m[3]);
    rest = rest.slice(m[0].length);
  }
  return items;
}

/** Every list of MIN_ITEMS or more string items in `text`, as sorted lowercase unique items. */
export function listsIn(text) {
  const out = [];
  for (const m of text.matchAll(BRACKETS)) {
    const items = itemsOf(m[1]);
    if (!items) continue;
    const set = [...new Set(items.map((i) => i.toLowerCase()))].sort();
    if (set.length >= MIN_ITEMS) out.push(set);
  }
  return out;
}

/**
 * The files that git tracks in `root`, relative to it with "/" separators; null when `root` has no `.git` (it is not
 * the top folder of a git work tree). If `root` has a `.git` and git fails, it throws: reading the whole tree would
 * bring back the result that depends on the machine. git runs with no GIT_* variable, so it acts on `root` only.
 */
function trackedFiles(root) {
  if (!fs.existsSync(path.join(root, ".git"))) return null;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  const listed = spawnSync("git", ["-C", root, "ls-files", "-z"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  if (listed.status !== 0) {
    throw new Error(`dup-lists: git ls-files failed in ${root}: ${listed.error?.message ?? listed.stderr.trim()}`);
  }
  return new Set(listed.stdout.split("\0").filter(Boolean));
}

/**
 * The files the rule reads: src/**\/*.ts, templates/claude/**\/*.{json,md,sh}, .claude/gates.json. In a git work tree
 * it reads only the files that git tracks, so a local file (an untracked .claude/gates.json) does not change the
 * result on one machine. A folder with no `.git` (a test folder) is read whole.
 */
function sources(root) {
  const under = (sub, exts) => {
    const dir = path.join(root, sub);
    return fs.existsSync(dir) ? walk(dir).filter((f) => exts.some((e) => f.endsWith(e))) : [];
  };
  const gates = path.join(root, ".claude", "gates.json");
  const tracked = trackedFiles(root);
  return [...under("src", [".ts"]), ...under(path.join("templates", "claude"), [".json", ".md", ".sh"]), ...(fs.existsSync(gates) ? [gates] : [])]
    .map((f) => posix(path.relative(root, f)))
    .filter((f) => tracked === null || tracked.has(f))
    .sort();
}

/** The baseline key of one pair `[a, b, items]`. */
export const dupKey = ([a, b, items]) => `${a} | ${b} | ${items.join(", ")}`;

/** `{ count, pairs }`: the pairs of files `[a, b, items]` that carry the same item set (order and case ignored). */
export function scanDupLists(root = ".") {
  const byKey = new Map();
  for (const file of sources(root)) {
    const keys = new Set(listsIn(fs.readFileSync(path.join(root, file), "utf8")).map((s) => JSON.stringify(s)));
    for (const k of keys) byKey.set(k, [...(byKey.get(k) ?? []), file]);
  }
  const pairs = [];
  for (const [k, files] of byKey) {
    for (let i = 0; i < files.length; i++) {
      for (let j = i + 1; j < files.length; j++) pairs.push([files[i], files[j], JSON.parse(k)]);
    }
  }
  return { count: pairs.length, pairs };
}
