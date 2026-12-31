/** The PLAN.md of the runner as text: its tasks and their fields, in the form that the plan-writer prescribes. */

export const FIELDS = ["Workflow", "Criteria", "Text", "Verify"] as const;
type Field = (typeof FIELDS)[number];

export interface Task {
  /** The number in the heading, as written. */
  n: string;
  /** The text of the heading after the number, with no leading colon or dash; empty when there is none. */
  title: string;
  fields: Partial<Record<Field, string>>;
}

const HEADING = /^#{2,3}\s+Task\s+(\d+)\b(.*)$/;

/** The line is the heading of a task. */
export const isTaskHeading = (line: string): boolean => HEADING.test(line);

/** The number of a task without its leading zeros: Task 02 and Task 2 are one number. */
export const numberOf = (n: string): string => n.replace(/^0+(?=\d)/, "");
/** A heading that ends a task: one or two hashes. A heading of three hashes or more is a line of the text. */
const OUTER_HEADING = /^#{1,2}\s/;
/** A line that opens or closes a code fence. */
export const FENCE = /^\s*```/;
/** The pattern of a field line for the field names `names` (a `|` list): group 1 is the name, group 2 the value. */
export const fieldLine = (names: string): RegExp => new RegExp(`^\\s*(?:[-*]\\s+)?[*\`]*(${names})[*\`]*\\s*:[*\`]*\\s*(.*)$`);
const FIELD_LINE = fieldLine(FIELDS.join("|"));

/**
 * The value of a field as a person wrote it. Text is kept as it is. The others are one line: the first line that is not a
 * fence, with a pair of backticks around it removed (a note on the next lines is ignored), and a full stop after a workflow name.
 */
function clean(field: Field, raw: string): string {
  const lines = raw.split("\n").filter((l) => !FENCE.test(l));
  if (field === "Text") return lines.join("\n").trim();
  const first = (lines.find((l) => l.trim() !== "") ?? "").trim();
  const bare = /^`([^`]*)`(.*)$/.exec(first);
  const value = bare !== null && bare[2]!.trim().replace(/\.$/, "") === "" ? bare[1]!.trim() : first;
  return field === "Workflow" ? value.replace(/[`.]+$/, "").trim() : value;
}

interface Parse {
  tasks: Task[];
  task: Task | null;
  /** The field that the next line goes on with; null after a blank line (but for Text), a heading or a task heading. */
  field: Field | null;
  inFence: boolean;
}

/** A line inside a code fence is text of the field that is open: never a heading, never a field. */
function inFence(st: Parse, line: string): boolean {
  if (FENCE.test(line)) st.inFence = !st.inFence;
  else if (!st.inFence) return false;
  if (st.task !== null && st.field !== null) st.task.fields[st.field] += `\n${line}`;
  return true;
}

/** A line of a task that is not a heading: a field line, or more of the open field. */
function inTask(st: Parse, task: Task, line: string): void {
  const found = FIELD_LINE.exec(line);
  const named = FIELDS.find((f) => f === found?.[1]);
  if (named !== undefined) {
    st.field = named;
    task.fields[named] = found?.[2] ?? "";
  } else if (st.field !== null && (line.trim() !== "" || st.field === "Text")) task.fields[st.field] += `\n${line}`;
  else st.field = null;
}

function take(st: Parse, line: string): void {
  if (inFence(st, line)) return;
  const heading = isTaskHeading(line) ? HEADING.exec(line) : null;
  if (heading !== null) {
    st.task = { n: heading[1] ?? "?", title: (heading[2] ?? "").replace(/^\s*[:\-–—]?\s*/, "").trim(), fields: {} };
    st.tasks.push(st.task);
    st.field = null;
  } else if (OUTER_HEADING.test(line)) {
    st.task = null;
    st.field = null;
  } else if (st.task !== null) inTask(st, st.task, line);
}

/** The tasks of a PLAN.md. A field goes on until the next field or heading; all but Text also end at a blank line. */
export function parseTasks(markdown: string): Task[] {
  const st: Parse = { tasks: [], task: null, field: null, inFence: false };
  for (const line of markdown.split("\n")) take(st, line);
  for (const t of st.tasks) for (const f of FIELDS) if (t.fields[f] !== undefined) t.fields[f] = clean(f, t.fields[f]);
  return st.tasks;
}
