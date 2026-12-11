#!/usr/bin/env node
// Checks that the README eval line matches the result file it links (run in the publish workflow before pnpm pack).
// Usage: node scripts/evals-readme-check.mjs [path-to-README.md]
// Exit 1, one line per problem: the README version is not the file's agentStack, the file is dirty, or the README
// does not name the file's short commit (first 7 characters), the file's agentStack has another major.minor than
// package.json, or its task count differs from the number of folders in evals/tasks/ (both next to the README).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Returns the list of problems (empty when the README and its result file agree). */
export function checkReadme(readmePath) {
  const text = readFileSync(readmePath, "utf8");
  const link = /\(?(evals\/results\/[A-Za-z0-9._-]+\.json)\)?/.exec(text);
  if (!link) return ["evals:check: the README links no evals/results/*.json file"];
  const file = resolve(dirname(readmePath), link[1]);
  if (!existsSync(file)) return [`evals:check: the README links ${link[1]}, which does not exist`];
  let result;
  try {
    result = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return [`evals:check: ${link[1]} is not valid JSON`];
  }
  const errors = [];
  // The eval line is a list item that may wrap: from its "- " start to the next blank line.
  const at = text.indexOf(link[1]);
  const start = Math.max(0, text.lastIndexOf("\n- ", at));
  const end = text.slice(at).search(/\n\s*\n/);
  const block = text.slice(start, end < 0 ? text.length : at + end);
  const version = /\bon (\d+\.\d+\.\d+)\b/.exec(block)?.[1];
  if (version !== result.agentStack) {
    errors.push(`evals:check: the README says ${version ?? "no version"}, ${link[1]} says agentStack ${result.agentStack}`);
  }
  if (result.dirty === true) errors.push(`evals:check: ${link[1]} has dirty: true`);
  const short = String(result.commit ?? "").slice(0, 7);
  if (short.length < 7 || !text.includes(short)) {
    errors.push(`evals:check: the README does not name the commit ${short || "(none)"} of ${link[1]}`);
  }
  // The result must belong to the package being published and cover every eval task folder.
  const root = dirname(readmePath);
  const pkgPath = resolve(root, "package.json");
  if (!existsSync(pkgPath)) {
    errors.push("evals:check: package.json is missing next to the README");
  } else {
    const minor = (v) => String(v ?? "").split(".").slice(0, 2).join(".");
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      if (minor(result.agentStack) !== minor(pkg.version)) {
        errors.push(`evals:check: ${link[1]} is from agentStack ${result.agentStack}, package.json is ${pkg.version}`);
      }
    } catch {
      errors.push("evals:check: package.json is not valid JSON");
    }
  }
  const tasksDir = resolve(root, "evals", "tasks");
  if (!existsSync(tasksDir)) {
    errors.push("evals:check: evals/tasks/ is missing next to the README");
  } else {
    const folders = readdirSync(tasksDir, { withFileTypes: true }).filter((d) => d.isDirectory()).length;
    const count = Array.isArray(result.tasks) ? result.tasks.length : result.tasks;
    if (count !== folders) {
      errors.push(`evals:check: ${link[1]} has ${count ?? "no"} tasks, evals/tasks/ has ${folders} folders`);
    }
  }
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = checkReadme(resolve(process.argv[2] ?? "README.md"));
  for (const e of errors) console.error(e);
  process.exit(errors.length > 0 ? 1 : 0);
}
