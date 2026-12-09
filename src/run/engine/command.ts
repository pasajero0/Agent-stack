/**
 * How hints name the driver, and the harness floor. Spec: docs/specs/v04/SPEC.md, Terms "Command name",
 * "Harness floor"; AC-72, AC-73.
 */
import { execFileSync } from "node:child_process";
import { accessSync, constants, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, delimiter, isAbsolute, join, relative, sep } from "node:path";
import { toolVersion } from "../../claude/harness.js";
import { RunError } from "../errors.js";

/**
 * The lowest harness this driver runs with (AC-72). 0.6.0 brought `.claude/bin/allowed`, which the driver calls
 * for every check command (allow1); before that the floor was 0.4.1, for the agent sections it reads (AC-67).
 */
export const HARNESS_FLOOR = "0.6.0";

const real = (p: string): string | null => {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
};

/**
 * The first executable `agent-stack` file on PATH, or null. Relative entries (`.`, `node_modules/.bin`) are
 * skipped: they resolve in the target repo, which may ship its own `agent-stack`.
 */
function onPath(env: NodeJS.ProcessEnv): string | null {
  for (const dir of (env["PATH"] ?? "").split(delimiter)) {
    if (dir === "" || !isAbsolute(dir)) continue;
    const p = join(dir, "agent-stack");
    try {
      accessSync(p, constants.X_OK);
      if (!statSync(p).isFile()) continue;
      return p;
    } catch {
      // not here
    }
  }
  return null;
}

/** A shell word for a path: single quotes when it holds anything but safe characters. */
const shellWord = (p: string): string => (/^[A-Za-z0-9_./~+-]+$/.test(p) ? p : `'${p.replace(/'/g, "'\\''")}'`);

let cached: string | null = null;

/** `file` relative to `dir` when it is inside `dir` (symlinks followed), or null. */
function inside(dir: string, file: string): string | null {
  const root = real(dir);
  if (root === null) return null;
  const rel = relative(root, file);
  return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? null : rel;
}

/**
 * The command name (AC-73): `node <relative path>` when the running cli.mjs is inside the project directory
 * (defect 137: the sandbox exclusion matches only the relative form). Else `agent-stack` when the one on PATH is
 * the running cli.mjs (symlinks followed) or prints the same version (a pnpm shim); otherwise `node <the running
 * cli.mjs>`. Found once per process. When the driver does not run from cli.mjs (tests, an import), it is
 * `agent-stack`.
 */
export function commandName(
  argv: readonly string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
  projectDir: string = process.cwd()
): string {
  if (cached !== null && argv === process.argv) return cached;
  const script = argv[1] ? real(argv[1]) : null;
  let name = "agent-stack";
  const local = script !== null && basename(script) === "cli.mjs" ? inside(projectDir, script) : null;
  if (local !== null) {
    name = `node ${shellWord(local)}`;
  } else if (script !== null && basename(script) === "cli.mjs") {
    const found = onPath(env);
    let same = found !== null && real(found) === script;
    if (!same && found !== null) {
      try {
        same = execFileSync(found, ["--version"], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"] }).trim() === toolVersion();
      } catch {
        same = false;
      }
    }
    if (!same) name = `node ${shellWord(script)}`;
  }
  if (argv === process.argv) cached = name;
  return name;
}

/** `x.y.z` as numbers, or null. */
function parts(v: unknown): [number, number, number] | null {
  const m = typeof v === "string" ? /^(\d+)\.(\d+)\.(\d+)$/.exec(v) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

const below = (a: [number, number, number], b: [number, number, number]): boolean => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
};

/** AC-72: refuses a run on a harness older than the floor, or with no readable version, before any call. */
export function requireHarness(projectDir: string): void {
  let v: [number, number, number] | null = null;
  let shown = "missing";
  try {
    const m: unknown = JSON.parse(readFileSync(join(projectDir, ".claude", ".harness.json"), "utf8"));
    const tv = typeof m === "object" && m !== null ? (m as Record<string, unknown>)["templateVersion"] : undefined;
    v = parts(tv);
    if (v !== null) shown = String(tv);
  } catch {
    v = null;
  }
  const floor = parts(HARNESS_FLOOR);
  if (floor === null) throw new Error(`bad HARNESS_FLOOR ${HARNESS_FLOOR}`);
  if (v === null || below(v, floor)) {
    throw new RunError(`The harness is ${shown}; this driver needs ${HARNESS_FLOOR} or later: run ${commandName()} update, then commit .claude/.`, 1);
  }
}
