/**
 * The merge of the user's `sandbox` object of settings.json with the harness block (docs/specs/sandbox1/SPEC.md,
 * Model table). What to allow is in sandbox.ts; what `update` reads is in sandbox-read.ts.
 */

import type { SandboxBlock } from "./sandbox.js";
import { isRecord } from "../utils/is-record.js";
import type { GeneratedSandbox, SandboxLine } from "./sandbox-read.js";

/** Safe text (Terms): each control, line/paragraph separator and bidi character → `?`. */
const UNSAFE = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]", "g");
const safeText = (s: string): string => s.replace(UNSAFE, "?");
const safeValue = (v: unknown): string => safeText(JSON.stringify(v));

const SWITCH_WARNINGS: Readonly<Record<string, string>> = {
  enabled: "Bash runs without the sandbox",
  allowUnsandboxedCommands: "the model can run a command outside the sandbox",
  failIfUnavailable: "Bash runs without the sandbox when the sandbox cannot start",
};

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What the merge reports, kept apart so `customSettings` and the lines follow the Contract order. */
interface MergeReport {
  switches: string[];
  keys: Record<"sandbox" | Place, string[]>; // other keys of each object place
  entries: Record<Place, string[]>; // denyRead, then allowedDomains entries
  excluded: string[]; // the user's excludedCommands entries
  warnings: string[];
  replaced: Record<"objects" | "lists", string[]>; // the six places: the objects first, then the lists
  readable: string[]; // removed secret folders, in the secret folders' order (AC-18)
  writable: string[]; // removed harness write paths, in their order
}

type Place = "filesystem" | "network";
const LIST_KEY = { filesystem: "denyRead", network: "allowedDomains" } as const;

const replaced = (path: string, what: "an object" | "a list"): string =>
  `replaced ${path} in .claude/settings.json: it was not ${what}`;

/** A list place: the harness entries, then the user's (no entry twice; not one the harness wrote last time). */
function mergeList(user: readonly unknown[], harness: readonly string[], before: readonly string[], path: string,
  out: string[]): unknown[] {
  const list: unknown[] = [...harness];
  for (const v of user) {
    if (list.some((x) => sameJson(x, v))) continue;
    if (typeof v === "string" && before.includes(v)) continue; // ours last time, not now (AC-14)
    list.push(v);
    out.push(`${path}: ${typeof v === "string" ? safeText(v) : safeValue(v)}`);
  }
  return list;
}

/**
 * An object place (`sandbox.filesystem` or `sandbox.network`) with its one list. Absent → the harness value;
 * not an object → the harness value and a "replaced" line; else the list merged, then the user's other keys.
 */
function mergePlace(
  userSandbox: Record<string, unknown>,
  place: Place,
  harness: readonly string[],
  before: readonly string[],
  r: MergeReport,
  skip: readonly string[] = []
): Record<string, unknown> {
  const path = `sandbox.${place}`;
  const listKey = LIST_KEY[place];
  const user = userSandbox[place];
  if (!Object.hasOwn(userSandbox, place)) return { [listKey]: [...harness] };
  if (!isRecord(user)) {
    r.replaced.objects.push(replaced(path, "an object"));
    return { [listKey]: [...harness] };
  }
  const out: Record<string, unknown> = {};
  const list = user[listKey];
  if (!Object.hasOwn(user, listKey)) out[listKey] = [...harness];
  else if (!Array.isArray(list)) {
    r.replaced.lists.push(replaced(`${path}.${listKey}`, "a list"));
    out[listKey] = [...harness];
  } else {
    // A removed secret folder: the harness wrote it last time and the user's list has it no more (AC-18).
    const removed = place === "filesystem" ? harness.filter((h) => before.includes(h) && !list.includes(h)) : [];
    for (const folder of removed) {
      r.readable.push(`${safeText(folder)} is readable inside the sandbox: it is not in ${path}.${listKey}`);
    }
    const written = harness.filter((h) => !removed.includes(h));
    out[listKey] = mergeList(list, written, before, `${path}.${listKey}`, r.entries[place]);
  }
  for (const [k, v] of Object.entries(user)) {
    if (k === listKey || k === "__proto__" || skip.includes(k)) continue;
    out[k] = v;
    r.keys[place].push(`${path}.${safeText(k)}`);
  }
  return out;
}

/**
 * `sandbox.filesystem.denyWrite`, as denyRead: absent → the harness list; not a list → the harness list and a
 * "replaced" line; else the harness entries (minus those the user removed, each with a warning), then the user's.
 */
function mergeDenyWrite(user: Record<string, unknown>, harness: readonly string[], before: readonly string[],
  r: MergeReport): unknown[] {
  const path = "sandbox.filesystem.denyWrite";
  const fs = user.filesystem;
  if (!isRecord(fs) || !Object.hasOwn(fs, "denyWrite")) return [...harness];
  const list = fs.denyWrite;
  if (!Array.isArray(list)) {
    r.replaced.lists.push(replaced(path, "a list"));
    return [...harness];
  }
  const removed = harness.filter((h) => before.includes(h) && !list.includes(h));
  for (const p of removed) r.writable.push(`${safeText(p)} is writable by Bash inside the sandbox: it is not in ${path}`);
  return mergeList(list, harness.filter((h) => !removed.includes(h)), before, path, r.entries.filesystem);
}

/** The two entries that an earlier version wrote in the project of agent-stack. */
const OLD_OWN_POPUP = ["node bin/cli.mjs accept * --popup", "node bin/cli.mjs resume * --popup"];

