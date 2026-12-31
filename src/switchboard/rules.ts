/** Rules 2 to 8 of the switchboard: the checks that cross two places (a step and a role, a step and gates.json). */
import { commandFault, commandNames } from "./command-check.js";
import { hint } from "./suggest.js";
import type { Board, Workflow, Role, Step, Warning } from "./types.js";
import { hiddenRules, storyRules } from "./story-rules.js";
import { canProve, isBuiltIn, isCommitStep, LINT, NORMS, WRITE_WORDS } from "./words.js";

export interface Findings {
  mistakes: string[];
  /** Loud lines that do not fail the run. */
  warnings: Warning[];
}

interface Ctx {
  board: Board;
  workflow: Workflow;
  out: string[];
}

function kindRule(ctx: Ctx, s: Step, at: string): void {
  const hasRun = s.run !== undefined;
  if (s.role !== undefined && hasRun) ctx.out.push(`${at} has both role and run; keep one`);
  if (s.role === undefined && !hasRun && s.malformed !== true && s.step !== "commit") {
    ctx.out.push(`${at} has neither role nor run; give it one, only "commit" may have none`);
  }
}

function roleRule(ctx: Ctx, s: Step, at: string): void {
  const roles = ctx.board.roles;
  if (s.role !== undefined && roles !== null && !roles.has(s.role)) {
    ctx.out.push(`${at} uses the role "${s.role}"; ${ctx.board.files.roles} has: ${roles.size > 0 ? [...roles.keys()].join(", ") : "none"}`);
  }
}

function runRule(ctx: Ctx, s: Step, at: string): void {
  for (const r of s.run ?? []) {
    const fault = commandFault(ctx.board, r);
    if (fault === "missing") ctx.out.push(`${at} has run "${r}", which is not in gates.json → commands; it has: ${commandNames(ctx.board)}`);
    else if (fault === "empty") ctx.out.push(`${at} has run "${r}", but commands.${r} in gates.json is empty; write the command, or remove "${r}" from the step`);
  }
}

function backRule(ctx: Ctx, s: Step, at: string): void {
  if (s.onRed === undefined) return;
  const target = ctx.workflow.steps.find((x) => x.step === s.onRed);
  if (target === undefined) ctx.out.push(`${at} goes back to "${s.onRed}", which is not a step of this workflow`);
  else if (target.index >= s.index) {
    ctx.out.push(`${at} goes back to "${s.onRed}", which ${target.index === s.index ? "is the step itself" : "comes later"}`);
  }
}

/** A red `norms` always stops for a human: an arrow back would let the writer split an old file on its own. */
function normsRule(ctx: Ctx, s: Step, at: string): void {
  if (s.onRed !== undefined && (s.run ?? []).includes(NORMS)) {
    ctx.out.push(`${at} runs "${NORMS}", which always stops for a human when it is red; it cannot go back to "${s.onRed}"; remove onRed from this step`);
  }
}

function stepRules(ctx: Ctx, name: string, s: Step): void {
  const at = `${ctx.board.files.workflows}: ${name}.steps[${s.index}]: step "${s.step}"`;
  kindRule(ctx, s, at);
  roleRule(ctx, s, at);
  runRule(ctx, s, at);
  backRule(ctx, s, at);
  normsRule(ctx, s, at);
}

/** A role that writes code or tests; a role that writes only documentation is not one. The static rule and the end of a run both use it. */
export const writesCode = (role: Role | undefined): boolean => role?.writes.some((w) => w !== "docs") === true;

/** A step counts as a check when it runs a command that can prove behaviour. */
const checks = (s: Step): boolean => (s.run ?? []).some(canProve);

/** A step runs `lint`, and no other check. */
const lints = (s: Step): boolean => (s.run ?? []).includes(LINT);

/**
 * The step that writes code with no checking `run` step between it and the commit step. A check after the commit proves nothing for
 * the commit, and a step that writes code after the commit is never committed or checked before it: both give the warning.
 * With no commit step, any later check counts.
 */
function unguarded(name: string, p: Workflow, board: Board): Warning[] {
  const commitAt = p.steps.find(isCommitStep)?.index ?? Infinity;
  return p.steps
    .filter((s) => s.role !== undefined && writesCode(board.roles?.get(s.role)))
    .filter((s) => !p.steps.some((x) => x.index > s.index && x.index < commitAt && checks(x)))
    .map((s) => {
      const lintOnly = p.steps.some((x) => x.index > s.index && x.index < commitAt && lints(x));
      return lintOnly
        ? {
            workflow: name,
            step: s.index,
            text: `step "${s.step}" writes code; only lint after it, no test: this workflow has no guarantees`,
            short: `only lint after "${s.step}":<br/>this workflow has no guarantees`,
          }
        : {
            workflow: name,
            step: s.index,
            text: `step "${s.step}" writes code; no check after "code": this workflow has no guarantees`,
            short: `no check after "code":<br/>this workflow has no guarantees`,
          };
    });
}

