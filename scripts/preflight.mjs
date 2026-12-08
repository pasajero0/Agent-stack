#!/usr/bin/env node
// Preflight check before a push: runs the items of .claude/gates.json → preflight (CONTRIBUTING.md).
// Usage: pnpm preflight [--skip-slow]
// Each item runs as `sh -c <command>` from the repo root; {branch}, {version} and {base} reach it as "$1" "$2" "$3".
// It prints `running <name>`, then ok or failed with the reason, and a summary.
// Exit 1 if any item failed, 2 on an unknown option or a bad gates.json.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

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

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === "string" && value !== "";

/** The first problem of one preflight item, or null. `names` holds the names of the earlier items. */
function itemProblem(item, names) {
  if (!isObject(item)) return "not an object";
  if (!isText(item.name)) return "name must be a non-empty string";
  if (!isText(item.command)) return "command must be a non-empty string";
  if (item.scope !== undefined && item.scope !== "all" && item.scope !== "release") return 'scope must be "all" or "release"';
  if (item.slow !== undefined && typeof item.slow !== "boolean") return "slow must be true or false";
  const earlier = names.indexOf(item.name);
  return earlier < 0 ? null : `name repeats item ${earlier + 1}`;
}

/** Checks the parsed .claude/gates.json; returns null, or the line that names the first problem. */
export function validateConfig(parsed) {
  if (!isObject(parsed)) return "preflight: .claude/gates.json must be an object";
  if (parsed.baseBranch !== undefined && !isText(parsed.baseBranch)) {
    return "preflight: .claude/gates.json → baseBranch must be a non-empty string";
  }
  if (parsed.preflight === undefined) return null;
  if (!Array.isArray(parsed.preflight)) return "preflight: .claude/gates.json → preflight must be a list";
  const names = [];
  for (const [index, item] of parsed.preflight.entries()) {
    const problem = itemProblem(item, names);
    if (problem) return `preflight: bad item ${index + 1} (${isText(item?.name) ? item.name : "no name"}): ${problem}`;
    names.push(item.name);
  }
  return null;
}

const messageOf = (error) => (error instanceof Error ? error.message : String(error));

/** `{ config }`: the parsed .claude/gates.json, `{}` when the file is missing; `{ error }` when it cannot be read or parsed. */
function readConfig(root) {
  let text;
  try {
    text = readFileSync(join(root, ".claude/gates.json"), "utf8");
  } catch (error) {
    return error?.code === "ENOENT" ? { config: {} } : { error: messageOf(error) };
  }
  try {
    return { config: JSON.parse(text) };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

// Each placeholder becomes a quoted shell parameter; its value goes in as an argument, never into the text.
const PLACEHOLDERS = [
  ["{branch}", '"$1"'],
  ["{version}", '"$2"'],
  ["{base}", '"$3"'],
];

/** Runs the gates.json preflight items and returns the exit code. `run(cmd, args)` returns `{ status, output }`. */
export function preflight({ root, argv, run, log }) {
  const unknown = argv.find((a) => a !== "--skip-slow" && a !== "--");
  if (unknown) {
    log(`preflight: unknown option ${unknown}`);
    log("usage: pnpm preflight [--skip-slow]");
    return 2;
  }
  const skipSlow = argv.includes("--skip-slow");

  const { config, error } = readConfig(root);
  if (error !== undefined) {
    log(`preflight: cannot read .claude/gates.json: ${error}`);
    return 2;
  }
  const invalid = validateConfig(config);
  if (invalid) {
    log(invalid);
    return 2;
  }
  const list = config.preflight ?? [];
  if (list.length === 0) {
    log("preflight: no items in .claude/gates.json");
    return 0;
  }

  const head = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = head.status === 0 ? head.output.trim() : null;
  const version = /^release\/(\d+\.\d+\.\d+)$/.exec(branch ?? "")?.[1] ?? null;

  const offRelease = list.filter((item) => item.scope === "release" && version === null);
  const slowSkipped = list.filter((item) => !offRelease.includes(item) && skipSlow && item.slow === true);
  const items = list.filter((item) => !offRelease.includes(item) && !slowSkipped.includes(item));

  let base; // { value, label }, filled by the first item that uses {base}
  const baseOf = () => {
    if (base) return base;
    const baseBranch = config.baseBranch ?? "main";
    const found = run("git", ["merge-base", `origin/${baseBranch}`, "HEAD"]);
    const sha = found.status === 0 ? found.output.trim() : "";
    base = sha ? { value: sha, label: sha.slice(0, 7) } : { value: baseBranch, label: baseBranch };
    return base;
  };

  let failed = 0;
  for (const item of items) {
    log(`running ${item.name}`);
    const uses = (placeholder) => item.command.includes(placeholder);
    const name = uses("{base}") ? `${item.name} (base ${baseOf().label})` : item.name;
    let problem;
    if (uses("{branch}") && branch === null) problem = `no branch name: ${reasonOf(head.output)}`;
    else if (uses("{version}") && version === null) problem = "{version} needs a release/<version> branch";
    else {
      const text = PLACEHOLDERS.reduce((cmd, [placeholder, param]) => cmd.replaceAll(placeholder, param), item.command);
      const values = [uses("{branch}") ? branch : "", uses("{version}") ? version : "", uses("{base}") ? baseOf().value : ""];
      problem = command(run, "sh", ["-c", text, "sh", ...values]);
    }
    if (problem) failed += 1;
    log(problem ? `failed  ${name}: ${problem}` : `ok      ${name}`);
  }
  let summary = `preflight: ${items.length - failed} ok, ${failed} failed`;
  if (offRelease.length > 0) summary += `; ${offRelease.length} skipped (not a release branch)`;
  if (slowSkipped.length > 0) summary += `; skipped (--skip-slow): ${slowSkipped.map((item) => item.name).join(", ")}`;
  log(summary);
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
