/** The part `stops by kind:` of `agent-stack stats`: error stops, killed runs and rule questions of each group. */
import { STOP_KINDS } from "../switchboard/words.js";

type Kind = "error" | "question";

/** The fields of a stats group that this part reads. A `Group` of stats-count fits it. */
export interface KindsGroup {
  label: string;
  errors: Map<string, number>;
  questions: Map<string, number>;
  other: Map<string, number>;
}

/** The kind of a stop: a valid `stopKind` first, else the kind of its name in STOP_KINDS, else null (unknown). */
export function stopKindOf(name: string, stopKind: Kind | null): Kind | null {
  if (stopKind !== null) return stopKind;
  return Object.prototype.hasOwnProperty.call(STOP_KINDS, name) ? STOP_KINDS[name as keyof typeof STOP_KINDS] : null;
}

const sorted = (m: Map<string, number>): Array<[string, number]> => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
const total = (m: Map<string, number>): number => [...m.values()].reduce((n, x) => n + x, 0);
const list = (m: Map<string, number>): string => (m.size === 0 ? "—" : `(${sorted(m).map(([n, k]) => `${n} ${k}`).join(" · ")})`);

function lineOf(g: KindsGroup): string {
  const other = sorted(g.other).map(([n, k]) => ` · other ${n} ${k}`).join("");
  return `  ${g.label}: errors ${total(g.errors)} ${list(g.errors)} · rule questions ${total(g.questions)} ${list(g.questions)}${other}`;
}

/** The part: the title, then one line for each group. */
export function kindsLines(groups: KindsGroup[]): string[] {
  return ["stops by kind:", ...groups.map(lineOf)];
}
