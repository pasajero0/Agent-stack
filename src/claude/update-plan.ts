/** Builds the update plan: which harness files to add, change or keep in an installed repository. */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { GeneratedFile, UpdatePlan } from "./types.js";
import { hookScript } from "../shared/hook-script.js";
import { HOOKS_BLOCK } from "./hooks-block.js";
import { builtWritePaths, builtDomains, domainSource } from "./sandbox-read.js";
import { isRecord } from "../utils/is-record.js";
import type { GeneratedSandbox } from "./sandbox-read.js";
import { generatedSandbox, withDomains } from "./sandbox.js";
import { mergeSandbox } from "./sandbox-merge.js";
import type { GeneratedPermissions } from "./permissions.js";
import { keepUserSettings } from "./update-settings.js";
import { GATES, LOCAL, addRouting, readDenyWarning } from "./update-gates.js";
import {
  MANIFEST,
  SEED_PATHS,
  SETTINGS,
  manifestContent,
  plainFileInHarness,
  readManifest,
  safeTrackedPath,
  sha256,
  tracked,
} from "./update-manifest.js";

export type { UpdatePlan } from "./types.js";
// The manifest and the settings merge live in their own files; these names stay importable from here.
export { MANIFEST, SEED_PATHS, SETTINGS, manifestContent, sha256, tracked } from "./update-manifest.js";
export { keepUserSettings } from "./update-settings.js";

const HARNESS_HOOKS = new Set(
  Object.values(HOOKS_BLOCK).flatMap((entries) =>
    entries.flatMap((e) => e.hooks.flatMap((h) => hookScript(h.command) ?? []))
  )
);

/** Claude Code hook events are PascalCase (`PreToolUse`); anything else is not an event to carry over. */
const EVENT_NAME = /^[A-Z][A-Za-z]+$/;

type LooseEntry = Record<string, unknown> & { hooks: Record<string, unknown>[] };

/** Hooks an earlier version shipped and this one removed: dropped on update, not kept as the user's. */
const RETIRED_HOOKS = new Set(["post-edit-verify.sh", "evidence-gate.sh"]);

/**
 * `update` regenerates settings.json; carry over every hook the harness does not ship (the user's own
 * scripts, plugin commands, prompt/http hooks), whole and under the same event and matcher. A harness
 * hook is known by its script name, so an old unquoted entry is replaced, not kept twice.
 */
export function keepCustomHooks(
  existing: string,
  fresh: string
): { content: string; kept: string[]; retired: string[]; unreadable: boolean } {
  let old: unknown;
  try {
    old = JSON.parse(existing);
  } catch {
    return { content: fresh, kept: [], retired: [], unreadable: true };
  }
  const oldHooks = isRecord(old) && isRecord(old.hooks) ? old.hooks : {};
  // `fresh` is buildSettings() output: its shape is known.
  const next = JSON.parse(fresh) as { hooks: Record<string, LooseEntry[]> };
  const kept: string[] = [];
  const retired: string[] = [];
  for (const [event, entries] of Object.entries(oldHooks)) {
    if (!EVENT_NAME.test(event)) continue;
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!isRecord(entry) || !Array.isArray(entry.hooks)) continue;
      const matcher = typeof entry.matcher === "string" ? entry.matcher : undefined;
      for (const h of entry.hooks) {
        if (!isRecord(h)) continue;
        const command = typeof h.command === "string" ? h.command : null;
        const script = command ? hookScript(command) : null;
        if (script && HARNESS_HOOKS.has(script)) continue;
        if (script && RETIRED_HOOKS.has(script)) {
          retired.push(script);
          continue;
        }
        const target = Object.hasOwn(next.hooks, event) ? next.hooks[event]! : (next.hooks[event] = []);
        let slot = target.find((e) => e.matcher === matcher);
        if (!slot) {
          const { hooks: _drop, ...entryFields } = entry; // keep the entry's own fields, not its hooks
          target.push((slot = { ...entryFields, hooks: [] }));
        }
        if (slot.hooks.some((x) => JSON.stringify(x) === JSON.stringify(h))) continue;
        slot.hooks.push({ ...h }); // whole: timeout, async, statusMessage… survive
        kept.push(`${event}${matcher ? ` (${matcher})` : ""}: ${command ?? `${String(h.type ?? "?")} hook`}`);
      }
    }
  }
  return { content: kept.length ? JSON.stringify(next, null, 2) + "\n" : fresh, kept, retired, unreadable: false };
}

/**
 * Classify a freshly built harness against what is on disk. Seed files are never overwritten; a harness
 * file the user changed since deployment (its hash differs from the manifest) is kept unless `force`.
 */
