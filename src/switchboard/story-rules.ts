/** The rules of the story file: each name must be a workflow or a command that suits its place, and each line says what to write. */
import { commandFault, commandNames } from "./command-check.js";
import { GENERATE, isCommitStep, TASK_VERIFY } from "./words.js";
import type { Board, Step, Workflow } from "./types.js";

/** One mistake line: the story file, the key, what is wrong and what to write. */
const say = (board: Board, key: string, text: string): string => `${board.files.story ?? "story.json"}: ${key}: ${text}`;

interface Ctx {
  board: Board;
  out: string[];
}

/** A role "may write" when its `writes` list is not empty; an unknown role is the business of the role rule. */
const mayWrite = (board: Board, s: Step): boolean => s.role !== undefined && (board.roles?.get(s.role)?.writes.length ?? 0) > 0;

const runsVerify = (s: Step): boolean => (s.run ?? []).includes(TASK_VERIFY);

/** The names that are there twice in a list: one line each. */
function twice(board: Board, key: string, names: string[]): string[] {
  return [...new Set(names.filter((n, i) => names.indexOf(n) !== i))].map((n) => say(board, key, `"${n}" is there twice; keep one`));
}

/** A name that must be a workflow of the board: the lines when it is not, or the workflow. */
function workflowOf(board: Board, key: string, name: string, out: string[]): Workflow | null {
  const found = board.workflows.get(name);
  if (found !== undefined) return found;
  const has = [...board.workflows.keys()].join(", ") || "none";
  out.push(say(board, key, `"${name}" is not a workflow of ${board.files.workflows}; it has: ${has}; fix the name`));
  return null;
}

function commitRule(c: Ctx, key: string, name: string, w: Workflow): void {
  if (!w.steps.some(isCommitStep)) c.out.push(say(c.board, key, `"${name}" has no commit step, so its work is never committed; name a workflow with a commit step`));
}

function gateRule(board: Board, key: string, name: string, out: string[]): void {
  const gate = board.gates.get(name);
  if (gate !== undefined) out.push(say(board, key, `"${name}" has a gate in ${board.files.gates ?? "gates.json"} (after ${gate.join(", ")}); a story starts it with no accepted run; remove the gate`));
}

function endRules(board: Board, name: string, w: Workflow, out: string[]): void {
  if (w.steps.some(isCommitStep)) out.push(say(board, "end", `"${name}" has a commit step; an end run makes no commit; remove the step`));
  for (const s of w.steps) {
    if (runsVerify(s)) out.push(say(board, "end", `"${name}" step "${s.step}" runs "${TASK_VERIFY}"; an end run has no verify; remove it from the step`));
    if ((s.run ?? []).includes(GENERATE)) out.push(say(board, "end", `"${name}" step "${s.step}" runs "${GENERATE}"; an end run writes no file; remove it from the step`));
    if (mayWrite(board, s)) out.push(say(board, "end", `"${name}" step "${s.step}" has the role "${s.role}", which may write; an end run writes no file; use a role with an empty writes list`));
  }
}

function atEndRules(board: Board, names: string[], out: string[]): void {
  for (const n of new Set(names)) {
    const fault = commandFault(board, n);
    if (fault === "built-in") out.push(say(board, "atEnd", `"${n}" is a built-in name, not a command of gates.json; remove it`));
    else if (fault === "missing") out.push(say(board, "atEnd", `"${n}" is not a command of gates.json; it has: ${commandNames(board)}; write a name from there`));
    else if (fault === "empty") out.push(say(board, "atEnd", `"${n}" is empty in gates.json; write the command there, or remove the name`));
  }
}

/** The rules of the story file; nothing when the board has no story. */
export function storyRules(board: Board, out: string[]): void {
  const story = board.story;
  if (story === null) return;
  const c: Ctx = { board, out };
  for (const n of story.after) {
    const w = workflowOf(board, "after", n, out);
    if (w !== null) commitRule(c, "after", n, w);
  }
  const end = workflowOf(board, "end", story.end, out);
  if (end !== null) endRules(board, story.end, end, out);
  const fix = workflowOf(board, "fix", story.fix, out);
  if (fix !== null) {
    commitRule(c, "fix", story.fix, fix);
    if (!fix.steps.some(runsVerify)) out.push(say(board, "fix", `"${story.fix}" has no step that runs "${TASK_VERIFY}"; name a workflow that has one, or add it to a step`));
  }
  for (const [key, name] of [["end", story.end], ["fix", story.fix]] as const) if (board.workflows.has(name)) gateRule(board, key, name, out);
  out.push(...twice(board, "after", story.after), ...twice(board, "atEnd", story.atEnd));
  atEndRules(board, story.atEnd, out);
}
