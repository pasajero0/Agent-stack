import { execFileSync } from "../child-env.js";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Q1: guard for the rename by the glossary (ADR 0015). It counts the old words in the tracked files, per pattern and
 * per area, and compares with `glossary-words.baseline.json`. A rename layer lowers the baseline; the rename is done
 * when every count is 0. A text that must name an old word is in the allow list below.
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

/** A text that must name an old word. The guard does not count it; it counts the rest of its line. */
type Allowed = { file: string; text: string; reason: string };

const OLD_RUN_FILE = "reads the mode word of a legacy run file";
const OLD_PLAN = "reads a plan written under the old name tasks.json";
const REMOVED_COMMAND = "refuses the removed command by its name";
const REMOVED_MODE = "refuses the removed mode word";
const REMOVED_FLAG = "refuses the removed health flag by its name (measure2 AC-14)";
const HISTORY_TEXT = "pins a text of history (CHANGELOG, specs), which keeps the old words";
const TEST_FILE_NAME = "names a test file that still has its old name";
const LEGACY_HOOK_WORD = "legacy hook word";
const OLD_SCOPE ="names the old commit scope, which commits made before ADR 0015 carry (defect 132)";

const ALLOW: readonly Allowed[] = [
  { file: "src/run/core/run-file/run-file.ts", text: "Old mode word → new mode word: quick", reason: OLD_RUN_FILE },
  { file: "src/run/core/run-file/run-file.ts", text: "const OLD_MODES: Readonly<Record<string, Mode>> = { quick:", reason: OLD_RUN_FILE },
  { file: "templates/claude/hooks/gates-lib.sh", text: '(quick, task). A run file with "names": "jira"', reason: OLD_RUN_FILE },
  { file: "templates/claude/hooks/gates-lib.sh", text: "the hook word quick", reason: OLD_RUN_FILE },
  { file: "templates/claude/hooks/gates-lib.sh", text: '($m == "quick" and .mode == "task")', reason: OLD_RUN_FILE },
  { file: "templates/claude/hooks/spec-gate.sh", text: "driver_run_on_branch quick && exit 0", reason: OLD_RUN_FILE },
  { file: "src/run/core/config/plan-path.ts", text: 'const OLD_PLAN_FILE = "tasks.json";', reason: OLD_PLAN },
  { file: "templates/claude/hooks/gates-lib.sh", text: "subtasks.json, or the old tasks.json", reason: OLD_PLAN },
  { file: "templates/claude/hooks/gates-lib.sh", text: '[ -f "$d/tasks.json" ]; then', reason: OLD_PLAN },
  { file: "templates/claude/hooks/gates-lib.sh", text: `printf '%s' "$d/tasks.json"`, reason: OLD_PLAN },
  { file: "templates/claude/hooks/guard-file.sh", text: ".claude/tmp/*/subtasks.json|.claude/tmp/*/tasks.json)", reason: OLD_PLAN },
  { file: "templates/claude/hooks/guard-file.sh", text: 'for have in "$rel" "$dir/subtasks.json" "$dir/tasks.json"', reason: OLD_PLAN },
  { file: "templates/claude/hooks/spec-gate.sh", text: 'old_plan=".claude/tmp/$stage/tasks.json"', reason: OLD_PLAN },
  { file: "src/commands/run.ts", text: 'const QUICK_RENAMED = "run quick is renamed: use run task";', reason: REMOVED_COMMAND },
  { file: "src/commands/run.ts", text: 'if (mode === "quick") {', reason: REMOVED_COMMAND },
  { file: "README.md", text: "`run quick` is removed: it says to use `run task`", reason: REMOVED_COMMAND },
  { file: "CONTRIBUTING.md", text: "| `quick` | an old scope", reason: OLD_SCOPE },
  { file: "tests/e2e/toolchain.test.ts", text: 'commitMsgHook("fix(quick):', reason: OLD_SCOPE },

  // Tests: a legacy run file (no names field), and the old word where another names value must not read it.
  { file: "tests/hooks/run-hooks.test.ts", text: 'const LEGACY_ONE_CHANGE = { mode: "quick", names: undefined };', reason: OLD_RUN_FILE },
  { file: "tests/hooks/run-hooks.test.ts", text: 'writeRun(dir, { mode: "quick", names: "jira", branch: "v2-login", stage: "B1" });', reason: OLD_RUN_FILE },
  { file: "tests/hooks/run-hooks.test.ts", text: "names1 AC-6: a jira run of mode quick", reason: OLD_RUN_FILE },
  { file: "tests/hooks/run-hooks.test.ts", text: 'writeRun(dir, { mode: "quick", names: names as unknown });', reason: OLD_RUN_FILE },
  { file: "tests/hooks/run-hooks.test.ts", text: "gives no task bypass for quick or task", reason: OLD_RUN_FILE },
  { file: "tests/hooks/run-hooks.test.ts", text: 'for (const mode of ["quick", "task"]) {', reason: OLD_RUN_FILE },
  { file: "tests/hooks/run-hooks.test.ts", text: "does not match the hook word quick: no task bypass", reason: LEGACY_HOOK_WORD },
  { file: "tests/run/cycle-attempts.test.ts", text: "a run file without names says quick for one change", reason: OLD_RUN_FILE },
  { file: "tests/run/cycle-attempts.test.ts", text: 'mode: "quick",', reason: OLD_RUN_FILE },
  { file: "tests/run/q1-limit-answers.test.ts", text: 'mode: "quick",', reason: OLD_RUN_FILE },
  { file: "tests/run/store.test.ts", text: "reads the old mode words (quick → task", reason: OLD_RUN_FILE },
  { file: "tests/run/store.test.ts", text: 'JSON.stringify({ ...old, mode: "quick" })', reason: OLD_RUN_FILE },
  { file: "tests/run/store.test.ts", text: 'JSON.stringify({ ...old, names: "jira", mode: "quick" })', reason: OLD_RUN_FILE },

  // Tests: a stage that has only tasks.json.
  { file: "tests/hooks/gates.test.ts", text: 'const OLD = ".claude/tmp/A0/tasks.json";', reason: OLD_PLAN },
  { file: "tests/run/engine-story-fixture.ts", text: 'export const OLD_TASKS_PATH = ".claude/tmp/B1/tasks.json";', reason: OLD_PLAN },

  // Tests: the removed command, mode word and health flag.
  { file: "tests/run/run-story.test.ts", text: "`run quick` is removed (ADR 0015)", reason: REMOVED_COMMAND },
  { file: "tests/run/run-story.test.ts", text: "run task starts one change; run quick is removed", reason: REMOVED_COMMAND },
  { file: "tests/run/run-story.test.ts", text: "run quick prints one line that it is renamed", reason: REMOVED_COMMAND },
  { file: "tests/run/run-story.test.ts", text: 'runCommand("quick", DESC', reason: REMOVED_COMMAND },
  { file: "tests/run/run-story.test.ts", text: '"run quick is renamed: use run task"', reason: REMOVED_COMMAND },
  { file: "tests/eval/tasks.test.ts", text: "refuses the old mode quick", reason: REMOVED_MODE },
  { file: "tests/eval/tasks.test.ts", text: 'mode: "quick" });', reason: REMOVED_MODE },
  { file: "tests/hooks/health.test.ts", text: "--quick too", reason: REMOVED_FLAG },
  { file: "tests/hooks/health.test.ts", text: '["--quick", "foo"]', reason: REMOVED_FLAG },

  // Tests: texts of history and old file names.
  { file: "tests/claude/changelog-effort1.test.ts", text: 'toContain("run quick --cell <tier>·<complexity>")', reason: HISTORY_TEXT },
  { file: "tests/claude/specs-effort1.test.ts", text: "/run quick \\[--cell", reason: HISTORY_TEXT },
  { file: "tests/claude/specs-effort1.test.ts", text: "/run quick --cell <cell> <description>/", reason: HISTORY_TEXT },
  { file: "tests/fixtures/allow1-verifies.json", text: "tests/run/engine-quick.test.ts", reason: TEST_FILE_NAME },
];

