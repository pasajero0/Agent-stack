/**
 * How hints name agent-stack. Spec: docs/specs/v04/SPEC.md, Terms "Command name"; AC-73.
 */
import { execFileSync } from "node:child_process";
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { basename, delimiter, isAbsolute, join, sep } from "node:path";
import { toolVersion } from "./tool-version.js";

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

/**
 * The command name (AC-73): `node bin/cli.mjs` when the running cli.mjs is `<project>/bin/cli.mjs` (defect 137:
 * the form of the local build, which the tests of this function pin). `agent-stack` for a cli.mjs under node_modules (an installed
 * package), or when the one on PATH is the running cli.mjs (symlinks followed) or prints the same version (a pnpm
 * shim); otherwise `node <the running cli.mjs>`. Found once per process. When agent-stack does not run from cli.mjs
 * (tests, an import), it is `agent-stack`.
 */
export function commandName(
  argv: readonly string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
  projectDir: string = process.cwd()
): string {
  if (cached !== null && argv === process.argv) return cached;
  const script = argv[1] ? real(argv[1]) : null;
  let name = "agent-stack";
  const cli = script !== null && basename(script) === "cli.mjs";
  if (cli && real(join(projectDir, "bin", "cli.mjs")) === script) {
    name = "node bin/cli.mjs";
  } else if (cli && !script.split(sep).includes("node_modules")) {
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
