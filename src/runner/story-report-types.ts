/** The facts of the story report (onloop1 AC-6): one record that `story-report.ts` makes and `story-report-text.ts` turns into text. */

/** The minutes and the cost of one run or of a sum of runs, already as text: `not known` when a number is missing. */
export interface Worked {
  minutes: string;
  cost: string;
}

/** One task of the plan: its word, and what its runs made. */
export interface TaskFact extends Partial<Worked> {
  n: string;
  title: string;
  criteria: string;
  /** `done`, `done by hand`, `not started`, `stopped with <name>`, and the other words of the Contract. */
  word: string;
  commits: string[];
  runs: string[];
}

/** An end run or a fix run. */
export interface OtherRun extends Worked {
  kind: "end" | "fix";
  id: string;
  word: string;
}

/** The same warning of one or more runs. */
export interface Warned {
  text: string;
  runs: string[];
}

/** One commit of `<began>..HEAD`, or of a run when the range cannot be used. */
export interface UndoCommit {
  sha: string;
  subject: string;
  /** `task 3`, `the end run`, `the fix run`, with `, forgotten by --from` when it applies; `by hand` for a commit of no run. */
  label: string;
}

interface Undo {
  /** The start commit of the story, in full. */
  began: string;
  /** Why there is no command for the whole story; null when there is one. */
  noCommand: string | null;
  commits: UndoCommit[];
  planCommit: string;
  specCommit: string;
}

export interface StoryFacts {
  planId: string;
  result: string;
  branch: string;
  tasks: TaskFact[];
  done: number;
  byHand: number;
  others: OtherRun[];
  story: Worked & { runs: number; forgotten: number };
  plan: Worked;
  /** The spec run; null when it is not known. */
  spec: (Worked & { id: string }) | null;
  /** The commands of `atEnd` that no step of the end workflow runs. */
  notRunAtEnd: string[];
  /** The commands of the end workflow that the last end run did not run; `ran` is false when no end run ran. */
  endNotRun: { ran: boolean; names: string[] };
  /** The numbers of the tasks that a human did by hand. */
  handTasks: string[];
  /** The runs that had no guarantees. */
  noGuarantee: string[];
  /** What the report could not read: `r-…: <why>`. */
  problems: string[];
  warned: Warned[];
  undo: Undo;
}
