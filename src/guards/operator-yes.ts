/** The rule of a covered command: whether the operator chat may give the yes of a `--popup` call itself, from `run.operatorAnswers`. */

/** What a `--popup` call decides: an `accept`, or the options of a `resume`. */
export type Decides =
  | { accept: { guaranteed: boolean } }
  | { resume: { allowTest: readonly string[]; acceptNorm?: string | undefined; moreUsd?: string | undefined; ruleFile?: readonly string[] | undefined } };

/** The word of the list for each decision of the call; null when the call decides nothing, or asks for money or a rule file, or has no guarantees. */
function wordsNeeded(call: Decides): string[] | null {
  if ("accept" in call) return call.accept.guaranteed ? ["accept"] : null;
  const o = call.resume;
  if (o.moreUsd !== undefined || (o.ruleFile ?? []).length > 0) return null;
  const words = [...(o.allowTest.length > 0 ? ["allow-test"] : []), ...(o.acceptNorm !== undefined ? ["accept-norm"] : [])];
  return words.length > 0 ? words : null;
}

/** True when the list has the word of every decision of the call. An absent or empty list covers nothing. */
export function operatorCovers(list: readonly string[] | undefined, call: Decides): boolean {
  const need = wordsNeeded(call);
  return need !== null && need.every((w) => (list ?? []).includes(w));
}
