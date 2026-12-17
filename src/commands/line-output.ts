/** What `task-cycle` and `resume` print: a line per step, the end of the run, and how a human goes on after a stop. */
import type { Answer, StepLine } from "../line/task-cycle/types.js";
import { abortOnSignals } from "../run/adapters/process/signals.js";

/** A command name says "(not run)" when no command of that name has an exit code. */
function commandsText(commands: StepLine["commands"]): string {
  const ran = new Set(commands.filter((c) => c.exit !== null).map((c) => c.name));
  return [...new Set(commands.map((c) => c.name))].map((n) => (ran.has(n) ? n : `${n} (not run)`)).join(", ");
}

export function stepText(l: StepLine): string {
  const what = l.role ?? (l.commands.length > 0 ? commandsText(l.commands) : l.step);
  return `step ${l.step}#${l.attempt} ${what} ${l.outcome} ${l.seconds}s`;
}

type Stop = Extract<Answer, { kind: "stop" }>;

/** A word for a shell: left as it is when it is plain, else in single quotes. */
const shellWord = (w: string): string => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replaceAll("'", "'\\''")}'`);

/** The commands that fit this stop, with the real run id and, for `old-test`, the paths that the program found (never a text of a role). The commands of a human are the first. */
function goOnLines(stop: Stop, id: string): string[] {
  const resume = `agent-stack resume ${id}`;
  const paths = stop.oldTests ?? [];
  const human =
    stop.name === "old-test"
      ? [`${resume} ${paths.length === 0 ? "--allow-test <path>" : paths.map((p) => `--allow-test ${shellWord(p)}`).join(" ")}`]
      : stop.name === "norms"
        ? [`${resume} --accept-norm "<why this limit may be broken>"`]
        : [];
  return [...human, `${resume} --comment "<your answer for the roles>"`, resume].map((c) => `next: ${c}`);
}

/** The lines of the answer and the exit code. A run that had no guard of the switchboard says so on its own line first. */
export function ending(answer: Answer, journal: string, id: string, refusal = "the task did not start, and nothing is changed"): { lines: string[]; code: 0 | 1 | 3 } {
  const end = endOf(answer, journal, id, refusal);
  return answer.kind !== "refused" && !answer.guaranteed ? { ...end, lines: ["NO GUARANTEES", ...end.lines] } : end;
}

function endOf(answer: Answer, journal: string, id: string, refusal: string): { lines: string[]; code: 0 | 1 | 3 } {
  const where = `journal: ${journal}`;
  switch (answer.kind) {
    case "done":
      return { lines: [answer.commit === null ? "done: no commit" : `done: commit ${answer.commit.slice(0, 7)}`, ...answer.warnings.map((w) => `warning: ${w}`), where], code: 0 };
    case "stop":
      return {
        lines: [`stop: ${answer.name}`, ...answer.questions.map((q) => `question: ${q}`), `reason: ${answer.reason}`, ...answer.warnings.map((w) => `warning: ${w}`), ...goOnLines(answer, id), where],
        code: 3,
      };
    case "aborted":
      return { lines: ["aborted", ...answer.warnings.map((w) => `warning: ${w}`), where], code: 1 };
    case "refused":
      return { lines: [`refused: ${refusal}`, ...answer.reasons.map((r) => `- ${r}`)], code: 1 };
  }
}

/** The signal of the program: SIGINT and SIGTERM abort; a test gives its own. */
export const signalOf = (given: AbortSignal | undefined): { signal: AbortSignal; dispose: () => void } =>
  given === undefined ? abortOnSignals() : { signal: given, dispose: () => undefined };
