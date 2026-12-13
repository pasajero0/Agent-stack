#!/usr/bin/env node
// Code map from the code (ADR 0019). Writes CODEMAP.md of this repo; never edit that file by hand.
// The layer list comes from the `forbidden` rules of .dependency-cruiser.cjs, the entry guards from scripts/arch-scan.mjs.
// The output is sorted and has no dates.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { countHeaderless, docLine } from "./arch/headers.mjs";
import { scanBlockTests } from "./arch/block-tests.mjs";
import { scanDupLists } from "./arch/dup-lists.mjs";
import { ENTRY_GUARDS, ENTRY_RULE, scan } from "./arch-scan.mjs";

/** The most lines the architecture card may have; `buildCodemap` throws when the card is longer. */
const CARD_MAX_LINES = 80;

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The layer rules of this repo's `.dependency-cruiser.cjs`: the `forbidden` rules that name a `from.path` (not
 * `no-circular`). Each is `{ comment, name, from }`; the layer's name is the part of the comment before the first `:`.
 * `from.path` may be one pattern or an array of them (the parts are joined with `|`). A rule without a comment throws.
 */
export function layerRules(config = createRequire(import.meta.url)("../.dependency-cruiser.cjs")) {
  return config.forbidden
    .filter((r) => r.from?.path)
    .map((r) => {
      if (!r.comment) throw new Error(`Layer rule "${r.name}" in .dependency-cruiser.cjs has no comment; the code map needs it`);
      const paths = [r.from.path].flat();
      return { comment: r.comment, name: r.comment.split(":")[0].trim(), from: new RegExp(paths.join("|")) };
    });
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

export { docLine };

const STATEMENT = /^(?:import|export)\s+(type\s+)?(?:[^;"'`]*?\bfrom\s*|(?=["']))["']([^"']+)["']/gm;
const DYNAMIC = /\bimport\(\s*["']([^"']+)["']\s*\)/g;

/** The relative runtime import specifiers of a source text (type-only imports are left out). */
export function runtimeImports(src) {
  const out = [];
  for (const m of src.matchAll(STATEMENT)) if (!m[1]) out.push(m[2]);
  for (const line of src.split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) continue;
    for (const m of line.matchAll(DYNAMIC)) out.push(m[1]);
  }
  return out.filter((s) => s.startsWith("."));
}

/** The module names a script imports from the folder `prefix` (`./arch/` or `./`), as a Set. */
function importsFrom(file, prefix) {
  if (!fs.existsSync(file)) return new Set();
  const re = new RegExp(`from\\s+["']${prefix.replace(/[./]/g, "\\$&")}([\\w-]+)\\.mjs["']`, "g");
  return new Set([...fs.readFileSync(file, "utf8").matchAll(re)].map((m) => m[1]));
}

/**
 * The modules in `<root>/scripts/arch/`, sorted, grouped by who imports them (read from the code): the rule modules
 * (`arch-scan.mjs` imports them), the shared code (another arch module imports it), the audit modules
 * (only `audit-release.mjs` imports them), and the rest.
 */
function archModules(root) {
  const dir = path.join(root, "scripts", "arch");
  if (!fs.existsSync(dir)) return "";
  // A module marked `@deprecated delete:` (first line, second after `#!`) waits for deletion: it is not listed.
  const marked = (f) => {
    const [first = "", second = ""] = fs.readFileSync(path.join(dir, f), "utf8").split(/\r?\n/);
    return (first.startsWith("#!") ? second : first).includes("@deprecated delete:");
  };
  const names = fs.readdirSync(dir).filter((f) => f.endsWith(".mjs") && !marked(f)).map((f) => f.slice(0, -4)).sort(cmp);
  const shared = new Set(names.flatMap((n) => [...importsFrom(path.join(dir, `${n}.mjs`), "./")]));
  const scan = importsFrom(path.join(root, "scripts", "arch-scan.mjs"), "./arch/");
  const audit = importsFrom(path.join(root, "scripts", "audit-release.mjs"), "./arch/");
  const group = (keep) => names.filter(keep).map((n) => `\`${n}\``).join(", ");
  const parts = [
    ["one module per rule", group((n) => scan.has(n) && !shared.has(n))],
    ["shared code", group((n) => shared.has(n))],
    ["the module of the release audit (`audit-release.mjs` only)", group((n) => audit.has(n) && !scan.has(n) && !shared.has(n))],
    ["not imported", group((n) => !scan.has(n) && !shared.has(n) && !audit.has(n))],
  ];
  return parts.filter(([, list]) => list).map(([what, list]) => `${what}: ${list}`).join("; ");
}

const nonSrc = (root) => [
  "| Path | What |",
  "| --- | --- |",
  "| `templates/claude/` | The deployed harness: `hooks/`, `bin/` (`verify`, `trace`, `health`, `allowed`), `agents/`, `skills/`, `commands/`, `rules/`, `_normative.md` (CLAUDE.md sections). |",
  "| `evals/` | Regression task set for the driver (not shipped): `tasks/<id>/`, results in `results/`. The runner is `scripts/eval.mjs`. |",
  `| \`scripts/\` | Repo tools run by \`pnpm\`: \`arch-scan.mjs\` (in \`arch/\`: ${archModules(root)}), \`codemap.mjs\`, \`eval.mjs\`, \`preflight.mjs\` and others. |`,
  "| `tests/` | vitest, mirroring `src/`: `hooks/` runs the shell hooks in temp repos, `e2e/` runs `generate` end to end. |",
  "| `docs/` | `GLOSSARY.md`, `roadmap.md`, `adr/`, `specs/`. |",
];

/** Where a new thing goes: the rows of the architecture card. Data; `buildCodemap` checks each row against the tree. */
const CARD_ROWS = [
  ["gate", "`src/run/flows/gates/`", "`StepKind`, `GATES` in `src/run/core/rules/transitions.ts`; `recordGate` in `scripts/arch/entry.mjs`"],
  ["check", "`src/run/blocks/check/`", "`driverCheck` in `scripts/arch/entry.mjs`"],
  [
    "role",
    "`src/run/adapters/prompts/` (its prompt; a role is a definition, not a new file in src/run/blocks/role/, ADR 0019 §2)",
    "`ROLES` in `src/run/core/config/lists.ts`; `roleSchemas` in `src/run/core/rules/role-schemas.ts`; `ROLE_TOOLS` in `src/run/adapters/claude/args.ts`; `CALL_ROLES` in `src/run/reports/stats/calls.ts`",
  ],
  ["limit reason", "`src/run/core/types/`", "`LimitReason` in `src/run/core/types/types.ts`"],
  [
    "setting or limit value",
    "`src/run/core/config/`",
    "`DEFAULTS` in `src/run/core/config/config.ts` (a gates.json key, never a constant next to logic)",
  ],
  ["report", "`src/run/reports/stats/` or `src/run/reports/metrics/`", "none"],
  [
    "type",
    "the folder that uses it; `src/run/core/types/` when several folders use it (ADR 0019 §1b)",
    "`src/run/core/types/types.ts`",
  ],
  ["constant", "`src/run/core/config/`", "a list: `SEVERITIES`, `IMPLEMENT_STATUSES`, `SPEC_VERDICTS`, `STEP_KINDS` in `src/run/core/config/lists.ts`"],
];

const ticks = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

/** Throws when a row of CARD_ROWS is false for `root`: a folder is missing, a list item does not hold. */
function checkCardRows(root) {
  const has = (p) => fs.existsSync(path.join(root, p));
  const isDir = (p) => fs.statSync(path.join(root, p), { throwIfNoEntry: false })?.isDirectory() ?? false;
  const fail = (kind, item, why) => {
    throw new Error(`Architecture card row "${kind}": ${item} ${why}`);
  };
  for (const [kind, folder, list] of CARD_ROWS) {
    for (const f of ticks(folder)) if (!isDir(f.replace(/\/$/, ""))) fail(kind, f, "is not a folder");
    for (const raw of list.split(";")) {
      const item = raw.trim();
      if (item.startsWith("none")) break;
      const toks = ticks(item);
      if (toks.length === 0) continue;
      const file = toks[toks.length - 1];
      if (!has(file)) fail(kind, file, "does not exist");
      if (toks.length === 1) continue;
      const text = fs.readFileSync(path.join(root, file), "utf8");
      for (const name of toks.slice(0, -1)) {
        if (!new RegExp(`(^|[^A-Za-z0-9_$])${name.replace(/[.*+?^${}()|[\]\\$]/g, "\\$&")}([^A-Za-z0-9_$]|$)`).test(text)) fail(kind, name, `is not in ${file}`);
      }
    }
  }
}

/** The lines of the architecture card (first section of CODEMAP.md). */
function cardLines(root) {
  const out = ["## Architecture card", "", "### Layers", ""];
  for (const l of layerRules()) out.push(`- ${l.comment}`);
  out.push("", "### Where a new thing goes", "", "| Kind | Folder | List it extends |", "| --- | --- | --- |");
  for (const [kind, folder, list] of CARD_ROWS) out.push(`| ${kind} | ${folder} | ${list} |`);
  out.push("", "### Blocks and entry functions", "");
  const dir = path.join(root, "src", "run", "blocks");
  const names = fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(cmp)
    : [];
  for (const n of names) {
    const block = `src/run/blocks/${n}`;
    const hit = ENTRY_GUARDS.flatMap((g) => [...g.allowed].sort(cmp).map((f) => [g.fn, f])).find(([, f]) => f.startsWith(`${block}/`));
    if (!hit) {
      out.push(`- \`${block}\` — entry: not guarded`);
      continue;
    }
    const file = path.join(root, hit[1]);
    const doc = fs.existsSync(file) ? docLine(fs.readFileSync(file, "utf8")) : "";
    out.push(`- \`${block}\` — entry \`${hit[0]}\` (\`${hit[1]}\`): ${doc || "—"}`);
  }
  out.push("");
  if (out.length > CARD_MAX_LINES) throw new Error(`Architecture card has ${out.length} lines; the limit is ${CARD_MAX_LINES}`);
  return out;
}

/** Returns the text of CODEMAP.md for the repo at `root`. */
export function buildCodemap(root = ".") {
  const srcDir = path.join(root, "src");
  const files = fs.existsSync(srcDir)
    ? walk(srcDir)
        .filter((f) => f.endsWith(".ts"))
        .map((f) => path.relative(root, f).split(path.sep).join("/"))
        .sort(cmp)
    : [];
  const texts = new Map(files.map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")]));
  const dirOf = (f) => path.posix.dirname(f);
  const folders = [...new Set(files.map(dirOf))].sort(cmp);

  const out = [];
  out.push("# CODEMAP — agent-stack", "");
  out.push("<!-- Generated by scripts/codemap.mjs. Never edit by hand: run `pnpm codemap`. -->", "");

  // (0) architecture card; the rows are always checked against `root`
  checkCardRows(root);
  out.push(...cardLines(root));

  // (1) entry and wiring
  out.push("## Entry / wiring", "");
  let shimTarget = "dist/index.js";
  const shim = path.join(root, "bin", "cli.mjs");
  if (fs.existsSync(shim)) {
    const m = /import\s*\(?\s*["']\.\.\/([^"']+)["']/.exec(fs.readFileSync(shim, "utf8"));
    if (m) shimTarget = m[1];
  }
  out.push(`\`bin/cli.mjs\` → \`${shimTarget}\` → \`src/index.ts\` → \`src/cli.ts\` → \`src/commands\``, "");
  const cliText = texts.get("src/cli.ts") ?? "";
  const commands = [
    ...new Set(
      runtimeImports(cliText)
        .filter((s) => s.startsWith("./commands/"))
        .map((s) => `src/commands/${s.slice("./commands/".length).replace(/\.js$/, ".ts")}`),
    ),
  ].sort(cmp);
  out.push(`Command files wired in \`src/cli.ts\`: ${commands.length ? commands.map((c) => `\`${c}\``).join(", ") : "—"}.`, "");

  // (2) and (3) one section per folder, with its layer
  out.push("## Folders of src/", "");
  const rules = layerRules();
  for (const dir of folders) {
    out.push(`### ${dir}`, "");
    const probe = `${dir}/x.ts`;
    // Only the first matching rule: the config lists the layer rules of a folder before the cross rule that covers every
    // driver layer (that one is a rule, not a layer). The "### Layers" list of the card keeps all rules.
    const layer = rules.find((l) => l.from.test(probe));
    out.push(`Layer: ${layer ? layer.name : "—"}`, "");
    for (const f of files.filter((x) => dirOf(x) === dir)) {
      out.push(`- \`${path.posix.basename(f)}\` — ${docLine(texts.get(f)) || "—"}`);
    }
    out.push("");
  }

  // (4) folder import edges
  const edges = new Map();
  for (const f of files) {
    for (const spec of runtimeImports(texts.get(f))) {
      const target = path.posix.normalize(path.posix.join(dirOf(f), spec));
      const to = dirOf(target);
      const from = dirOf(f);
      if (to === from || !folders.includes(to)) continue;
      const k = `${from} → ${to}`;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  }
  out.push("## Folder imports (runtime only)", "");
  const keys = [...edges.keys()].sort(cmp);
  if (keys.length === 0) out.push("none");
  for (const k of keys) out.push(`- ${k}: ${edges.get(k)}`);
  out.push("");

  // (5) blocks
  out.push("## Blocks", "");
  for (const g of ENTRY_GUARDS) {
    out.push(`Files allowed to call \`${g.fn}\`:`, "");
    for (const f of [...g.allowed].sort(cmp)) out.push(`- \`${f}\``);
    out.push("");
  }
  const found = scan(root);
  const entry = found.filter((v) => v.rule.startsWith(`${ENTRY_RULE}:`)).length;
  out.push(`- one-entry violations: ${entry}`);
  out.push(`- files without a header: ${countHeaderless(root)}`);
  out.push(`- duplicate rule list pairs: ${scanDupLists(root).count}`);
  out.push(`- blocks without a test that names them: ${scanBlockTests(root).count}`, "");

  // (6) the rest
  out.push("## Other folders", "", ...nonSrc(root), "");
  return out.join("\n");
}

const here = path.dirname(fileURLToPath(import.meta.url));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(here, "..");
  fs.writeFileSync(path.join(root, "CODEMAP.md"), buildCodemap(root));
}
