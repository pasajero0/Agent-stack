/** The rules of the story file: each name must be a workflow or a command that suits its place, and each line says what to write. */
import { commandFault, commandNames } from "./command-check.js";
import { EVIDENCE, GENERATE, HIDDEN, isCommitStep, runsEvidence, runsHidden, TASK_VERIFY } from "./words.js";
import type { Board, Step, Workflow } from "./types.js";

/** One mistake line: the story file, the key, what is wrong and what to write. */
const say = (board: Board, key: string, text: string): string => `${board.files.story ?? "story.json"}: ${key}: ${text}`;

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

/** The one rule "the workflow runs the command of the task": a step has `task-verify` in its `run`. */
export const runsTaskVerify = (w: Workflow): boolean => w.steps.some(runsVerify);

const noCommit = (name: string): string => `the workflow "${name}" has no commit step, so the work of a task is never committed`;

const gateFault = (board: Board, name: string): string | null => {
  const gate = board.gates.get(name);
  return gate === undefined ? null : `the workflow "${name}" has a gate in ${board.files.gates ?? "gates.json"} (after ${gate.join(", ")}), and a story starts it with no accepted run`;
};

/**
 * Why a workflow cannot run a task of a story, one line each, with no prefix: it has a gate, it has no commit step, it runs no
 * `task-verify`. None when it can, and none for a name that is no workflow (the caller says that). The one place for the three rules:
 * the `fix` of the story file and the check of a plan use it.
 */
export function taskWorkflowFaults(board: Board, name: string): string[] {
  const w = board.workflows.get(name);
  if (w === undefined) return [];
  const gate = gateFault(board, name);
  return [
    ...(gate === null ? [] : [gate]),
    ...(w.steps.some(isCommitStep) ? [] : [noCommit(name)]),
    ...(runsTaskVerify(w) ? [] : [`the workflow "${name}" does not run ${TASK_VERIFY}, so the Verify of a task would never run`]),
  ];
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

/** A step that runs a name only the end workflow of the story file may run, and runs no other name. One line each; each names the file, the workflow and the step. */
function endOnly(board: Board, word: string, runs: (s: Step) => boolean, out: string[]): void {
  for (const [name, w] of board.workflows) {
    for (const s of w.steps.filter(runs)) {
      const at = `${board.files.workflows}: ${name}.steps[${s.index}]: step "${s.step}"`;
      if (s.run?.length !== 1) out.push(`${at} runs "${word}" with another name; write run: ["${word}"] and put the other names in their own step`);
      if (board.story?.end !== name) out.push(`${at} runs "${word}", but "${name}" is not the end workflow of ${board.files.story ?? "story.json"}; move the step to the end workflow, or remove it`);
    }
  }
}

/** The steps `hidden` and `evidence` stand only in the end workflow of the story file, and run no other name. */
export function hiddenRules(board: Board, out: string[]): void {
  endOnly(board, HIDDEN, runsHidden, out);
  endOnly(board, EVIDENCE, runsEvidence, out);
}

/** The rules of the story file; nothing when the board has no story. */
export function storyRules(board: Board, out: string[]): void {
  const story = board.story;
  if (story === null) return;
  for (const n of story.after) {
    const w = workflowOf(board, "after", n, out);
    if (w !== null && !w.steps.some(isCommitStep)) out.push(say(board, "after", `${noCommit(n)}; name a workflow with a commit step`));
  }
  const end = workflowOf(board, "end", story.end, out);
  if (end !== null) endRules(board, story.end, end, out);
  if (workflowOf(board, "fix", story.fix, out) !== null) {
    for (const fault of taskWorkflowFaults(board, story.fix)) out.push(say(board, "fix", `${fault}; name a workflow that can run a task of a story, or change this one`));
  }
  const endGate = gateFault(board, story.end);
  if (endGate !== null) out.push(say(board, "end", `${endGate}; remove the gate`));
  out.push(...twice(board, "after", story.after), ...twice(board, "atEnd", story.atEnd));
  atEndRules(board, story.atEnd, out);
}
