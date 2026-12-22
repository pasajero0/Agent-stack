/** Shared setup for the eval tests: run scripts/eval.mjs with the fake claude, a temp out dir and a temp script copy. */
import { spawnSync } from "../child-env.js";
import { chmodSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll } from "vitest";

export const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const EVAL_SCRIPT = join(REPO_ROOT, "scripts", "eval.mjs");
export const FAKE = join(REPO_ROOT, "tests", "helpers", "fake-claude.mjs");

/** The fake claude is run as a program, so it needs the x bit. */
export const makeFakeExecutable = (): void => chmodSync(FAKE, 0o755);

export interface EvalResult {
  code: number | null;
  stdout: string;
  stderr: string;
  outDir: string;
  scriptCopy: string | null;
}

export interface EvalOptions {
  /** Script to run; default the real scripts/eval.mjs. */
  script?: string;
  /** A fake script (JSON) to copy into a temp dir and point FAKE_CLAUDE_SCRIPT at. */
  fakeScript?: string;
  /** Extra environment variables. */
  env?: Record<string, string>;
  /** Answer given on stdin. */
  input?: string;
}

const temps: string[] = [];

/** Each test file that imports this module removes its temp folders after its last test. */
afterAll(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A temp folder; it is removed after the last test of the file. */
export function tempDir(prefix = "agent-stack-eval-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

/** Copies scripts/eval.mjs and the scripts/eval/ modules it imports into `<root>/scripts/`; returns the eval.mjs copy. */
export function copyEvalScript(root: string): string {
  mkdirSync(join(root, "scripts"), { recursive: true });
  const copy = join(root, "scripts", "eval.mjs");
  copyFileSync(EVAL_SCRIPT, copy);
  cpSync(join(REPO_ROOT, "scripts", "eval"), join(root, "scripts", "eval"), { recursive: true });
  return copy;
}

export function runEval(args: string[], opts: EvalOptions = {}): EvalResult {
  const dir = tempDir();
  const outDir = join(dir, "out");
  mkdirSync(outDir, { recursive: true });
  let scriptCopy: string | null = null;
  const env: Record<string, string | undefined> = { ...process.env, AGENT_STACK_CLAUDE: FAKE, FAKE_CLAUDE_DEFAULT_REVIEW: "1", ...opts.env };
  if (opts.fakeScript) {
    scriptCopy = join(dir, "fake-script.json");
    copyFileSync(opts.fakeScript, scriptCopy);
    env.FAKE_CLAUDE_SCRIPT = scriptCopy;
  }
  const hasOut = args.includes("--out");
  const full = hasOut ? args : [...args, "--out", outDir];
  const r = spawnSync(process.execPath, [opts.script ?? EVAL_SCRIPT, ...full], {
    encoding: "utf8",
    env,
    input: opts.input ?? "",
    // A hanging eval run fails the test instead of blocking the suite.
    timeout: 90_000,
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, outDir, scriptCopy };
}
