/** The money of a run: its cost limit, what it spent, what is left, and the texts of the stop `cost-limit`. */
import { readAddedMoney, type BadAddedMoney } from "../guards/added-money.js";
import { readSpend, type Spend } from "../journal/spend.js";
import { dollarsOf, dollarsText, LEAST_LEFT_UNITS, unitsOf } from "../shared/money.js";
import type { Run } from "./types.js";

interface RunMoney {
  limitUnits: number;
  spentUnits: number;
  leftUnits: number;
  /** The steps with an unknown cost, and what each counted as (units). */
  unknownSteps: number;
  unknownUnits: number;
}

/** `added` is there when the added money file is what cannot be used. */
type MoneyCheck = { kind: "none" } | { kind: "broken"; reason: string; added?: BadAddedMoney } | { kind: "ok"; money: RunMoney };

/** An unknown cost counts as the highest known cost of the run; with none known, as the limit of the workflow without the added money; never 0. */
export function unknownCost(spend: Spend, baseUnits: number): number {
  const highest = Math.max(0, ...spend.costs);
  return highest > 0 ? highest : baseUnits;
}

/** The money of the run now. A run whose workflow has no `limitUsd` reads no file. */
export function checkMoney(run: Run): MoneyCheck {
  const { limitUsd } = run.workflow;
  if (limitUsd === undefined) return { kind: "none" };
  const added = readAddedMoney(run.job.projectDir, run.job.task.id);
  if (!added.ok) return { kind: "broken", reason: `the added money file ${added.file} cannot be used (${added.why}); repair or remove it`, added };
  const { journal } = run.job;
  let spend: Spend = { costs: [], unknown: 0 };
  try {
    if (journal !== undefined) spend = readSpend(journal);
  } catch (e) {
    return { kind: "broken", reason: `the journal ${journal ?? ""} cannot be read (${e instanceof Error ? e.message : String(e)})` };
  }
  const base = unitsOf(limitUsd);
  const unknownUnits = unknownCost(spend, base);
  const limitUnits = base + added.units;
  const spentUnits = spend.costs.reduce((a, b) => a + b, 0) + spend.unknown * unknownUnits;
  return { kind: "ok", money: { limitUnits, spentUnits, leftUnits: limitUnits - spentUnits, unknownSteps: spend.unknown, unknownUnits } };
}

/** The reason of the stop; `end` says what did not happen. */
function stopReason(m: RunMoney, end: string): string {
  const spent = dollarsText(m.spentUnits);
  const sum = m.unknownSteps === 0 ? spent : `at least ${spent} (${m.unknownSteps} step${m.unknownSteps === 1 ? "" : "s"} of unknown cost counted as ${dollarsText(m.unknownUnits)} each)`;
  return `the run spent ${sum} of its limit ${dollarsText(m.limitUnits)} (computed price, not a bill); ${end}`;
}

/** The keys that the answer of the stop carries, in dollars. */
const stopKeys = (m: RunMoney): { spentUsd: number; limitUsd: number; unknownCostSteps: number } => ({
  spentUsd: dollarsOf(m.spentUnits),
  limitUsd: dollarsOf(m.limitUnits),
  unknownCostSteps: m.unknownSteps,
});

export type MoneyStop = { reason: string; keys?: ReturnType<typeof stopKeys> };

/** Before a step with a role: keeps what the call needs in `run.money`, or says why the run stops here (no call, no step line). */
export function beforeRole(run: Run, step: string): MoneyStop | null {
  run.money = undefined;
  const check = checkMoney(run);
  if (check.kind === "none") return null;
  if (check.kind === "broken") return { reason: check.reason };
  const { money } = check;
  if (money.leftUnits < LEAST_LEFT_UNITS) return { reason: stopReason(money, `the step "${step}" did not start`), keys: stopKeys(money) };
  run.money = { leftUnits: money.leftUnits, unknownUnits: money.unknownUnits };
  return null;
}

/** The stop of a step that ended with `cost-limit`: built after its line is in the journal, so the spend holds its calls. */
export function afterCall(run: Run, end: string): MoneyStop {
  const check = checkMoney(run);
  if (check.kind === "ok") return { reason: stopReason(check.money, end), keys: stopKeys(check.money) };
  return { reason: check.kind === "broken" ? check.reason : end };
}
