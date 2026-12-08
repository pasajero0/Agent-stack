#!/usr/bin/env node
// One release item check (CONTRIBUTING.md), run from the repo root.
// Usage: node scripts/release-items.mjs <changelog|retro|evals> <X.Y.Z>
// Exit 0 pass, 1 with one reason line, 2 on a bad subcommand or version.
import { existsSync, readFileSync } from "node:fs";

// Each check returns null when it passes, else the reason.
const checks = new Map([
  [
    "changelog",
    (version) => {
      // The version must end there: 1.2.3 does not match the heading of 1.2.30.
      const heading = new RegExp(`^## +${version.replaceAll(".", "\\.")}(?![\\w.-])`, "m");
      return heading.test(readFileSync("CHANGELOG.md", "utf8")) ? null : `no heading for ${version}`;
    },
  ],
  [
    "retro",
    (version) => {
      const file = `docs/retro/${version}.md`;
      return existsSync(file) ? null : `${file} does not exist`;
    },
  ],
  [
    "evals",
    (version) => {
      const file = "docs/metrics/evals.csv";
      const [header, ...rows] = readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.split(","));
      const column = header.indexOf("release");
      if (column < 0) return `${file} has no release column`;
      return rows.some((row) => row[column] === version) ? null : `${file} has no row for ${version}`;
    },
  ],
]);

const [name, version, ...extra] = process.argv.slice(2);
const check = checks.get(name);

if (!check || !/^\d+\.\d+\.\d+$/.test(version ?? "") || extra.length > 0) {
  console.log("usage: node scripts/release-items.mjs <changelog|retro|evals> <X.Y.Z>");
  process.exitCode = 2;
} else {
  let problem;
  try {
    problem = check(version);
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  if (problem) {
    console.log(problem);
    process.exitCode = 1;
  }
}
