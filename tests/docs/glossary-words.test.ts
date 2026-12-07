import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Q1: guard for the rename by the glossary (ADR 0015). It counts the old words in the tracked files, per pattern and
 * per area, and compares with `glossary-words.baseline.json`. A rename layer lowers the baseline; the rename is done
 * when every count is 0.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASELINE_FILE = "tests/docs/glossary-words.baseline.json";
const OWN_FILES = new Set(["tests/docs/glossary-words.test.ts", BASELINE_FILE]);

const PATTERNS: Record<string, RegExp> = {
  quick: /\bquick\b/gi,
  // The new name subtasks.json (ADR 0015) ends in the old one, so it is left out.
  "tasks-json": /(?<!sub)tasks\.json/g,
  "steps-quick": /steps-quick/g,
  "plan-run-task": /\b(?:PlanTask|RunTask)\b/g,
};

const AREAS = ["src", "tests", "templates", "docs", "root"] as const;
type Area = (typeof AREAS)[number];

const ROOT_FILES = new Set(["README.md", "CODEMAP.md", "CONTRIBUTING.md"]);
/** History: kept with the old words. */
const HISTORY = ["docs/specs/", "docs/retro/", "docs/adr/", "docs/metrics/", ".claude/"];
const HISTORY_FILES = new Set(["docs/defects.md", "CHANGELOG.md"]);

const areaOf = (file: string): Area | null => {
  if (OWN_FILES.has(file) || HISTORY_FILES.has(file) || HISTORY.some((p) => file.startsWith(p))) return null;
  if (ROOT_FILES.has(file)) return "root";
  for (const a of ["src", "tests", "templates", "docs"] as const) if (file.startsWith(`${a}/`)) return a;
  return null;
};

/** The text of a file without the lines between the glossary comments old-names:start and old-names:end. */
const withoutOldNames = (file: string, text: string): string => {
  if (file !== "docs/GLOSSARY.md") return text;
  let skip = false;
  return text
    .split(/\r?\n/)
    .filter((line) => {
      if (line.includes("old-names:start")) skip = true;
      const keep = !skip;
      if (line.includes("old-names:end")) skip = false;
      return keep;
    })
    .join("\n");
};

const countOldWords = (): Record<string, Record<Area, number>> => {
  const counts: Record<string, Record<Area, number>> = {};
  for (const name of Object.keys(PATTERNS)) counts[name] = { src: 0, tests: 0, templates: 0, docs: 0, root: 0 };
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0")
    .filter(Boolean);
  for (const file of files) {
    const area = areaOf(file);
    if (!area) continue;
    let text: string;
    try {
      text = readFileSync(join(ROOT, file), "utf8");
    } catch {
      continue; // tracked but deleted in the working tree
    }
    text = withoutOldNames(file, text);
    for (const [name, re] of Object.entries(PATTERNS)) counts[name]![area] += text.match(re)?.length ?? 0;
  }
  return counts;
};

describe("Q1 glossary words guard (ADR 0015)", () => {
  it("Q1: the old words count equals the baseline, per pattern and per area", () => {
    const baseline = JSON.parse(readFileSync(join(ROOT, BASELINE_FILE), "utf8")) as Record<string, Record<string, number>>;
    const now = countOldWords();
    const problems: string[] = [];
    for (const [name, areas] of Object.entries(baseline)) {
      if (!(name in PATTERNS)) problems.push(`the baseline has the pattern key "${name}", which the test does not know`);
      for (const area of Object.keys(areas)) {
        if (!(AREAS as readonly string[]).includes(area)) {
          problems.push(`pattern ${name}: the baseline has the area key "${area}", which the test does not know`);
        }
      }
    }
    for (const name of Object.keys(PATTERNS)) {
      for (const area of AREAS) {
        const was = baseline[name]?.[area];
        const is = now[name]![area];
        if (was === is) continue;
        problems.push(
          `pattern ${name}, area ${area}: ${is} now, ${was ?? "missing"} in the baseline` +
            (was !== undefined && is < was ? ` — the count went down: lower the baseline in ${BASELINE_FILE}` : ` — new old words: use the glossary words`),
        );
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
