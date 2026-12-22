/** driverout1 Task 17: no text of the package names the removed driver, and the documents name only what exists. */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runImports } from "../helpers/run-imports.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));

/** Every file under a path of the repository; a path that is not there throws. */
function walk(path: string): string[] {
  if (!statSync(join(REPO, path)).isDirectory()) return [path];
  return readdirSync(join(REPO, path)).flatMap((name) => (name === "node_modules" ? [] : walk(`${path}/${name}`)));
}

const linesOf = (file: string): string[] => readFileSync(join(REPO, file), "utf8").split("\n");

const CODE = ["src", "templates", "scripts"];
const PACKAGE = [...CODE, "bin", ".dependency-cruiser.cjs", ".jscpd.json", "knip.json", ".knip-suppressions.json", "vitest.config.ts", "package.json"];

/** A command or a path of the driver (AC-3). A glob such as `.claude/tmp/runs/*` is a pattern, not a path under the folder. */
const OF_THE_DRIVER = /agent-stack run\b|cli\.mjs run\b|\/drive\b|run --(status|cancel|resume|watch|stats)|src\/run\/|tests\/run\/|\.claude\/tmp\/runs\/(?!lock(?![\w.-]))[\w<$]/;

const WORD = /\bdriver\b/i;

const CODE_BY = "the value of codeBy that closes code to everything but a live run (D5)";

/** The only lines that may hold the word, each with its reason. */
const ALLOWED: { file: string; line: RegExp; why: string }[] = [
  { file: "src/claude/gates.ts", line: /"driver"/, why: CODE_BY },
  { file: "templates/claude/gates.schema.json", line: /"enum": \["driver"|"default": "driver"|Who may edit code: driver/, why: CODE_BY },
  { file: "templates/claude/hooks/spec-gate.sh", line: /codeBy|code_by|"driver"/, why: CODE_BY },
  { file: "src/runner/lock.ts", line: /driver of 0\.7\.2/, why: "the check of the run folder that a 0.7.2 driver left, which makes its lock refused" },
];

const DOCUMENTS = ["README.md", "CONTRIBUTING.md", "CODEMAP.md", "docs/architecture.md", "templates/claude"];

/**
 * The text of a document that names commands. In Markdown a command is named in a code span or a fenced block (not in a
 * comment of the block); "agent-stack" in prose is the name of the program. Every line of another file counts.
 */
function namingText(file: string, lines: string[]): [number, string][] {
  if (!file.endsWith(".md")) return lines.map((l, i) => [i + 1, l]);
  let fenced = false;
  return lines.map((l, i): [number, string] => {
    if (/^\s*```/.test(l)) {
      fenced = !fenced;
      return [i + 1, ""];
    }
    return [i + 1, fenced ? l.replace(/(^|\s)#\s.*$/, "") : (l.match(/`[^`]*`/g) ?? []).join(" ")];
  });
}

/** Words that follow the program name in a file that is not Markdown and are not a command. */
const NOT_A_COMMAND = new Set([
  "gates", // gates.schema.json: "agent-stack gates.json"
  "harness", // gates.schema.json: "the agent-stack harness"
  "project", // guard-bash.sh: "in an agent-stack project"
  "word", // guard-bash.sh: "the first bin/cli.mjs word"
  "keeps", // guard-bash.sh: "bin/cli.mjs keeps its spaces"
]);

const NAMED = /(?:agent-stack(?:@[\w.-]+)?|cli\.mjs)[ \t]+([a-z][a-z-]*)/g;
const SRC_PATH = /(?<![\w./-])src\/[^\s`'"()|,;:]*/g;

describe("driverout1: the words of the driver", () => {
  it("driverout1 AC-3: no line of the package, the scripts and the config files names a command or a path of the driver", () => {
    const found = PACKAGE.flatMap(walk).flatMap((file) => linesOf(file).flatMap((l, i) => (OF_THE_DRIVER.test(l) ? [`${file}:${i + 1}: ${l.trim().slice(0, 140)}`] : [])));
    expect(found).toEqual([]);
  });

  it("driverout1 AC-3: the word driver is only on the lines of the allow list", () => {
    const hits = CODE.flatMap(walk).flatMap((file) => linesOf(file).flatMap((text, i) => (WORD.test(text) ? [{ file, at: i + 1, text }] : [])));
    const allows = (a: (typeof ALLOWED)[number], h: (typeof hits)[number]): boolean => a.file === h.file && a.line.test(h.text);
    expect(hits.filter((h) => !ALLOWED.some((a) => allows(a, h))).map((h) => `${h.file}:${h.at}: ${h.text.trim().slice(0, 140)}`)).toEqual([]);
    expect(ALLOWED.filter((a) => !hits.some((h) => allows(a, h))).map((a) => `${a.file} ${String(a.line)}`), "entries that match no line").toEqual([]);
    expect(ALLOWED.filter((a) => a.why.split(/\s+/).length < 4).map((a) => a.file), "entries without a reason").toEqual([]);
  });

  it("driverout1 AC-3: no file under tests imports src/run", () => {
    expect(runImports(["tests"])).toEqual([]);
  });

  it("driverout1 AC-4: each agent-stack command and each src path in README, CONTRIBUTING, CODEMAP, docs/architecture.md and templates/claude is in src/cli.ts or in the tree", () => {
    const commands = new Set([...readFileSync(join(REPO, "src/cli.ts"), "utf8").matchAll(/\.command\("([a-z-]+)/g)].map((m) => m[1]!));
    const wrong: string[] = [];
    let named = 0;
    for (const file of DOCUMENTS.flatMap(walk)) {
      const lines = linesOf(file);
      for (const [at, text] of namingText(file, lines)) {
        for (const match of text.matchAll(NAMED)) {
          named++;
          if (!commands.has(match[1]!) && !NOT_A_COMMAND.has(match[1]!)) wrong.push(`${file}:${at}: command ${match[1]}`);
        }
      }
      lines.forEach((line, i) => {
        for (const match of line.replace(/<br\s*\/?>/g, " ").matchAll(SRC_PATH)) {
          const path = match[0].replace(/[.]+$/, "");
          if (/[<*{]/.test(path)) continue;
          named++;
          if (!existsSync(join(REPO, path))) wrong.push(`${file}:${i + 1}: path ${path}`);
        }
      });
    }
    expect(named).toBeGreaterThan(20);
    expect(wrong).toEqual([]);
  });
});
