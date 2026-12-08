#!/usr/bin/env node
// Test durations (defects 133 and 134): runs one vitest project with the json reporter and prints the test files,
// longest first. Plain Node ESM, built-ins only. It changes no test and no config.
// A file's time is the report's endTime - startTime. Files run in parallel, so the total is not the wall time.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// The repo root, from this script's own path (scripts/ is one level below it).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = "usage: node scripts/test-durations.mjs [<project>] [--top N]";

// fileDurations(report, root) -> [{ file, seconds, tests, share }], longest first; share is 0..1 of all files.
export function fileDurations(report, root) {
  const files = report.testResults.map((r) => ({
    file: relative(root, r.name).split(sep).join("/"),
    seconds: (r.endTime - r.startTime) / 1000,
    tests: r.assertionResults.length,
  }));
  const total = files.reduce((sum, f) => sum + f.seconds, 0);
  return files
    .map((f) => ({ ...f, share: total > 0 ? f.seconds / total : 0 }))
    .sort((a, b) => b.seconds - a.seconds || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

function table(rows) {
  const head = ["seconds", "tests", "share", "file"];
  const body = rows.map((r) => [r.seconds.toFixed(2), String(r.tests), `${(r.share * 100).toFixed(1)}%`, r.file]);
  const all = [head, ...body];
  const widths = head.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  // The file is the last column, so it needs no padding.
  return all.map((r) => r.map((v, i) => (i === head.length - 1 ? v : v.padStart(widths[i]))).join("  "));
}

function parseArgs(argv) {
  let project = null;
  let top = Infinity;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    if (a === "--top") {
      const n = argv[++i] ?? "";
      if (!/^[1-9][0-9]*$/.test(n)) return { error: "--top needs a number of 1 or more" };
      top = Number(n);
    } else if (a.startsWith("-")) {
      return { error: `unknown option ${a}` };
    } else if (project === null) {
      project = a;
    } else {
      return { error: `one project only, got ${project} and ${a}` };
    }
  }
  return { project: project ?? "slow", top };
}

// main(argv, run, root) -> { stdout, stderr, code }; run(project) -> { report: json text or null, code }.
export function main(argv, run, root = ROOT) {
  const args = parseArgs(argv);
  if (args.error) return { stdout: "", stderr: `test-durations: ${args.error}\n${USAGE}\n`, code: 2 };
  const { report, code } = run(args.project);
  if (report === null) {
    return { stdout: "", stderr: `test-durations: vitest wrote no report (exit ${code})\n`, code: 2 };
  }
  const rows = fileDurations(JSON.parse(report), root).slice(0, args.top);
  // Failed tests still give times: print them, and keep vitest's exit code.
  const stderr = code === 0 ? "" : `test-durations: vitest exit ${code}, the times include a failed run\n`;
  return { stdout: table(rows).join("\n") + "\n", stderr, code };
}

function runVitest(project) {
  const bin = join(dirname(createRequire(import.meta.url).resolve("vitest/package.json")), "vitest.mjs");
  const dir = mkdtempSync(join(tmpdir(), "test-durations-"));
  const out = join(dir, "report.json");
  try {
    const args = [bin, "run", "--project", project, "--reporter=json", `--outputFile=${out}`];
    // Vitest's own output goes to stderr, so stdout holds only the table.
    const child = spawnSync(process.execPath, args, { cwd: ROOT, stdio: ["ignore", 2, 2] });
    let report = null;
    try {
      report = readFileSync(out, "utf8");
    } catch {
      // No report: main says so.
    }
    return { report, code: child.status ?? 1 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Run only as the entry script.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = main(process.argv.slice(2), runVitest);
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  process.exitCode = r.code;
}
