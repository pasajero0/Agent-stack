/** The update manifest: hashes of the files the harness wrote, to tell a user edit from a harness file. */
import { createHash } from "node:crypto";
import { readFileSync, lstatSync, realpathSync } from "node:fs";
import { join, dirname, posix, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readGeneratedSandbox } from "./sandbox-read.js";
import { isRecord } from "../utils/is-record.js";
import type { GeneratedSandbox } from "./sandbox-read.js";
import { NO_RECORD, readGeneratedList } from "./permissions.js";
import type { GeneratedPermissions } from "./permissions.js";

/**
 * Seed files are created once and then belong to the user: `update` never overwrites them.
 * CLAUDE.md / CODEMAP.md invite edits; gates.json is tuned per repo; Claude Code itself appends
 * "always allow" rules to settings.local.json.
 */
export const SEED_PATHS = new Set([
  "CLAUDE.md",
  "CODEMAP.md",
  ".claude/gates.json",
  ".claude/settings.local.json",
]);

export const MANIFEST = ".claude/.harness.json";
export const SETTINGS = ".claude/settings.json";

export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** Files the manifest hashes: everything the harness owns outright (settings.json is merged instead). */
export function tracked(path: string): boolean {
  return path.startsWith(".claude/") && !SEED_PATHS.has(path) && path !== SETTINGS && path !== MANIFEST;
}

/**
 * A path read back from the manifest on disk is untrusted: only a plain harness path may be deleted through
 * it — never rules/ or tmp/ (the user's), a directory, or anything `..` or `//` could steer elsewhere.
 */
export function safeTrackedPath(path: string): boolean {
  return (
    tracked(path) &&
    posix.normalize(path) === path &&
    !path.endsWith("/") &&
    !path.split("/").includes("..") &&
    !/^\.claude\/(rules|tmp)\//.test(path)
  );
}

/** A regular file whose real location is inside the project's .claude/ — not a symlink, not through one. */
export function plainFileInHarness(projectDir: string, path: string): boolean {
  try {
    const full = join(projectDir, path);
    if (!lstatSync(full).isFile()) return false;
    const root = realpathSync(join(projectDir, ".claude"));
    const parent = realpathSync(dirname(full));
    return parent === root || parent.startsWith(root + sep);
  } catch {
    return false;
  }
}

/** agent-stack's own version (package.json) — the CLI's --version and the deployed harness manifest. */
export function toolVersion(): string {
  const thisDir = dirname(fileURLToPath(import.meta.url));
  for (const c of [join(thisDir, "..", "package.json"), join(thisDir, "..", "..", "package.json")]) {
    try {
      return JSON.parse(readFileSync(c, "utf-8")).version ?? "0.0.0";
    } catch {
      continue;
    }
  }
  return "0.0.0";
}

export function manifestContent(
  params: unknown,
  files: Record<string, string>,
  generatedAllow: unknown,
  generatedSandbox: unknown,
  /** The deny and ask entries the harness wrote; a missing one stays missing (no record). */
  generated: { deny?: unknown; ask?: unknown } = {}
): string {
  const manifest = {
    templateVersion: toolVersion(),
    params,
    files,
    generatedAllow,
    generatedDeny: generated.deny ?? undefined, // undefined: JSON.stringify drops the key
    generatedAsk: generated.ask ?? undefined,
    generatedSandbox,
  };
  return JSON.stringify(manifest, null, 2) + "\n";
}

export interface Manifest {
  /** sha256 of each harness file as deployed; null for a manifest written before 0.3 (or none). */
  hashes: Record<string, string> | null;
  /** The `permissions.allow` entries the harness generated. */
  generatedAllow: string[];
  /** The `permissions.deny` and `permissions.ask` entries the harness generated; null for an older manifest. */
  generatedPermissions: GeneratedPermissions;
  /** The sandbox lists the harness wrote last time (read per the sandbox1 Contract). */
  generatedSandbox: GeneratedSandbox;
}

export function readManifest(projectDir: string): Manifest {
  const none: Manifest = {
    hashes: null,
    generatedAllow: [],
    generatedPermissions: NO_RECORD,
    generatedSandbox: readGeneratedSandbox(undefined),
  };
  let m: unknown;
  try {
    m = JSON.parse(readFileSync(join(projectDir, MANIFEST), "utf-8"));
  } catch {
    return none;
  }
  if (!isRecord(m)) return none;
  const generatedAllow = Array.isArray(m.generatedAllow)
    ? m.generatedAllow.filter((x): x is string => typeof x === "string")
    : [];
  const generatedSandbox = readGeneratedSandbox(m.generatedSandbox);
  const generatedPermissions = { deny: readGeneratedList(m.generatedDeny), ask: readGeneratedList(m.generatedAsk) };
  if (!isRecord(m.files)) return { hashes: null, generatedAllow, generatedPermissions, generatedSandbox };
  const hashes: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [k, v] of Object.entries(m.files)) if (typeof v === "string") hashes[k] = v;
  return { hashes, generatedAllow, generatedPermissions, generatedSandbox };
}
