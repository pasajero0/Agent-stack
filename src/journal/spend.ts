/** What the role steps of one journal file cost: the known costs in money units, and how many steps have an unknown cost. */
import { readFileSync } from "node:fs";
import { isRecord } from "../utils/is-record.js";
import { unitsOf } from "../shared/money.js";
import { isUnknownCost } from "./journal.js";

export interface Spend {
  /** The cost of each role step with a known cost, in money units. */
  costs: number[];
  /** The role steps with an unknown cost; a line that is not JSON is one of them. */
  unknown: number;
}

/** A file that does not exist has no lines; any other failure is thrown. */
function textOf(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  }
}

/** What one line is worth: its cost in units, "unknown", or null when it is no role step. A line that is not JSON is unknown. */
function worth(text: string): number | "unknown" | null {
  let line: unknown;
  try {
    line = JSON.parse(text);
  } catch {
    return "unknown";
  }
  if (!isRecord(line) || line["type"] !== "step" || line["role"] === null || line["role"] === undefined) return null;
  const { cost, calls } = line;
  const facts = { role: String(line["role"]), cost: typeof cost === "number" ? cost : null, calls: typeof calls === "number" ? calls : null };
  return isUnknownCost(facts) || facts.cost === null ? "unknown" : unitsOf(facts.cost);
}

export function readSpend(file: string): Spend {
  const spend: Spend = { costs: [], unknown: 0 };
  for (const text of textOf(file).split(/\r?\n/).filter((t) => t.trim() !== "")) {
    const w = worth(text);
    if (w === "unknown") spend.unknown++;
    else if (w !== null) spend.costs.push(w);
  }
  return spend;
}
