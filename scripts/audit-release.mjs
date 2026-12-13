#!/usr/bin/env node
// Audit as a release step (ADR 0019): writes docs/audit/<version>.md and exits 1 when a count is above its baseline.
// Usage: node scripts/audit-release.mjs [root]   (root defaults to this repo)
// The counts come from the arch rule modules, scripts/complexity.mjs and scripts/codemap.mjs; nothing is copied.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCodemap } from "./codemap.mjs";
import { analyze, LIMIT } from "./complexity.mjs";
import { ENTRY_GUARDS, readBaseline, scan, scanClones, scanDead } from "./arch-scan.mjs";
import { countHeaderless } from "./arch/headers.mjs";
import { isCommentLine, tsFiles } from "./arch/core.mjs";
import { scanTests } from "./arch/tests.mjs";
import { scanDupLists } from "./arch/dup-lists.mjs";
import { scanBlockTests } from "./arch/block-tests.mjs";
import { runTools } from "./arch/tools.mjs";

const wordOf = (fn) => new RegExp(`(^|[^A-Za-z0-9_$])${fn}([^A-Za-z0-9_$]|$)`);

/** Counts the src files that name `fn` outside comments. */
function placesCalling(root, files, fn) {
  const word = wordOf(fn);
  return files.filter((f) =>
    fs
      .readFileSync(path.join(root, f), "utf8")
      .split(/\r?\n/)
      .some((l) => !isCommentLine(l.trim()) && word.test(l)),
  ).length;
}

/** Counts the functions of src/ over the complexity limit. */
function complexOver(root, files) {
  let n = 0;
  for (const f of files) {
    for (const fn of analyze(f, fs.readFileSync(path.join(root, f), "utf8"))) if (fn.complexity > LIMIT) n++;
  }
  return n;
}

/** Returns `{ version, rows, stale, failed, report }` for the repo at `root`. */
export function audit(root) {
  const base = readBaseline(path.join(root, "scripts", "arch-baseline.json"));
  const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  const files = tsFiles(root, "src");
  const found = scan(root);
  const entryBase = base.entries.filter((e) => ENTRY_GUARDS.some((g) => wordOf(g.fn).test(e.import))).length;
  const entryNow = found.filter((v) => ENTRY_GUARDS.some((g) => v.rule.endsWith(`: ${g.fn}`))).length;
  const { dead, testsOnly } = scanDead(root);
  const tests = scanTests(root);
  const dups = scanDupLists(root);
  const driverGuard = ENTRY_GUARDS.find((g) => g.fn === "driverCheck");
  const rows = [
    ["layer violations", found.length - entryNow, base.entries.length - entryBase],
    ["one-entry violations", entryNow, entryBase],
    ["clone pairs in src/run", scanClones(root).count, base.clones ?? 0],
    ["duplicate rule list pairs", dups.count, (base.dupLists ?? []).length],
    ["blocks without a test that names them", scanBlockTests(root).count, (base.blocksWithoutTest ?? []).length],
    ["dead exports in src", dead.length, base.dead ?? 0],
    ["files without a header in src", countHeaderless(root), base.headerless ?? 0],
    ["test files that read the repo's own .claude/", tests.claude.length, (base.testsReadClaude ?? []).length],
    ["test files that leave temp folders", tests.tmp.length, (base.testsLeakTemp ?? []).length],
    [`functions over complexity ${LIMIT} in src`, complexOver(root, files), base.complexOver10 ?? 0],
    ["places that call driverCheck", placesCalling(root, files, "driverCheck"), driverGuard.allowed.length],
  ].map(([name, count, baseline]) => ({ name, count, baseline, over: count > baseline }));

  const mapFile = path.join(root, "CODEMAP.md");
  const stale = !fs.existsSync(mapFile) || fs.readFileSync(mapFile, "utf8") !== buildCodemap(root);
  const over = rows.filter((r) => r.over);
  const tools = runTools(root);
  const toolsFail = tools.filter((t) => t.status === "fails");
  const lines = [
    `# Release audit ${version}`,
    "",
    "| Count | Now | Baseline | Status |",
    "| --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.name} | ${r.count} | ${r.baseline} | ${r.over ? "ABOVE BASELINE" : "ok"} |`),
    "",
    "| Tool check | Result | Known findings |",
    "| --- | --- | --- |",
    ...tools.map((t) => `| ${t.script} (${t.label}) | ${t.status} | ${t.status === "not set up" ? "-" : t.known} |`),
    "",
    ...(dups.count > 0
      ? ["Duplicate rule lists (same items in two files):", ...dups.pairs.map(([a, b, items]) => `- \`${a}\` and \`${b}\`: ${items.join(", ")}`), ""]
      : []),
    `Dead exports used by tests only: ${testsOnly.length}`,
    "",
    `CODEMAP.md: ${stale ? "STALE (run `pnpm codemap`)" : "fresh"}`,
    "",
    over.length === 0 && !stale && toolsFail.length === 0
      ? "Result: pass."
      : `Result: fail. ${[
          ...over.map((r) => `${r.name} is above its baseline`),
          ...(stale ? ["CODEMAP.md is stale"] : []),
          ...toolsFail.map((t) => `tool check ${t.script} fails`),
        ].join("; ")}.`,
    "",
  ];
  return { version, rows, tools, stale, failed: over.length > 0 || stale || toolsFail.length > 0, report: lines.join("\n") };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const result = audit(root);
  const out = path.join(root, "docs", "audit", `${result.version}.md`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, result.report);
  console.log(result.report);
  if (result.failed) {
    for (const r of result.rows.filter((x) => x.over)) console.error(`audit-release: ${r.name}: ${r.count}, baseline ${r.baseline}`);
    if (result.stale) console.error("audit-release: CODEMAP.md is stale");
    for (const t of result.tools.filter((x) => x.status === "fails")) console.error(`audit-release: tool check ${t.script} fails:\n${t.tail}`);
    process.exitCode = 1;
  }
}
