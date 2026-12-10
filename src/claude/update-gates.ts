/** The update step for `.claude/gates.json`: it plans the changes to the gates config of an installed harness. */
import { readFileSync } from "node:fs";
import type { UpdatePlan } from "./types.js";
import { GATES_SCHEMA_REF, runSettingDefaults } from "./gates.js";
import { isRecord } from "../utils/is-record.js";

export const GATES = ".claude/gates.json";
export const LOCAL = ".claude/settings.local.json";

/**
 * With the OS sandbox on, Claude Code applies `Read(...)` deny rules to Bash too, so a sandboxed command cannot
 * read node_modules, the lockfile or build output. Older versions wrote such rules; guard-file now does this job.
 * `update` leaves the file alone and lists the lines to remove by hand.
 */
export function readDenyWarning(full: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(full, "utf-8"));
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed.permissions)) return null;
  const deny = parsed.permissions.deny;
  if (!Array.isArray(deny)) return null;
  const rules = deny.filter((r): r is string => typeof r === "string" && /^Read\(/.test(r));
  if (rules.length === 0) return null;
  return (
    `${LOCAL} has Read(...) deny rules. With the OS sandbox on, Claude Code applies them to Bash too, so a ` +
    `sandboxed command cannot read those paths (a require of an installed package fails with MODULE_NOT_FOUND). ` +
    `The guard-file hook now protects them for the Read and Grep tools. Remove these lines by hand: ` +
    rules.join(", ")
  );
}

/** The six top-level keys of `routing`, in the order missing ones are added. */
const ROUTING_KEYS = ["S", "M", "L", "retry", "risky", "scout"];

/** The one change `update` makes to the seed gates.json: add the default routing as the last key (AC-9, AC-16). */
export function addRouting(full: string, builtContent: string, plan: UpdatePlan): void {
  let current: unknown;
  try {
    current = JSON.parse(readFileSync(full, "utf-8"));
  } catch {
    plan.gatesWarning = `${GATES} is not valid JSON, so routing was not added. Fix it, then run update again.`;
    return;
  }
  if (!isRecord(current)) {
    plan.gatesWarning = `${GATES} is not a JSON object, so routing was not added. Fix it, then run update again.`;
    return;
  }
  const built: unknown = JSON.parse(builtContent);
  if (!isRecord(built)) return;
  let next: Record<string, unknown> = current;
  if (Object.prototype.hasOwnProperty.call(current, "routing")) {
    const routing = current.routing;
    if (isRecord(routing) && isRecord(built.routing)) {
      const missing = ROUTING_KEYS.filter((k) => !Object.prototype.hasOwnProperty.call(routing, k));
      if (missing.length > 0) {
        const added: Record<string, unknown> = { ...routing };
        for (const k of missing) added[k] = (built.routing as Record<string, unknown>)[k];
        plan.routingKeysAdded = missing;
        next = { ...next, routing: added };
      }
    }
  } else {
    plan.routingAdded = true;
    next = { ...next, routing: built.routing };
  }
  next = moveSmallReviewLines(next, plan); // before the defaults, so the user's value is not replaced by one
  next = addRunSettings(next, plan);
  next = addSchemaRef(next, plan);
  if (next === current) return;
  // Not in toWrite: gates.json stays a seed file.
  plan.gatesWithRouting = { path: GATES, content: JSON.stringify(next, null, 2) + "\n", action: "create" };
}

/**
 * ADR 0015 D4: moves `run.quickReviewLines` to `run.smallReviewLines` and removes the old key. A value already
 * under the new key wins.
 */
function moveSmallReviewLines(gates: Record<string, unknown>, plan: UpdatePlan): Record<string, unknown> {
  const run = gates.run;
  if (!isRecord(run) || !Object.prototype.hasOwnProperty.call(run, "quickReviewLines")) return gates;
  const { quickReviewLines, ...rest } = run;
  plan.runKeyMoved = true;
  const hasNew = Object.prototype.hasOwnProperty.call(rest, "smallReviewLines");
  return { ...gates, run: hasNew ? rest : { ...rest, smallReviewLines: quickReviewLines } };
}

/** Q1: adds the run settings gates.json lacks, with their defaults; a value already there is never changed. */
function addRunSettings(gates: Record<string, unknown>, plan: UpdatePlan): Record<string, unknown> {
  const defaults = runSettingDefaults();
  const has = (o: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
  const run = gates.run;
  if (run === undefined || run === null) {
    plan.runKeysAdded = Object.keys(defaults);
    return { ...gates, run: defaults };
  }
  if (!isRecord(run)) return gates; // the driver refuses it at the start; update does not guess
  const missing = Object.keys(defaults).filter((k) => !has(run, k));
  if (missing.length === 0) return gates;
  const added: Record<string, unknown> = { ...run };
  for (const k of missing) added[k] = defaults[k];
  plan.runKeysAdded = missing;
  return { ...gates, run: added };
}

/** F1: adds `$schema` as the first key when gates.json lacks it; an existing value is never changed. */
function addSchemaRef(gates: Record<string, unknown>, plan: UpdatePlan): Record<string, unknown> {
  if (Object.prototype.hasOwnProperty.call(gates, "$schema")) return gates;
  plan.schemaAdded = true;
  return { $schema: GATES_SCHEMA_REF, ...gates };
}
