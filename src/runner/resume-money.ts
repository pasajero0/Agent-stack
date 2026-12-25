/** `agent-stack resume --more-usd <n>`: the form of `n`, and the refusals about money. They only read. */
import { join } from "node:path";
import { dollarsText, LEAST_LEFT_UNITS, UNITS_PER_CENT } from "../shared/money.js";
import { runFolder } from "../journal/run-folder.js";
import { checkMoney } from "./money.js";
import type { RunState } from "./state.js";
import type { Run } from "./types.js";

/** `n` in whole cents: a plain decimal above 0 with at most 2 decimals (`2`, `2.5`, `0.50`); else null. Never a float sum. */
export function centsOf(text: string): number | null {
  const m = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(text);
  if (m === null) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

/** The money of a run that has a limit, in the words of the refusals. */
interface Words {
  id: string;
  left: number;
  spent: string;
  limit: string;
  /** The smallest amount in whole cents that leaves the least remainder or more, as `2.50`. */
  least: string;
}

/** The refusal of a `--more-usd <n>`; `cents` is `n`. */
function moreProblems(w: Words, moreUsd: string, cents: number): string[] {
  if (w.left >= LEAST_LEFT_UNITS) return [`--more-usd needs a run that is at its money limit; this run has ${dollarsText(w.left)} left`];
  if (w.left + cents * UNITS_PER_CENT >= LEAST_LEFT_UNITS) return [];
  return [`--more-usd ${moreUsd} is not enough: the run spent ${w.spent} of its limit ${w.limit}; give at least --more-usd ${w.least}`];
}

/** The refusal of a resume with no `--more-usd` after a stop `cost-limit`. */
const plainProblems = (w: Words): string[] =>
  w.left >= LEAST_LEFT_UNITS ? [] : [`the run stopped at its money limit (${w.spent} of ${w.limit}); go on with: agent-stack resume ${w.id} --more-usd ${w.least}`];

/** The refusals about money of a resume, one line per reason. A resume that gives no `--more-usd` is refused only after a stop `cost-limit`. */
export function moneyProblems(run: Run, state: RunState, moreUsd: string | undefined): string[] {
  if (moreUsd === undefined) return state.stop?.name === "cost-limit" ? withMoney(run, state, plainProblems, []) : [];
  const cents = centsOf(moreUsd);
  if (cents === null) return ["--more-usd needs a number above 0 with at most 2 decimals, such as 2 or 2.50"];
  return withMoney(run, state, (w) => moreProblems(w, moreUsd, cents), ["--more-usd needs a run that is at its money limit; this run has no money limit"]);
}

/** The refusals `of` the money of the run now; `unlimited` for a run with no limit; the reason when the money cannot be read. */
function withMoney(run: Run, state: RunState, of: (w: Words) => string[], unlimited: string[]): string[] {
  const journal = join(runFolder(run.job.projectDir, state.id), "journal.jsonl");
  const check = checkMoney({ ...run, job: { ...run.job, journal } });
  if (check.kind === "broken") return [check.added === undefined ? check.reason : `${check.added.file} cannot be used (${check.added.why}); repair or remove the file, then resume`];
  if (check.kind === "none") return unlimited;
  const { money } = check;
  const least = Math.max(1, Math.ceil((LEAST_LEFT_UNITS - money.leftUnits) / UNITS_PER_CENT));
  return of({ id: state.id, left: money.leftUnits, spent: dollarsText(money.spentUnits), limit: dollarsText(money.limitUnits), least: (least / 100).toFixed(2) });
}