const hasOldWord = (text: string): boolean => Object.values(PATTERNS).some((re) => text.search(re) !== -1);

/**
 * The text of a file without its allowed texts. Adds each entry that hid a text to `used`: an entry whose text is
 * gone, or names no old word, stays out of `used` and is stale.
 */
const withoutAllowed = (file: string, text: string, allow: readonly Allowed[], used: Set<Allowed>): string => {
  const own = allow.filter((a) => a.file === file && hasOldWord(a.text));
  return text
    .split(/\r?\n/)
    .map((line) =>
      own.reduce((rest, a) => {
        if (!rest.includes(a.text)) return rest;
        used.add(a);
        return rest.split(a.text).join(" ");
      }, line),
    )
    .join("\n");
};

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

  it("Q1: every allow list entry has a reason and still matches a text with an old word", () => {
    const used = new Set<Allowed>();
    countOldWords(used);
    expect(ALLOW.filter((a) => a.reason.trim() === "")).toEqual([]);
    const stale = ALLOW.filter((a) => !used.has(a)).map((a) => `${a.file}: ${a.text}`);
    expect(stale, `stale allow list entries, remove them:\n${stale.join("\n")}`).toEqual([]);
  });

  it("Q1: an entry hides only its substring, in its own file, and the rest of the line is counted", () => {
    const entry: Allowed = { file: "src/a.ts", text: 'mode === "quick"', reason: "reads old run files" };
    const old = 'if (mode === "quick") return "quick";';
    const used = new Set<Allowed>();

    expect(withoutAllowed("src/a.ts", `${old}\r\nrun quick`, [entry], used)).toBe('if ( ) return "quick";\nrun quick');
    expect([...used]).toEqual([entry]);

    used.clear();
    expect(withoutAllowed("src/b.ts", old, [entry], used)).toBe(old);
    expect(withoutAllowed("src/a.ts", "if (mode === OLD) return;", [entry], used)).toBe("if (mode === OLD) return;");
    expect(used.size).toBe(0);
  });

  it("Q1: an entry that names no old word hides nothing and stays stale", () => {
    const entry: Allowed = { file: "src/a.ts", text: "mode === OLD", reason: "reads old run files" };
    const line = 'if (mode === OLD) return "quick";';
    const used = new Set<Allowed>();

    expect(withoutAllowed("src/a.ts", line, [entry], used)).toBe(line);
    expect(used.size).toBe(0);
  });
});
