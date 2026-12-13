#!/usr/bin/env node
// Architecture ratchet (ADR 0019): layers, one entry, clones, dead exports. One module per rule in scripts/arch/.
// A violation that is not in scripts/arch-baseline.json fails the run (exit 1). The baseline may only shrink.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deadKey, finish, keyOf, printViolations, readBaseline, tsFiles } from "./arch/core.mjs";
import { countHeaderless } from "./arch/headers.mjs";
import { CLONE_MIN, DATA_FILES, scanClones, tokenize } from "./arch/clones.mjs";
import { DEAD_ENTRY_FILES, scanDead } from "./arch/dead.mjs";
import { ENTRY_GUARDS, ENTRY_RULE, scanEntries } from "./arch/entry.mjs";
import { LAYERS, scanLayers } from "./arch/layers.mjs";
import { scanTests } from "./arch/tests.mjs";
import { scanBlockTests } from "./arch/block-tests.mjs";
import { dupKey, scanDupLists } from "./arch/dup-lists.mjs";
import { runTools } from "./arch/tools.mjs";

export {
  CLONE_MIN,
  DATA_FILES,
  DEAD_ENTRY_FILES,
  ENTRY_GUARDS,
  ENTRY_RULE,
  LAYERS,
  deadKey,
  keyOf,
  readBaseline,
  scanClones,
  scanDead,
  tokenize,
};

/**
 * Scan `<root>/src/**\/*.ts`. Returns [{rule, file, line, import}] with `file` relative to root, with "/" separators.
 */
export function scan(root = ".") {
  const files = tsFiles(root, "src");
  return [...scanLayers(root, files), ...scanEntries(root, files)];
}

const here = path.dirname(fileURLToPath(import.meta.url));

function main() {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(here, "..");
  const file = readBaseline(path.join(here, "arch-baseline.json"));
  let fresh = printViolations(scan(root), file.entries);
  const clones = scanClones(root);
  console.log(`clone pairs of ${CLONE_MIN}+ tokens in src/run: ${clones.count} (baseline ${file.clones})`);
  for (const p of clones.pairs.slice(0, 5)) console.log(`  ${p.n} tokens: ${p.a}  ${p.b}`);
  if (clones.count < file.clones) {
    console.log(`arch-scan: lower "clones" in scripts/arch-baseline.json to ${clones.count}`);
  }
  const { dead, testsOnly } = scanDead(root);
  const deadKnown = new Set((file.deadEntries ?? []).map(deadKey));
  const freshDead = dead.filter((d) => !deadKnown.has(deadKey(d)));
  console.log(`dead exports in src: ${dead.length} (baseline ${file.dead ?? 0}), used by tests only: ${testsOnly.length}`);
  if (dead.length < (file.dead ?? 0)) {
    console.log(`arch-scan: remove the fixed entries from "deadEntries" in scripts/arch-baseline.json, and set "dead" to ${dead.length}`);
  }
  for (const d of freshDead) console.error(`new dead export: ${d.file} ${d.name}`);
  fresh += freshDead.length;
  const headerless = countHeaderless(root);
  console.log(`files without a header in src: ${headerless} (baseline ${file.headerless ?? 0})`);
  if (headerless > (file.headerless ?? 0)) {
    console.error(`arch-scan: ${headerless} files without a header, baseline allows ${file.headerless ?? 0}`);
    fresh += headerless - (file.headerless ?? 0);
  }
  const found = scanTests(root);
  for (const [label, list, known] of [
    ["duplicate rule list pairs", scanDupLists(root).pairs.map(dupKey), file.dupLists ?? []],
    ["blocks without a test that names them", scanBlockTests(root).names, file.blocksWithoutTest ?? []],
    ["test files that read the repo's own .claude/", found.claude, file.testsReadClaude ?? []],
    ["test files that make a temp folder and never remove it", found.tmp, file.testsLeakTemp ?? []],
    ["test files that read the repo's own docs/metrics/", found.metrics, file.testsReadMetrics ?? []],
  ]) {
    console.log(`${label}: ${list.length} (baseline ${known.length})`);
    const fixed = known.filter((f) => !list.includes(f));
    if (fixed.length > 0) console.log(`arch-scan: remove the fixed files from scripts/arch-baseline.json: ${fixed.join(", ")}`);
    for (const f of list.filter((x) => !known.includes(x))) {
      console.error(`new ${label}: ${f}`);
      fresh++;
    }
  }
  for (const t of runTools(root)) {
    console.log(`tool check ${t.script}: ${t.status}${t.status === "not set up" ? "" : ` (known findings ${t.known})`}`);
    if (t.status !== "fails") continue;
    console.error(`tool check ${t.script} fails (${t.label}):\n${t.tail}`);
    fresh++;
  }
  finish(fresh, clones.count, file.clones);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
