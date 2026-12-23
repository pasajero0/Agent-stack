/**
 * The OS sandbox for the Bash tool (docs/specs/sandbox1/SPEC.md): the secret folders, the detected domain list
 * and the sandbox block the harness writes into `.claude/settings.json`. The only place in `src/` that holds them.
 * What `update` reads is in sandbox-read.ts; the merge into the user's settings.json is in sandbox-merge.ts.
 */

import chalk from "chalk";
import { strings } from "./sandbox-read.js";
import { isRecord } from "../utils/is-record.js";
import type { GeneratedSandbox } from "./sandbox-read.js";

/**
 * Folders Bash may not read inside the sandbox, in the Contract order. `~/.config/gh` is last: github.com is an
 * allowed domain, so gh's login would let Bash send data out. With it closed, gh is not logged in inside the
 * sandbox; a user who wants gh there removes it from denyRead by hand (update keeps it removed and warns).
 */
export const SECRET_FOLDERS: readonly string[] = [
  "~/.ssh",
  "~/.aws",
  "~/.gnupg",
  "~/.kube",
  "~/.docker",
  "~/.netrc",
  "~/.npmrc",
  "~/.config/gcloud",
  "~/.azure",
  "~/.config/gh",
];

/**
 * Harness places Bash may not write inside the sandbox (`sandbox.filesystem.denyWrite`); "./" is the project root.
 * guard-file stops the Edit and Write tools there; this stops a script run through Bash. `generate` and `update`
 * still write them: the human runs those from a terminal, outside the sandbox.
 * `.claude/tmp/workflow-runs` holds the journal and the state of the runs of the runner: only the program writes them, so a role
 * cannot change what a resume reads (guard-file closes it to Edit and Write; this closes it to Bash).
 */
export const HARNESS_WRITE_PATHS: readonly string[] = ["./.claude/gates.json", "./.claude/bin", "./CLAUDE.md", "./.agents/switchboard", "./.agents/accepted", "./.claude/tmp/workflow-runs"];

const NPM = ["registry.npmjs.org"];
const PYPI = ["pypi.org", "files.pythonhosted.org"];

/** Registry domains of each package manager (`HarnessParams.packageManager`). */
const REGISTRY_DOMAINS: Readonly<Record<string, readonly string[]>> = {
  pnpm: NPM,
  npm: NPM,
  bun: NPM,
  yarn: ["registry.yarnpkg.com"],
  uv: PYPI,
  poetry: PYPI,
  pipenv: PYPI,
  pip: PYPI,
  go: ["proxy.golang.org", "sum.golang.org"],
  cargo: ["index.crates.io", "static.crates.io"],
};

/** Forge domains of each forge CLI (`HarnessParams.forgeCli`). */
const FORGE_DOMAINS: Readonly<Record<string, readonly string[]>> = {
  gh: ["github.com", "api.github.com"],
};

const lookup = (table: Readonly<Record<string, readonly string[]>>, key: string): readonly string[] =>
  Object.hasOwn(table, key) ? table[key]! : [];

/** The detected domain list: the registry domains, then the forge domains; no duplicates. */
export function detectedDomains(packageManager: string, forgeCli: string): string[] {
  const all = [...lookup(REGISTRY_DOMAINS, packageManager), ...lookup(FORGE_DOMAINS, forgeCli)];
  return all.filter((d, i) => all.indexOf(d) === i);
}

/** Cache folders of each package manager (macOS and Linux): the install writes there, the sandbox blocks it. */
const CACHE_PATHS: Readonly<Record<string, readonly string[]>> = {
  npm: ["~/.npm"],
  pnpm: ["~/Library/pnpm/store", "~/Library/Caches/pnpm", "~/.local/share/pnpm/store", "~/.cache/pnpm"],
  yarn: ["~/Library/Caches/Yarn", "~/.cache/yarn", "~/.yarn/berry/cache"],
  bun: ["~/.bun/install/cache"],
};

