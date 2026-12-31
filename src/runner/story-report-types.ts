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
  /** The sha of HEAD when the report was written, in full; empty when git could not read it. */
  head: string;
  planCommit: string;
  specCommit: string;
}

/** Who gave an answer: the operator, a human, or a value of `by` that no word of the contract names. */
export type Author = "operator" | "human" | "unknown";

/** One thing a human or the operator decided, under a stop or alone. */
export interface Said {
  kind: "comment" | "allow" | "norm" | "money" | "rules" | "unreadable";
  by: Author;
  /** The comment, the reason of an accepted norm, or the added money (`$2.00`); empty for the other kinds. */
  text: string;
  /** The old test files that were allowed, or the rule files that changed. */
  paths: string[];
  /** The entries of `norms.json` that an accepted norm made. */
  entries: { text: string; by: Author }[];
}

/** What a decision group is about: a stop (`end` is the word that closes it with no answer), an accepted run, or a run with no stop. */
type DecisionHead =
  | { kind: "stop"; name: string; reason: string; end: string | null }
  | { kind: "accepted"; by: Author }
  | { kind: "orphan"; word: string };

/** One line of "Decisions" with the answers under it. */
export interface Decision {
  run: string;
  /** `spec`, `plan`, `task 1`, `the end run`, `the fix run`. */
  label: string;
  head: DecisionHead;
  said: Said[];
}

/** One line of "Questions and review notes". */
export interface Note {
  kind: "open question" | "answered question" | "question accepted with the run" | "review note" | "review note of an earlier attempt";
  run: string;
  text: string;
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
  /** The lines `hidden ...` of the step `hidden` of the last end run; empty when it has none. */
  hidden: string[];
  /** The evidence file of the last end run (its text and its path); null when there is none. */
  evidence: { path: string; text: string } | null;
  /** The numbers of the tasks that a human did by hand. */
  handTasks: string[];
  /** The runs that had no guarantees. */
  noGuarantee: string[];
  /** What the report could not read: `r-…: <why>`. */
  problems: string[];
  decisions: Decision[];
  notes: Note[];
  /** What is open: the questions of the kind `open question` and the stops whose end word is `open`. */
  open: { questions: number; stops: number };
  warned: Warned[];
  undo: Undo;
}
