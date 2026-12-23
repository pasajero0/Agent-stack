/** The added money of a run: `.agents/accepted/<run-id>.usd.json`, `{ version: 1, run, added: [{ usd, time }] }`. A missing file is 0 added. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../utils/is-record.js";
import { unitsOf } from "../shared/money.js";
import { ACCEPTED_DIR } from "./acceptance-mark.js";

/** The path from the project root, as a text names it. */
const addedMoneyName = (id: string): string => `${ACCEPTED_DIR}/${id}.usd.json`;

const addedMoneyPath = (dir: string, id: string): string => join(dir, addedMoneyName(id));

export type AddedMoney = { ok: true; units: number } | { ok: false; reason: string };

/** The problem with the content of the file, or the sum in units. */
function sumOf(value: unknown, id: string): number | string {
  if (!isRecord(value) || value["version"] !== 1) return "it is not the shape { version: 1, run, added }";
  if (value["run"] !== id) return `it is for the run ${JSON.stringify(value["run"])}, not for ${id}`;
  const added = value["added"];
  if (!Array.isArray(added)) return "added is not a list";
  let sum = 0;
  for (const entry of added) {
    const usd = isRecord(entry) ? entry["usd"] : undefined;
    if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) return "an entry of added has a usd that is not a number above 0";
    sum += unitsOf(usd);
  }
  return sum;
}

/** The sum in money units, or why the file cannot be used. A file that is there and broken is never 0. */
export function readAddedMoney(dir: string, id: string): AddedMoney {
  let text: string;
  try {
    text = readFileSync(addedMoneyPath(dir, id), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { ok: true, units: 0 };
    return { ok: false, reason: `the added money file ${addedMoneyName(id)} cannot be read (${e instanceof Error ? e.message : String(e)}); repair or remove it` };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: `the added money file ${addedMoneyName(id)} is not JSON; repair or remove it` };
  }
  const sum = sumOf(value, id);
  return typeof sum === "number" ? { ok: true, units: sum } : { ok: false, reason: `the added money file ${addedMoneyName(id)} cannot be used: ${sum}; repair or remove it` };
}