export function planUpdate(
  projectDir: string,
  files: GeneratedFile[],
  options: { force?: boolean; ownProject?: boolean } = {}
): UpdatePlan {
  const plan: UpdatePlan = {
    created: [],
    changed: [],
    unchanged: 0,
    kept: [],
    toWrite: [],
    customHooks: [],
    retiredHooks: [],
    settingsUnreadable: false,
    customSettings: [],
    edited: [],
    removed: [],
    orphaned: [],
    noHashes: false,
    routingAdded: false,
    routingKeysAdded: [],
    runKeysAdded: [],
    schemaAdded: false,
    gatesWithRouting: null,
    gatesWarning: null,
    sandboxLines: [],
    readDenyWarning: null,
    permissionLines: [],
  };
  const before = readManifest(projectDir);
  const builtSettings = files.find((f) => f.path === SETTINGS);
  const source = domainSource(join(projectDir, GATES), builtSettings ? builtDomains(builtSettings.content) : []);
  let nextSandbox: GeneratedSandbox | null = null; // null: no settings.json built, the manifest's stays as built
  let nextPermissions: GeneratedPermissions | null = null; // null: the built manifest's record
  const recorded = before.hashes;
  plan.noHashes = recorded === null;
  const hashes: Record<string, string> = {};
  let manifest: GeneratedFile | undefined;

  const classify = (f: GeneratedFile): void => {
    const full = join(projectDir, f.path);
    if (!existsSync(full)) {
      plan.created.push(f.path);
      plan.toWrite.push(f);
    } else if (SEED_PATHS.has(f.path)) {
      plan.kept.push(f.path);
      if (f.path === GATES) addRouting(full, f.content, plan);
      if (f.path === LOCAL) plan.readDenyWarning = readDenyWarning(full);
    } else if (readFileSync(full, "utf-8") !== f.content) {
      plan.changed.push(f.path);
      plan.toWrite.push(f);
    } else {
      plan.unchanged++;
    }
  };

  for (const built of files) {
    const full = join(projectDir, built.path);
    let f = built;
    if (f.path === MANIFEST) {
      manifest = f;
      continue;
    }
    if (f.path === SETTINGS) {
      const writes = builtWritePaths(f.content);
      f = { ...f, content: withDomains(f.content, source.domains, options.ownProject) };
      nextSandbox = generatedSandbox(source.domains, writes);
    }
    if (f.path === SETTINGS && existsSync(full)) {
      const raw = readFileSync(full, "utf-8");
      const merged = keepCustomHooks(raw, f.content);
      plan.customHooks = merged.kept;
      plan.retiredHooks = merged.retired;
      plan.settingsUnreadable = merged.unreadable;
      if (merged.unreadable) {
        plan.kept.push(f.path); // not ours to overwrite blind: the user fixes the JSON, then updates
        nextSandbox = before.generatedSandbox; // AC-10: kept as read, and no sandbox line
        nextPermissions = before.generatedPermissions; // not written this time: the old record stays
        continue;
      }
      const settings = keepUserSettings(raw, merged.content, before.generatedAllow, before.generatedPermissions);
      const sandbox = mergeSandbox(raw, settings.content, before.generatedSandbox);
      plan.customSettings = [...settings.kept, ...sandbox.kept];
      plan.permissionLines = settings.lines;
      plan.sandboxLines = sandbox.lines;
      f = { ...f, content: sandbox.content };
    }
    if (f.path === SETTINGS && source.line) plan.sandboxLines.unshift(source.line); // the Contract order
    if (tracked(f.path)) {
      const deployed = recorded?.[f.path];
      const onDisk = existsSync(full) ? readFileSync(full, "utf-8") : null;
      // Changed since deployment — or, with hashes recorded, a file the harness never deployed here.
      const yours = recorded !== null && onDisk !== null && onDisk !== f.content &&
        (deployed === undefined || sha256(onDisk) !== deployed);
      if (yours && !options.force) {
        plan.edited.push(f.path);
        if (deployed) hashes[f.path] = deployed; // still the user's next time
        continue;
      }
      hashes[f.path] = sha256(f.content);
    }
    classify(f);
  }

  if (recorded) {
    const shipped = new Set(files.map((f) => f.path));
    for (const [path, deployed] of Object.entries(recorded)) {
      if (shipped.has(path) || !safeTrackedPath(path)) continue;
      const full = join(projectDir, path);
      if (!existsSync(full)) continue;
      if (!plainFileInHarness(projectDir, path)) {
        plan.orphaned.push(path); // a symlink or a directory: never deleted by update
        continue;
      }
      if (sha256(readFileSync(full, "utf-8")) === deployed) plan.removed.push(path);
      else plan.orphaned.push(path);
    }
  }

  if (manifest) {
    const m: unknown = JSON.parse(manifest.content);
    const built = isRecord(m) ? m : {};
    const generated = nextPermissions ?? { deny: built.generatedDeny, ask: built.generatedAsk };
    const content = manifestContent(built.params, hashes, built.generatedAllow, nextSandbox ?? built.generatedSandbox, generated);
    classify({ ...manifest, content });
  }
  return plan;
}
