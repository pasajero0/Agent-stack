/** What the journal of one run says, for the story report: the minutes, the cost, the commits, the answer line and what could not be read. Never throws. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { QUESTION_PREFIX } from "../journal/journal.js";
import { readJournal } from "../journal/read-journal.js";
import { runFolder } from "../journal/run-folder.js";
import { textsOf } from "../shared/is-texts.js";
import { isReviewNote } from "../switchboard/words.js";

export interface RunFact {
  id: string;
  /** Every line of the journal that is a JSON object, in order; empty when the journal is missing or cannot be read. */
  lines: Record<string, unknown>[];
  /** No journal file. */
  missing: boolean;
  seconds: number | null;
  /** The costs of the role steps in dollars, in order, not rounded; null when the cost is not known. */
  costs: number[] | null;
  /** The commits of the step lines, in order, each once. */
  commits: string[];
  steps: Record<string, unknown>[];
  answer: Record<string, unknown> | null;
  /** The warnings of the last answer line that are no question and no review note. */
  warnings: string[];
  noGuarantee: boolean;
  /** What could not be read, as a reason. */
  problems: string[];
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The seconds of the step lines; null when there is no step line or a line has no good number. */
function secondsOf(steps: Record<string, unknown>[]): number | null {
  if (steps.length === 0 || !steps.every((s) => isNum(s["seconds"]) && s["seconds"] >= 0)) return null;
  return steps.reduce((a, s) => a + (s["seconds"] as number), 0);
}

/** A step line that costText can count: a step with no role costs nothing; a role step has a number of cost and of calls. */
function countable(s: Record<string, unknown>): boolean {
  const role = s["role"];
  if (role === null) return true;
  return typeof role === "string" && isNum(s["cost"]) && isNum(s["calls"]);
}

/** The costs of the role steps, in order, not rounded; null when there is no step line, a line has no good field, or costText gives no dollar amount. */
function costsOf(steps: Record<string, unknown>[]): number[] | null {
  if (steps.length === 0 || !steps.every(countable)) return null;
  const costs = steps.flatMap((s) => (s["role"] === null ? [] : [s["cost"] as number]));
  // costText gives a dollar amount only for a sum that is not negative and has no exponent.
  const total = costs.reduce((a, c) => a + c, 0);
  return total >= 0 && total < 1e21 ? costs : null;
}

const empty = (id: string, over: Partial<RunFact>): RunFact => ({ id, lines: [], missing: false, seconds: null, costs: null, commits: [], steps: [], answer: null, warnings: [], noGuarantee: false, problems: [], ...over });

export function runFact(dir: string, id: string): RunFact {
  const file = join(runFolder(dir, id), "journal.jsonl");
  if (!existsSync(file)) return empty(id, { missing: true });
  let read: ReturnType<typeof readJournal>;
  try {
    read = readJournal(file);
  } catch (e) {
    return empty(id, { problems: [`its journal cannot be read: ${e instanceof Error ? e.message : String(e)}`] });
  }
  const steps = read.lines.filter((l) => l["type"] === "step");
  const answer = read.lines.filter((l) => l["type"] === "answer").at(-1) ?? null;
  const commits = [...new Set(steps.flatMap((s) => (typeof s["commit"] === "string" ? [s["commit"]] : [])))];
  const warnings = [...new Set(textsOf(answer?.["warnings"]).filter((w) => !w.startsWith(QUESTION_PREFIX) && !isReviewNote(w)))];
  const unguarded = answer?.["guaranteed"] === false || read.lines.some((l) => l["type"] === "start" && l["guaranteed"] === false);
  const lost = read.bad === 0 ? [] : [`${read.bad} ${read.bad === 1 ? "line" : "lines"} of its journal cannot be read`];
  return { id, lines: read.lines, missing: false, seconds: secondsOf(steps), costs: costsOf(steps), commits, steps, answer, warnings, noGuarantee: unguarded, problems: lost };
}