/** `attempts: 1` counts the first try, so an arrow back can never be used. */
function neverBack(name: string, p: Workflow): Warning[] {
  const back = p.steps.find((s) => s.onRed !== undefined);
  if (p.attempts !== 1 || back === undefined) return [];
  const text = `attempts is 1, so the arrow back from "${back.step}" can never be used; attempts counts the first try, write 2 or more`;
  return [{ workflow: name, step: back.index, text, short: `attempts is 1:<br/>the arrow back can never be used` }];
}

function gatesRule(board: Board, out: string[]): void {
  const runs = [...board.workflows.values()].some((p) => p.steps.some((s) => (s.run ?? []).some((r) => !isBuiltIn(r))));
  const atEnd = (board.story?.atEnd ?? []).some((n) => !isBuiltIn(n));
  if (board.gatesProblem !== undefined && (runs || atEnd)) {
    const names = atEnd ? `the "run" names and the names in atEnd of ${board.files.story ?? "the story file"}` : 'the "run" names';
    out.push(`gates.json: ${board.gatesProblem}; ${names} are checked against its "commands": write .claude/gates.json with a "commands" key`);
  }
}

function workflowRules(ctxBoard: Board, name: string, p: Workflow, out: string[]): void {
  const file = ctxBoard.files.workflows;
  const seen = new Set<string>();
  for (const s of p.steps) {
    if (seen.has(s.step)) out.push(`${file}: ${name}.steps[${s.index}]: step "${s.step}" is there twice`);
    seen.add(s.step);
    stepRules({ board: ctxBoard, workflow: p, out }, name, s);
  }
  if (p.steps.some((s) => s.onRed !== undefined) && !p.hasAttempts) {
    out.push(`${file}: ${name}: goes back on red but has no "attempts"; write a whole number from 1`);
  }
}

/** A word in `writes` that the runner does not know would let the role write nothing it can check. */
function writesRule(board: Board, out: string[]): void {
  for (const [name, role] of board.roles ?? []) {
    role.writes.forEach((w, i) => {
      if (WRITE_WORDS.some((x) => x === w)) return;
      out.push(`${board.files.roles}: ${name}.writes[${i}]: unknown word "${w}"; ${hint(w, WRITE_WORDS)}`);
    });
  }
}

/** A run with no commit cannot be accepted, so a gate that waits only for workflows with no commit step never opens. */
function neverOpens(board: Board, after: string[]): boolean {
  const waits = after.flatMap((a) => board.workflows.get(a) ?? []);
  return waits.length > 0 && waits.every((p) => !p.steps.some(isCommitStep));
}

/** The gates that wait in a loop, each loop once, as `a → b → a`: a workflow that waits for itself, through others, never starts. */
function cycles(gates: Map<string, string[]>): string[] {
  const found = new Map<string, string>();
  const walk = (name: string, path: string[]): void => {
    const at = path.indexOf(name);
    if (at >= 0) {
      const loop = path.slice(at);
      // The same loop is found from each of its members: it is kept once, under its sorted names.
      const key = [...loop].sort().join(",");
      if (!found.has(key)) found.set(key, [...loop, name].join(" → "));
      return;
    }
    for (const next of gates.get(name) ?? []) if (next !== name && gates.has(next)) walk(next, [...path, name]);
  };
  for (const name of gates.keys()) walk(name, []);
  return [...found.values()];
}

function openRule(board: Board, file: string, name: string, after: string[]): string[] {
  if (!neverOpens(board, after)) return [];
  return [`${file}: ${name}.after: ${after.join(", ")} has no commit step, so no run of it can be accepted and the gate never opens; name a workflow with a commit step`];
}

/** The rules of the gates file: a name that is not a workflow, a workflow that waits for itself, a loop of gates. */
function gateRules(board: Board, out: string[]): void {
  const file = board.files.gates;
  if (file === undefined) return;
  const known = [...board.workflows.keys()];
  const has = known.length > 0 ? known.join(", ") : "none";
  for (const [name, after] of board.gates) {
    if (!board.workflows.has(name)) out.push(`${file}: ${name}: is not a workflow of ${board.files.workflows}; it has: ${has}; fix the name, or remove the gate`);
    for (const a of after) {
      if (a === name) out.push(`${file}: ${name}.after: names the workflow itself; a workflow cannot wait for its own run`);
      else if (!board.workflows.has(a)) out.push(`${file}: ${name}.after: "${a}" is not a workflow of ${board.files.workflows}; it has: ${has}; fix the name`);
    }
  }
  for (const [name, after] of board.gates) out.push(...openRule(board, file, name, after));
  for (const loop of cycles(board.gates)) out.push(`${file}: the gates make a cycle: ${loop}; no workflow of it could start, remove one name from an \`after\``);
}

export function checkRules(board: Board): Findings {
  const mistakes: string[] = [];
  const warnings: Warning[] = [];
  gatesRule(board, mistakes);
  gateRules(board, mistakes);
  writesRule(board, mistakes);
  storyRules(board, mistakes);
  hiddenRules(board, mistakes);
  for (const [name, p] of board.workflows) {
    workflowRules(board, name, p, mistakes);
    warnings.push(...unguarded(name, p, board), ...neverBack(name, p));
  }
  return { mistakes, warnings };
}