/** `sandbox.excludedCommands`, as denyRead: absent → the harness entries; not a list → them and a "replaced" line. */
function mergeExcluded(user: Record<string, unknown>, harness: readonly string[], r: MergeReport, ownProject = false): unknown[] {
  const path = "sandbox.excludedCommands";
  if (!Object.hasOwn(user, "excludedCommands")) return [...harness];
  const list = user.excludedCommands;
  if (!Array.isArray(list)) {
    r.replaced.lists.push(replaced(path, "a list"));
    return [...harness];
  }
  // In agent-stack's own project the two old local-build entries are ours of an earlier version: they go out.
  const before = ownProject ? OLD_OWN_POPUP : [];
  return mergeList(list, harness, before, path, r.excluded);
}

/**
 * `sandbox.filesystem.allowWrite`: the harness paths, then the user's (not one the harness wrote last time).
 * No key when the harness writes none and the user has none.
 */
function mergeAllowWrite(user: Record<string, unknown>, harness: readonly string[], before: readonly string[],
  fs: Record<string, unknown>, r: MergeReport): void {
  const old = isRecord(user.filesystem) ? user.filesystem.allowWrite : undefined;
  const path = "sandbox.filesystem.allowWrite";
  if (!harness.length && old === undefined) return;
  if (!harness.length) {
    // The harness writes none: the user's key stays as theirs, minus what the harness wrote last time.
    const kept = Array.isArray(old) ? old.filter((v) => !(typeof v === "string" && before.includes(v))) : old;
    if (Array.isArray(kept) && !kept.length && Array.isArray(old) && old.length) return;
    fs.allowWrite = kept;
    r.keys.filesystem.push(path);
  } else if (Array.isArray(old)) {
    fs.allowWrite = mergeList(old, harness, before, path, r.entries.filesystem);
  } else {
    if (old !== undefined) r.replaced.lists.push(replaced(path, "a list"));
    fs.allowWrite = [...harness];
  }
}

/**
 * Merge the user's `sandbox` object of settings.json one level deeper (Model table): the user's weaker switch
 * and other keys stay, list entries are added after the harness entries. `merged` is settings.json as the
 * other merges left it (its `sandbox` is the harness block); `existing` is the settings.json on disk.
 * `kept` goes after today's `customSettings`; `lines` are printed with the other sandbox lines.
 */
export function mergeSandbox(
  existing: string,
  merged: string,
  before: GeneratedSandbox,
  ownProject = false
): { content: string; kept: string[]; lines: SandboxLine[] } {
  const none = { content: merged, kept: [], lines: [] };
  let old: unknown;
  try {
    old = JSON.parse(existing);
  } catch {
    return none;
  }
  if (!isRecord(old) || !Object.hasOwn(old, "sandbox")) return none;
  const next = JSON.parse(merged) as Record<string, unknown>;
  const harness = next.sandbox as SandboxBlock; // `merged` comes from buildSettings: its shape is known
  const user = old.sandbox;
  const warn = (text: string): SandboxLine => ({ kind: "warn", text });
  if (!isRecord(user)) {
    return { content: merged, kept: [], lines: [warn(replaced("sandbox", "an object"))] };
  }
  const r: MergeReport = {
    switches: [],
    keys: { sandbox: [], filesystem: [], network: [] },
    entries: { filesystem: [], network: [] },
    excluded: [],
    warnings: [],
    replaced: { objects: [], lists: [] },
    readable: [],
    writable: [],
  };
  const out: Record<string, unknown> = {};
  for (const key of ["enabled", "allowUnsandboxedCommands", "failIfUnavailable"] as const) {
    const v = user[key];
    if (!Object.hasOwn(user, key) || v === harness[key]) {
      out[key] = harness[key];
      continue;
    }
    out[key] = v; // a weaker value: the user wins, with a warning
    r.switches.push(`sandbox.${key}: ${safeValue(v)}`);
    r.warnings.push(`sandbox.${key} is ${safeValue(v)} in .claude/settings.json: ${SWITCH_WARNINGS[key]!}`);
  }
  const writes = harness.filesystem.allowWrite ?? [];
  const skip = ["denyWrite", "allowWrite"];
  const place = mergePlace(user, "filesystem", harness.filesystem.denyRead, before.denyRead, r, skip);
  const denyWrite = mergeDenyWrite(user, harness.filesystem.denyWrite, before.denyWrite ?? [], r);
  const { denyRead, ...rest } = place;
  const fsOut: Record<string, unknown> = { denyRead, denyWrite, ...rest }; // the key order: denyRead, denyWrite
  mergeAllowWrite(user, writes, before.allowWrite ?? [], fsOut, r);
  out.filesystem = fsOut;
  out.network = mergePlace(user, "network", harness.network.allowedDomains, before.allowedDomains, r);
  out.excludedCommands = mergeExcluded(user, harness.excludedCommands, r, ownProject);
  for (const [k, v] of Object.entries(user)) {
    if (Object.hasOwn(out, k) || k === "__proto__") continue;
    out[k] = v;
    r.keys.sandbox.push(`sandbox.${safeText(k)}`);
  }
  next.sandbox = out;
  return {
    content: JSON.stringify(next, null, 2) + "\n",
    kept: [
      ...r.switches,
      ...r.keys.sandbox,
      ...r.keys.filesystem,
      ...r.keys.network,
      ...r.entries.filesystem,
      ...r.entries.network,
      ...r.excluded,
    ],
    lines: [...r.warnings, ...r.replaced.objects, ...r.replaced.lists, ...r.readable, ...r.writable].map(warn),
  };
}
