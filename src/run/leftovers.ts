/**
 * Leftover processes of a run (stop1). The run mark: `AGENT_STACK_OWNER`, which the driver puts into the
 * environment of every claude call and every check, so everything they start inherits it.
 */

/** One entry of the run mark: `<run id>:<driver pid>`. */
const MARK_TOKEN = /^r-[0-9]{8}-[0-9]{6}:[1-9][0-9]*$/;

/** The most tokens one run mark holds, the own token included (AC-23). */
const MAX_TOKENS = 8;

/**
 * The value of `AGENT_STACK_OWNER` the driver gives a child (AC-1, AC-23): the parts of the driver's own
 * inherited value that are mark tokens, in their order, then the own token `<runId>:<pid>`; joined by `,`.
 * Other parts are dropped; of the inherited tokens only the last 7 stay, so the value holds at most 8.
 */
export function ownerValue(inherited: string | undefined, runId: string, pid: number): string {
  const kept = (inherited ?? "").split(",").filter((part) => MARK_TOKEN.test(part));
  return [...kept.slice(-(MAX_TOKENS - 1)), `${runId}:${pid}`].join(",");
}
