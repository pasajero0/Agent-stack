// @deprecated delete: replaced by jscpd (.jscpd.json)
// Clone ratchet (ADR 0019). A clone pair is two places in src/run/**/*.ts with the same CLONE_MIN tokens.
// Tokens: no comments; identifiers -> I, strings -> S, numbers -> N; keywords and punctuation stay.
import fs from "node:fs";
import path from "node:path";
import { tsFiles } from "./core.mjs";

export const CLONE_MIN = 60;
const CLONE_KEYWORDS = new Set(
  "const let if else return for of in await async function throw new try catch continue break typeof null undefined true false export import from type interface switch case default while".split(
    " ",
  ),
);
// A window seen in more than CLONE_MAX_PLACES places keeps its first places only: it still gives pairs, so it counts.
const CLONE_MAX_PLACES = 50;
// Files that are data tables: their rows look alike by design, so the clone count skips them.
export const DATA_FILES = [
  { file: "src/run/core/rules/transitions.ts", reason: "the step transition table: one row per step, rows share one shape" },
];
const TOKEN_RE =
  /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|(\n)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|([A-Za-z_$][\w$]*)|(\d+(?:\.\d+)?)|(\S)/g;

/** Returns [[token, line]] of one source text. */
export function tokenize(src) {
  const out = [];
  let line = 1;
  const nl = (s) => (s.match(/\n/g) || []).length;
  for (const m of src.matchAll(TOKEN_RE)) {
    if (m[1] !== undefined) line += nl(m[1]);
    else if (m[2] !== undefined) line++;
    else if (m[3] !== undefined) {
      out.push(["S", line]);
      line += nl(m[3]);
    } else if (m[4] !== undefined) out.push([CLONE_KEYWORDS.has(m[4]) ? m[4] : "I", line]);
    else if (m[5] !== undefined) out.push(["N", line]);
    else out.push([m[6], line]);
  }
  return out;
}

/** Returns {count, pairs}; pairs are [{n, a, b}] longest first, a and b as "file:first-last". */
export function scanClones(root = ".") {
  const files = tsFiles(root, path.join("src", "run"));
  if (files.length === 0) return { count: 0, pairs: [] };
  const toks = {};
  const index = new Map();
  for (const f of files) {
    if (DATA_FILES.some((d) => d.file === f)) continue;
    const t = tokenize(fs.readFileSync(path.join(root, f), "utf8"));
    toks[f] = t;
    for (let i = 0; i + CLONE_MIN <= t.length; i++) {
      const key = t
        .slice(i, i + CLONE_MIN)
        .map((x) => x[0])
        .join(" ");
      const places = index.get(key);
      if (!places) index.set(key, [[f, i]]);
      else if (places.length < CLONE_MAX_PLACES) places.push([f, i]);
    }
  }
  const raw = [];
  for (const places of index.values()) {
    for (let a = 0; a < places.length; a++) {
      for (let b = a + 1; b < places.length; b++) {
        const [fa, ia] = places[a];
        const [fb, ib] = places[b];
        if (fa === fb && Math.abs(ia - ib) < CLONE_MIN) continue;
        // A pair whose previous tokens also match is the continuation of an earlier pair: counted there.
        if (ia > 0 && ib > 0 && toks[fa][ia - 1][0] === toks[fb][ib - 1][0]) continue;
        let n = CLONE_MIN;
        while (toks[fa][ia + n] && toks[fb][ib + n] && toks[fa][ia + n][0] === toks[fb][ib + n][0]) n++;
        raw.push({ fa, fb, sa: ia, ea: ia + n, sb: ib, eb: ib + n });
      }
    }
  }
  // Windows that overlap in both places are one region pair (union-find), so a table row or a shifted copy counts once.
  const parent = raw.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const overlap = (s1, e1, s2, e2) => s1 < e2 && s2 < e1;
  for (let i = 0; i < raw.length; i++) {
    for (let j = i + 1; j < raw.length; j++) {
      const x = raw[i];
      const y = raw[j];
      if (x.fa === y.fa && x.fb === y.fb && overlap(x.sa, x.ea, y.sa, y.ea) && overlap(x.sb, x.eb, y.sb, y.eb)) {
        parent[find(j)] = find(i);
      }
    }
  }
  const regions = new Map();
  raw.forEach((r, i) => {
    const k = find(i);
    const g = regions.get(k);
    if (!g) regions.set(k, { ...r });
    else {
      g.sa = Math.min(g.sa, r.sa);
      g.ea = Math.max(g.ea, r.ea);
      g.sb = Math.min(g.sb, r.sb);
      g.eb = Math.max(g.eb, r.eb);
    }
  });
  const pairs = [...regions.values()].map((g) => ({
    n: Math.max(g.ea - g.sa, g.eb - g.sb),
    a: `${g.fa}:${toks[g.fa][g.sa][1]}-${toks[g.fa][g.ea - 1][1]}`,
    b: `${g.fb}:${toks[g.fb][g.sb][1]}-${toks[g.fb][g.eb - 1][1]}`,
  }));
  pairs.sort((x, y) => y.n - x.n);
  return { count: pairs.length, pairs };
}
