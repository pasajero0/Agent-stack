/** Merges the user's own settings into a regenerated settings.json, so an update keeps them. */
import { GUARDED, NO_RECORD, removedLine } from "./permissions.js";
import type { GeneratedPermissions, GuardedKey } from "./permissions.js";
import { isRecord } from "../utils/is-record.js";

/**
 * Keep the user's own settings when settings.json is regenerated (variant A2): top-level keys the harness
 * does not write (`env`, `plugins`, …), `permissions` keys it does not write, and entries in
 * `permissions.*` arrays beyond the generated ones. The harness's own values win where both exist.
 * `fresh` is valid JSON (buildSettings output, maybe with hooks merged); `existing` was parsed before.
 */
export function keepUserSettings(
  existing: string,
  fresh: string,
  /** `permissions.allow` the harness generated last time (manifest): an entry it no longer writes is dropped. */
  generatedBefore: readonly string[] = [],
  /** `permissions.deny` and `permissions.ask` the harness generated last time; null: no record (older version). */
  permissionsBefore: GeneratedPermissions = NO_RECORD
): { content: string; kept: string[]; lines: string[] } {
  let old: unknown;
  try {
    old = JSON.parse(existing);
  } catch {
    return { content: fresh, kept: [], lines: [] };
  }
  if (!isRecord(old)) return { content: fresh, kept: [], lines: [] };
  const next = JSON.parse(fresh) as Record<string, unknown>;
  const kept: string[] = [];
  const lines: string[] = [];
  let removedAny = false;
  for (const [key, value] of Object.entries(old)) {
    if (key === "hooks" || key === "__proto__") continue; // hooks: keepCustomHooks
    if (!Object.hasOwn(next, key)) {
      next[key] = value;
      kept.push(key);
    }
  }
  const oldPerms = old.permissions;
  const perms = next.permissions;
  if (isRecord(oldPerms) && isRecord(perms)) {
    for (const [key, value] of Object.entries(oldPerms)) {
      if (key === "__proto__") continue;
      const mine = perms[key];
      if (!Object.hasOwn(perms, key)) {
        perms[key] = value;
        kept.push(`permissions.${key}`);
      } else if (Array.isArray(mine) && Array.isArray(value)) {
        const guarded: GuardedKey | null = key === "deny" || key === "ask" ? key : null;
        const before = guarded ? (permissionsBefore[guarded] ?? []) : key === "allow" ? generatedBefore : [];
        let whole = false; // the harness writes nothing in this key: the user's list is kept as it is
        if (guarded) {
          // An entry the harness wrote last time and the user removed: not written back, one warning line.
          const removed = GUARDED[guarded].filter((e) => before.includes(e) && !value.includes(e));
          for (const e of removed) lines.push(removedLine(e, guarded));
          const written = mine.filter((e) => !(typeof e === "string" && removed.includes(e)));
          mine.splice(0, mine.length, ...written);
          removedAny ||= removed.length > 0;
          whole = written.length === 0;
        }
        let pushed = false;
        for (const v of value) {
          if (mine.some((m) => JSON.stringify(m) === JSON.stringify(v))) continue;
          if (typeof v === "string" && before.includes(v)) continue; // ours last time, not now: retired
          mine.push(v);
          pushed = true;
          if (!whole) kept.push(`permissions.${key}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
        }
        if (whole && pushed) kept.push(`permissions.${key}`);
      }
    }
  }
  const changed = kept.length > 0 || removedAny;
  return { content: changed ? JSON.stringify(next, null, 2) + "\n" : fresh, kept, lines };
}
