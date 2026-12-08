#!/usr/bin/env node
// Preflight check before a push: the CI steps that can run here, and the release items (CONTRIBUTING.md).
// Usage: pnpm preflight [--skip-slow]
// It runs every item, prints one line per item (ok, or failed with the reason) and a summary.
// Exit 1 if any item failed, 2 on an unknown option.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { checkRelease } from "./release-version-check.mjs";

/** The one line of a command's output that best says why it failed. */
function reasonOf(output) {
  const lines = stripVTControlCharacters(output).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const squeeze = (line) => line.replace(/^([✖⧗])\s+/, "$1 ").replace(/^[✖⧗] /, "");
  const problem =
    lines.find((l) => l.startsWith("✖")) ?? lines.find((l) => /^FAIL\b/.test(l)) ?? lines.find((l) => /\berror\b/i.test(l));
  if (!problem) return lines.at(-1) ?? "no output";
  // commitlint names the commit on an "input:" line before its problems.
  const input = lines.slice(0, lines.indexOf(problem)).reverse().find((l) => l.startsWith("⧗"));
  return [input, problem].filter(Boolean).map(squeeze).join("; ");
}

/** Returns null when the command passes, else the reason. */
function command(run, cmd, args) {
  const { status, output } = run(cmd, args);
  if (status === 0) return null;
  return `${status === null ? "did not run" : `exit ${status}`}: ${reasonOf(output)}`;
}

function changelogProblem(root, version) {
  // The version must end there: 1.2.3 does not match the heading of 1.2.30.
  const heading = new RegExp(`^## +${version.replaceAll(".", "\\.")}(?![\\w.-])`, "m");
  return heading.test(readFileSync(join(root, "CHANGELOG.md"), "utf8")) ? null : `no heading for ${version}`;
}

function retroProblem(root, version) {
  const file = `docs/retro/${version}.md`;
  return existsSync(join(root, file)) ? null : `${file} does not exist`;
}

function evalsProblem(root, version) {
  const file = "docs/metrics/evals.csv";
  const [header, ...rows] = readFileSync(join(root, file), "utf8").split(/\r?\n/).map((l) => l.split(","));
  const column = header.indexOf("release");
  if (column < 0) return `${file} has no release column`;
  return rows.some((row) => row[column] === version) ? null : `${file} has no row for ${version}`;
}

/** Runs every item and returns the exit code. `run(cmd, args)` returns `{ status, output }`. */
export function preflight({ root, argv, run, log }) {
  const unknown = argv.find((a) => a !== "--skip-slow" && a !== "--");
  if (unknown) {
    log(`preflight: unknown option ${unknown}`);
    log("usage: pnpm preflight [--skip-slow]");
    return 2;
  }
  const skipSlow = argv.includes("--skip-slow");

  const head = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = head.status === 0 ? head.output.trim() : null;
  const pnpm = (...args) => () => command(run, "pnpm", args);

  const items = [
    [
      "release version",
      () => (branch === null ? `no branch name: ${reasonOf(head.output)}` : checkRelease(branch, join(root, "package.json"))),
    ],
    ["typecheck", pnpm("typecheck")],
    ["build", pnpm("build")],
    ["test:fast", pnpm("test:fast")],
    ["defects --check", pnpm("defects", "--check")],
    ["commitlint main..HEAD", pnpm("exec", "commitlint", "--from", "main", "--to", "HEAD")],
  ];
  if (!skipSlow) items.push(["test:slow", pnpm("test:slow")]);

  const version = /^release\/(\d+\.\d+\.\d+)$/.exec(branch ?? "")?.[1];
  if (version) {
    items.push(
      ["CHANGELOG.md heading", () => changelogProblem(root, version)],
      ["retro", () => retroProblem(root, version)],
      ["evals row", () => evalsProblem(root, version)],
    );
  }

  let failed = 0;
  for (const [name, item] of items) {
    let problem;
    try {
      problem = item();
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    if (problem) failed += 1;
    log(problem ? `failed  ${name}: ${problem}` : `ok      ${name}`);
  }
  const skipped = skipSlow ? "; test:slow skipped (--skip-slow)" : "";
  log(`preflight: ${items.length - failed} ok, ${failed} failed${skipped}`);
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const run = (cmd, args) => {
    // The output is captured, so each item stays one line; the slow tests need more than the default buffer.
    const r = spawnSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    return { status: r.status, output: r.error ? r.error.message : `${r.stdout}\n${r.stderr}` };
  };
  process.exitCode = preflight({ root, argv: process.argv.slice(2), run, log: (line) => console.log(line) });
}
