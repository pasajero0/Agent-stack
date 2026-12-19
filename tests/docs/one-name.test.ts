import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Brief 21, point 5: one name for one thing. The program is the runner, its order of steps is a workflow, and its command is
 * `start`. The old words `task-cycle`, `taskCycle`, `pipeline` (any case), `line-runs` and `src/line` are in no file of the
 * six folders of the runner, in their tests, in `templates/switchboard`, in the four commands of the runner, and in no text
 * of `templates/claude/` that is about the runner. A use that must stay is in ALLOWED, each with its reason.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OLD = /task-cycle|taskCycle|pipeline|line-runs|src\/line/i;

const FOLDERS = ["runner", "guards", "checks", "roles", "switchboard", "journal"];
const COMMANDS = ["start", "accept", "resume", "switchboard"].map((c) => `src/commands/${c}.ts`);
// Apart from glossary-words.test.ts: that one counts the rename of the old driver against a baseline; this one allows zero.
const SCOPE = [...FOLDERS.map((f) => `src/${f}`), ...FOLDERS.map((f) => `tests/${f}`), "templates/switchboard", "templates/claude", ...COMMANDS];

/** The old name of the switchboard files and keys: the one place that refuses them, and the tests of that refusal. */
const OLD_BOARD = "the old name of the switchboard file or key, named by the refusal that tells a human what to rename (point 6)";

interface Allowed {
  file: RegExp;
  line: RegExp;
  why: string;
}

const ALLOWED: Allowed[] = [
  { file: /^src\/switchboard\/old-names\.ts$/, line: /pipelines?/i, why: OLD_BOARD },
  { file: /^tests\/switchboard\/old-names\.test\.ts$/, line: /pipelines?|task-cycle/i, why: OLD_BOARD },
  { file: /^tests\/runner\/start-built-cli\.test\.ts$/, line: /task-cycle|--pipeline|pipelines?/i, why: "the test that the old command and flag are gone" },
  { file: /^src\/roles\/diff\.ts$/, line: /src\/run\/flows\/task-cycle/, why: "the old driver: the path of the file this one copies" },
  { file: /^templates\/claude\/skills\/drive\/SKILL\.md$/, line: /pipeline/i, why: "the old driver (`agent-stack run`) is called the pipeline driver" },
];

function walk(path: string): string[] {
  const abs = join(ROOT, path);
  if (!statSync(abs, { throwIfNoEntry: false })?.isDirectory()) return statSync(abs, { throwIfNoEntry: false }) ? [path] : [];
  return readdirSync(abs).flatMap((name) => walk(`${path}/${name}`));
}

const files = SCOPE.flatMap(walk).filter((f) => /\.(ts|mjs|json|md|sh)$/.test(f) || !f.split("/").pop()!.includes("."));

function found(): string[] {
  const out: string[] = [];
  for (const file of files) {
    readFileSync(join(ROOT, file), "utf8")
      .split("\n")
      .forEach((text, i) => {
        if (!OLD.test(text)) return;
        const ok = ALLOWED.some((a) => a.file.test(file) && a.line.test(text));
        if (!ok) out.push(`${file}:${i + 1}: ${text.trim().slice(0, 120)}`);
      });
  }
  return out;
}

describe("one name for one thing (brief 21, point 5)", () => {
  it("every entry of SCOPE exists, so a moved folder cannot leave the scan in silence", () => {
    const missing = SCOPE.filter((p) => !statSync(join(ROOT, p), { throwIfNoEntry: false }));
    expect(missing).toEqual([]);
  });

  it("the files are read", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain("src/commands/start.ts");
    expect(files).toContain("templates/switchboard/default/switchboard.json");
  });

  it("the old words are in no file of the runner, its tests, its templates and its commands", () => {
    const bad = found();
    expect(bad, `old words (rename them, or add the use to ALLOWED with a reason):\n${bad.join("\n")}`).toEqual([]);
  });

  it("every allowed use is still in a file, and has a reason", () => {
    for (const a of ALLOWED) {
      expect(a.why.split(/\s+/).length, String(a.file)).toBeGreaterThanOrEqual(4);
      const hit = files.some((f) => a.file.test(f) && readFileSync(join(ROOT, f), "utf8").split("\n").some((l) => OLD.test(l) && a.line.test(l)));
      expect(hit, `the allowed use ${String(a.file)} is no longer there; remove it from ALLOWED`).toBe(true);
    }
  });
});
