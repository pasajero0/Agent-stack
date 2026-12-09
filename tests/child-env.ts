/**
 * K6: one clean environment for every child process a test starts. A child must give the same result on any machine,
 * so a NODE_PATH, a global typescript or other variables of the developer's shell must not reach it.
 *
 * Tests import `spawnSync`, `execFileSync` and `spawn` from here, not from "node:child_process"
 * (tests/child-env-guard.test.ts fails otherwise).
 */
import * as cp from "node:child_process";

/** Variables a child keeps by default: the ones every tool needs, and the switches the tests set. */
const KEEP = new Set([
  "PATH", "HOME", "TMPDIR", "USER", "LOGNAME", "SHELL", "TERM", "TZ", "LANG", "CI", "PNPM_HOME", "SSH_AUTH_SOCK",
]);
const KEEP_PREFIX = ["AGENT_STACK_", "LC_", "XDG_"];

/** Variables that change how node or a package manager resolves code; never passed on, even in an explicit env. */
const isBanned = (k: string): boolean =>
  k === "NODE_PATH" || k === "NODE_OPTIONS" || k.toLowerCase().startsWith("npm_") || k.startsWith("GIT_");

/** A clean env: PATH, HOME, TMPDIR, the AGENT_STACK_* switches (and a few basics) of `base`, then `extra`. */
export function cleanEnv(extra: NodeJS.ProcessEnv = {}, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined && !isBanned(k) && (KEEP.has(k) || KEEP_PREFIX.some((p) => k.startsWith(p)))) env[k] = v;
  }
  return { ...env, ...extra };
}

/** An env a test built itself: kept as it is, minus the banned variables. */
function scrub(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!isBanned(k)) out[k] = v;
  return out;
}

/** The options of a call (the second or the third argument) with a clean env in place of the parent's. */
function fixOptions(args: unknown, options: unknown): [unknown, unknown] {
  const env = (o: unknown): unknown => {
    const opts = (o ?? {}) as { env?: NodeJS.ProcessEnv };
    return { ...opts, env: opts.env === undefined ? cleanEnv() : scrub(opts.env) };
  };
  if (args !== undefined && args !== null && !Array.isArray(args)) return [env(args), undefined];
  return [args, env(options)];
}

// The casts: the three functions keep the signatures (and the overloads) of the node ones; only the env changes.
export const spawnSync = ((command: string, args?: unknown, options?: unknown) => {
  const [a, o] = fixOptions(args, options);
  return (cp.spawnSync as (...x: unknown[]) => unknown)(command, a, o);
}) as typeof cp.spawnSync;

export const execFileSync = ((file: string, args?: unknown, options?: unknown) => {
  const [a, o] = fixOptions(args, options);
  return (cp.execFileSync as (...x: unknown[]) => unknown)(file, a, o);
}) as typeof cp.execFileSync;

export const spawn = ((command: string, args?: unknown, options?: unknown) => {
  const [a, o] = fixOptions(args, options);
  return (cp.spawn as (...x: unknown[]) => unknown)(command, a, o);
}) as typeof cp.spawn;