/** The `filesystem.allowWrite` paths of the detected package manager; none for any other. */
export function detectedWritePaths(packageManager: string): string[] {
  return [...lookup(CACHE_PATHS, packageManager)];
}

/** The `sandbox` object of `.claude/settings.json`, keys in the Contract order. */
export interface SandboxBlock {
  enabled: true;
  allowUnsandboxedCommands: false;
  failIfUnavailable: true;
  filesystem: { denyRead: string[]; denyWrite: string[]; allowWrite?: string[] };
  network: { allowedDomains: string[] };
  excludedCommands: string[];
}

/** The popup forms leave the sandbox (approve1); agent-stack's own project runs its built CLI instead. */
const POPUP_COMMANDS = ["agent-stack accept * --popup", "agent-stack resume * --popup"];
const OWN_POPUP_COMMANDS = ["node bin/cli.mjs accept * --popup", "node bin/cli.mjs resume * --popup"];

export function buildSandboxBlock(domains: readonly string[], writePaths: readonly string[] = [], ownProject = false): SandboxBlock {
  return {
    enabled: true,
    allowUnsandboxedCommands: false,
    failIfUnavailable: true,
    filesystem: {
      denyRead: [...SECRET_FOLDERS],
      denyWrite: [...HARNESS_WRITE_PATHS],
      ...(writePaths.length ? { allowWrite: [...writePaths] } : {}),
    },
    network: { allowedDomains: [...domains] },
    excludedCommands: [...(ownProject ? OWN_POPUP_COMMANDS : POPUP_COMMANDS)],
  };
}

type Exists = (cmd: string) => Promise<boolean>;

/** On `linux`, the sandbox tools not found on `PATH` (`bwrap` first). Empty elsewhere; `exists` is not called. */
export async function missingSandboxTools(platform: string, exists: Exists): Promise<string[]> {
  if (platform !== "linux") return [];
  const missing: string[] = [];
  for (const tool of ["bwrap", "socat"]) {
    if (!(await exists(tool))) missing.push(tool);
  }
  return missing;
}

/** The "tools" line of `generate` and `update` (Contract); `missing` is not empty. */
export function toolsLine(missing: readonly string[]): string {
  return (
    `missing ${missing.join(", ")} on PATH: every Bash command fails, because sandbox.failIfUnavailable is true. ` +
    "Install bubblewrap and socat, then run agent-stack detect."
  );
}

/** The status part of the `detect` sandbox line (after the padded name). */
export async function sandboxReadiness(platform: string, exists: Exists): Promise<string> {
  if (platform === "darwin") return chalk.green("✔ built in (macOS Seatbelt)");
  if (platform !== "linux") {
    return chalk.dim(`? not checked on ${platform} — see Claude Code's sandbox docs`);
  }
  const missing = await missingSandboxTools(platform, exists);
  if (missing.length === 0) return chalk.green("✔ found bwrap, socat");
  return chalk.red(
    `✖ missing ${missing.join(", ")} — Bash commands will fail; install bubblewrap and socat`,
  );
}

export function generatedSandbox(domains: readonly string[], writePaths: readonly string[] = []): GeneratedSandbox {
  return {
    denyRead: [...SECRET_FOLDERS],
    denyWrite: [...HARNESS_WRITE_PATHS],
    allowedDomains: [...domains],
    ...(writePaths.length ? { allowWrite: [...writePaths] } : {}),
  };
}

/** A built settings.json with its sandbox block rebuilt for `domains`; the key keeps its place. */
export function withDomains(settings: string, domains: readonly string[], ownProject = false): string {
  const s = JSON.parse(settings) as Record<string, unknown>;
  const old = isRecord(s.sandbox) && isRecord(s.sandbox.filesystem) ? s.sandbox.filesystem.allowWrite : undefined;
  s.sandbox = buildSandboxBlock(domains, strings(old), ownProject);
  return JSON.stringify(s, null, 2) + "\n";
}
