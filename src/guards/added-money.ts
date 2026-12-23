/** The added money of a run: `.agents/accepted/<run-id>.usd.json`, `{ version: 1, run, added: [{ usd, time }] }`. A missing file is 0 added. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../utils/is-record.js";
import { writeAtomic } from "../utils/write-atomic.js";
import { unitsOf } from "../shared/money.js";
import { ACCEPTED_DIR } from "./acceptance-mark.js";

/** The path from the project root, as a text names it. */
const addedMoneyName = (id: string): string => `${ACCEPTED_DIR}/${id}.usd.json`;

/** A file that is there and cannot be used: its name from the project root, and why. */
export type BadAddedMoney = { ok: false; file: string; why: string };

export type AddedMoney = { ok: true; units: number } | BadAddedMoney;

type Entries = { ok: true; added: unknown[]; units: number } | BadAddedMoney;

/** The problem with the content of the file, or its entries and their sum in units. */
function sumOf(value: unknown, id: string): { added: unknown[]; units: number } | string {
  if (!isRecord(value) || value["version"] !== 1) return "it is not the shape { version: 1, run, added }";
  if (value["run"] !== id) return `it is for the run ${JSON.stringify(value["run"])}, not for ${id}`;
  const added = value["added"];
  if (!Array.isArray(added)) return "added is not a list";
  let units = 0;
  for (const entry of added) {
    const usd = isRecord(entry) ? entry["usd"] : undefined;
    if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) return "an entry of added has a usd that is not a number above 0";
    units += unitsOf(usd);
  }
  return { added, units };
}

/** One read of the file: its entries and their sum, or why it cannot be used. */
function readEntries(dir: string, id: string): Entries {
  const file = addedMoneyName(id);
  let text: string;
  try {
    text = readFileSync(join(dir, file), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { ok: true, added: [], units: 0 };
    return { ok: false, file, why: `it cannot be read: ${e instanceof Error ? e.message : String(e)}` };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, file, why: "it is not JSON" };
  }
  const sum = sumOf(value, id);
  return typeof sum === "string" ? { ok: false, file, why: sum } : { ok: true, ...sum };
}

/** Adds one entry to the added money of the run, and keeps the earlier ones. Throws when the file is there and cannot be used. */
export function addMoney(dir: string, id: string, usd: number, time: string): void {
  const earlier = readEntries(dir, id);
  if (!earlier.ok) throw new Error(`${earlier.file} cannot be used (${earlier.why})`);
  const added = [...earlier.added, { usd, time }];
  writeAtomic(join(dir, addedMoneyName(id)), `${JSON.stringify({ version: 1, run: id, added }, null, 2)}\n`);
}

/** The sum in money units, or why the file cannot be used. A file that is there and broken is never 0. */
export function readAddedMoney(dir: string, id: string): AddedMoney {
  const read = readEntries(dir, id);
  return read.ok ? { ok: true, units: read.units } : read;
}
