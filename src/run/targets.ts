/** Reads the driver targets (size and time limits) from the repository config, with defaults. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { driverTargetDefaults } from "../utils/driver-targets.js";
import { isRecord } from "../utils/is-record.js";

export type DriverTargets = ReturnType<typeof driverTargetDefaults>;

/** The valid range of each target: shares 0..1, attempts >= 1, cost >= 0, work minutes > 0. */
const TARGET_RANGE: Record<keyof DriverTargets, (n: number) => boolean> = {
  firstPass: (n) => n >= 0 && n <= 1,
  finished: (n) => n >= 0 && n <= 1,
  noStop: (n) => n >= 0 && n <= 1,
  attemptsPerTask: (n) => n >= 1,
  costPerTask: (n) => n >= 0,
  workMinPerTaskS: (n) => n > 0,
  workMinPerTaskM: (n) => n > 0,
  workMinPerTaskL: (n) => n > 0,
};

/**
 * `gates.json → driverTargets` (slo1 AC-3, AC-10): each field apart; a bad one is the default with a warning.
 * It never refuses; a missing or unreadable file, a missing key or field give the defaults with no warning.
 */
export function readDriverTargets(projectDir: string): { targets: DriverTargets; warnings: string[] } {
  const targets = driverTargetDefaults();
  const warnings: string[] = [];
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(readFileSync(join(projectDir, ".claude", "gates.json"), "utf8"));
  } catch {
    return { targets, warnings };
  }
  const v = isRecord(parsed) ? parsed["driverTargets"] : undefined;
  if (v === undefined) return { targets, warnings };
  if (!isRecord(v)) return { targets, warnings: ["gates.json → driverTargets is not an object; using the defaults"] };
  for (const key of Object.keys(TARGET_RANGE) as (keyof DriverTargets)[]) {
    const x = v[key];
    if (x === undefined) continue;
    if (typeof x === "number" && Number.isFinite(x) && TARGET_RANGE[key](x)) targets[key] = x;
    else warnings.push(`gates.json → driverTargets.${key} ${JSON.stringify(x)} is not valid; using ${targets[key]}`);
  }
  return { targets, warnings };
}
