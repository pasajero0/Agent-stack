import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Q1: guard for the rename by the glossary (ADR 0015). It counts the old words in the tracked files, per pattern and
 * per area, and compares with `glossary-words.baseline.json`. A rename layer lowers the baseline; the rename is done
 * when every count is 0. A line that must name an old word is in the allow list below.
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

/** A line that must name an old word. The guard does not count it. */
type Allowed = { file: string; line: string; reason: string };

const OLD_RUN_FILE = "reads the mode word of a legacy run file";
const OLD_PLAN = "reads a plan written under the old name tasks.json";
const REMOVED_COMMAND = "refuses the removed command by its name";

const ALLOW: readonly Allowed[] = [
  { file: "src/run/run-file.ts", line: "Old mode word → new mode word:", reason: OLD_RUN_FILE },
  { file: "src/run/run-file.ts", line: "const OLD_MODES:", reason: OLD_RUN_FILE },
  { file: "templates/claude/hooks/gates-lib.sh", line: '(quick, task). A run file with "names": "jira"', reason: OLD_RUN_FILE },
  { file: "templates/claude/hooks/gates-lib.sh", line: '($m == "quick" and .mode == "task")', reason: OLD_RUN_FILE },
  { file: "templates/claude/hooks/spec-gate.sh", line: "driver_run_on_branch quick && exit 0", reason: OLD_RUN_FILE },
  { file: "src/run/engine/plan-file.ts", line: 'const OLD_PLAN_FILE = "tasks.json";', reason: OLD_PLAN },
  { file: "templates/claude/hooks/gates-lib.sh", line: "subtasks.json, or the old tasks.json", reason: OLD_PLAN },
  { file: "templates/claude/hooks/gates-lib.sh", line: '[ -f "$d/tasks.json" ]; then', reason: OLD_PLAN },
  { file: "templates/claude/hooks/gates-lib.sh", line: `printf '%s' "$d/tasks.json"`, reason: OLD_PLAN },
  { file: "templates/claude/hooks/guard-file.sh", line: ".claude/tmp/*/subtasks.json|.claude/tmp/*/tasks.json)", reason: OLD_PLAN },
  { file: "templates/claude/hooks/guard-file.sh", line: 'for have in "$rel" "$dir/subtasks.json" "$dir/tasks.json"', reason: OLD_PLAN },
  { file: "templates/claude/hooks/spec-gate.sh", line: 'old_plan=".claude/tmp/$stage/tasks.json"', reason: OLD_PLAN },
  { file: "src/commands/run.ts", line: 'const QUICK_RENAMED = "run quick is renamed: use run task";', reason: REMOVED_COMMAND },
  { file: "src/commands/run.ts", line: 'if (mode === "quick") {', reason: REMOVED_COMMAND },
  { file: "README.md", line: "`run quick` is removed: it says to use `run task`", reason: REMOVED_COMMAND },
];

const hasOldWord = (line: string): boolean => Object.values(PATTERNS).some((re) => line.search(re) !== -1);

/**
 * The text of a file without its allowed lines. Adds each entry that excused a line to `used`: an entry whose line is
 * gone, or no longer names an old word, stays out of `used` and is stale.
 */
const withoutAllowed = (file: string, text: string, allow: readonly Allowed[], used: Set<Allowed>): string =>
  text
    .split(/\r?\n/)
    .filter((line) => {
      const hits = allow.filter((a) => a.file === file && line.includes(a.line) && hasOldWord(line));
      for (const a of hits) used.add(a);
      return hits.length === 0;
    })
    .join("\n");

const countOldWords = (used: Set<Allowed>): Record<string, Record<Area, number>> => {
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
    text = withoutAllowed(file, withoutOldNames(file, text), ALLOW, used);
    for (const [name, re] of Object.entries(PATTERNS)) counts[name]![area] += text.match(re)?.length ?? 0;
  }
  return counts;
};

describe("Q1 glossary words guard (ADR 0015)", () => {
  it("Q1: the old words count equals the baseline, per pattern and per area", () => {
    const baseline = JSON.parse(readFileSync(join(ROOT, BASELINE_FILE), "utf8")) as Record<string, Record<string, number>>;
    const now = countOldWords(new Set());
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

  it("Q1: outside tests, every count is 0", () => {
    const now = countOldWords(new Set());
    for (const name of Object.keys(PATTERNS)) {
      expect(now[name], name).toMatchObject({ src: 0, templates: 0, docs: 0, root: 0 });
    }
  });

  it("Q1: every allow list entry has a reason and still matches a line with an old word", () => {
    const used = new Set<Allowed>();
    countOldWords(used);
    expect(ALLOW.filter((a) => a.reason.trim() === "")).toEqual([]);
    const stale = ALLOW.filter((a) => !used.has(a)).map((a) => `${a.file}: ${a.line}`);
    expect(stale, `stale allow list entries, remove them:\n${stale.join("\n")}`).toEqual([]);
  });

  it("Q1: an allowed line is left out only in its own file, and only while it names an old word", () => {
    const entry: Allowed = { file: "src/a.ts", line: "mode === OLD", reason: "reads old run files" };
    const old = 'if (mode === OLD) return "quick";';
    const used = new Set<Allowed>();

    expect(withoutAllowed("src/a.ts", `${old}\r\nrun quick`, [entry], used)).toBe("run quick");
    expect([...used]).toEqual([entry]);

    used.clear();
    expect(withoutAllowed("src/b.ts", old, [entry], used)).toBe(old);
    expect(withoutAllowed("src/a.ts", "if (mode === OLD) return;", [entry], used)).toBe("if (mode === OLD) return;");
    expect(used.size).toBe(0);
  });
});
