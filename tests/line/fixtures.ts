/** The draft switchboard (pipelines.json, roles.json) as test data, and a temp project that holds it. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { switchboardCommand } from "../../src/commands/switchboard.js";

/**
 * Test data that a test breaks on purpose: it deletes keys and sets values of the wrong type, which no fixed type allows.
 * That is the one reason for `any` in tests/line/.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = Record<string, any>;

/** The one pipeline of the drafts. */
export const cycle = (p: Json): Json => p["task-cycle"];

export const PIPELINES: Json = {
  "task-cycle": {
    attempts: 2,
    steps: [
      { step: "code", role: "implementer" },
      { step: "generate", run: ["generate"], onRed: "code" },
      { step: "checks", run: ["test", "lint", "task-verify"], onRed: "code" },
      { step: "review", role: "code-reviewer", onRed: "code" },
      { step: "related", run: ["related"], onRed: "code" },
      { step: "commit" },
    ],
    stops: {
      "attempts-used": "All attempts are used and the checks are still red. What now?",
      "old-test": "An old test contradicts the task and is not on the spec's list. Is the code wrong, or the test?",
      blocked: "The agent cannot go on. What does it need?",
      budget: "The limit of money or time is reached. Go on?",
    },
  },
};

export const ROLES: Json = {
  implementer: {
    agent: "claude-code",
    model: "sonnet",
    effort: "medium",
    onRetry: { model: "opus", effort: "high" },
    writes: ["code", "new-tests"],
  },
  "code-reviewer": { agent: "claude-code", model: "opus", writes: [] },
};

const GATES: Json = {
  commands: { test: "pnpm test:fast", lint: "pnpm typecheck", related: "x", generate: ["pnpm codemap"] },
};

export const copy = (o: Json): Json => structuredClone(o);

const dirs: string[] = [];

/** A temp project. A value of a file is JSON data, a string (written as is) or null (the file is not written). */
export function project(files: { pipelines?: Json | string | null; roles?: Json | string | null; gates?: Json | null } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "line-board-"));
  dirs.push(dir);
  const put = (rel: string, v: Json | string | null): void => {
    if (v === null) return;
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), typeof v === "string" ? v : JSON.stringify(v, null, 2));
  };
  put(".agents/switchboard/pipelines.json", files.pipelines === undefined ? PIPELINES : files.pipelines);
  put(".agents/switchboard/roles.json", files.roles === undefined ? ROLES : files.roles);
  put(".claude/gates.json", files.gates === undefined ? GATES : files.gates);
  return dir;
}

/** Every file and folder of a project folder with its content: to prove that a command changed nothing. */
export function snapshot(dir: string, rel = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(dir, rel)).sort()) {
    const path = join(rel, name);
    if (statSync(join(dir, path)).isDirectory()) Object.assign(out, { [`${path}/`]: "" }, snapshot(dir, path));
    else out[path] = readFileSync(join(dir, path), "utf8");
  }
  return out;
}

export function cleanProjects(): void {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
}

export async function board(dir: string, diagram = false): Promise<{ code: number; lines: string[]; text: string }> {
  const lines: string[] = [];
  const code = await switchboardCommand({ diagram }, { projectDir: dir, out: (l) => lines.push(l) });
  return { code, lines, text: lines.join("\n") };
}
