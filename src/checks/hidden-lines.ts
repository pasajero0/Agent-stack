/** The lines of the hidden check for the story report and the journal; pure. No line holds a line of a check file or of its output. */
import type { Counts, FileEnd, Judged } from "./hidden-map.js";

const NO_REASON = "no reason given";

/** `hidden: <passed> of <checked> passed; <n> red; <n> set aside; <n> did not start; <n> not checked; <n> green before` */
function countLine(c: Counts): string {
  return `hidden: ${c.passed} of ${c.checked} passed; ${c.red} red; ${c.setAside} set aside; ${c.didNotStart} did not start; ${c.notChecked} not checked; ${c.greenBefore} green before`;
}

const shown = (end: FileEnd): string => (typeof end === "number" ? `exit ${end}` : end);

/** The last line of a stop for a check that did not start: set it aside (a human decides), or repair the cause and run the story again. */
const nextLine = (plan: string, id: string): string =>
  `next: if the cause is outside the code, set the check aside: agent-stack story ${plan} --set-aside ${id} --reason "<why>"; else repair the cause, then run agent-stack story ${plan}`;

export interface HiddenLines {
  /** The lines `hidden red` and `hidden did not start`: the fix run and the stop get them. */
  reason: string[];
  /** The count line, then `set aside`, `not checked` and `green before`: the journal line of the step gets them. */
  warnings: string[];
}

/** The lines of a judged story. `notes`: the reason of the role for each criterion it did not check. `reasons`: the reason of each set-aside entry. */
export function hiddenLines(judged: Judged, notes: Record<string, string>, reasons: Record<string, string>, plan: string): HiddenLines {
  const { rows, counts } = judged;
  const of = (g: string) => rows.filter((r) => r.group === g);
  const notStarted = of("did not start");
  return {
    reason: [
      ...of("red").map((r) => `hidden red ${r.id}: ${r.text}`),
      ...notStarted.map((r) => `hidden did not start ${r.id}: ${shown(r.notStarted ?? "signal")}`),
      ...(notStarted.length === 0 ? [] : [nextLine(plan, notStarted[0]?.id ?? "AC-<n>")]),
    ],
    warnings: [
      countLine(counts),
      ...of("set aside").map((r) => `hidden set aside ${r.id}: ${reasons[r.id] ?? NO_REASON}`),
      ...rows.filter((r) => r.group === null).map((r) => `hidden not checked ${r.id}: ${notes[r.id]?.trim() || NO_REASON}`),
      ...rows.filter((r) => r.group !== null && r.greenBefore).map((r) => `hidden green before ${r.id}`),
    ],
  };
}
