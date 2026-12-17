// The runner side of the eval (brief 22): the `runner` object of task.json and what one try of `agent-stack start`
// left behind. Plain Node ESM, built-ins only.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { crashText } from "./common.mjs";

/** The stops of the runner: the same list as `STOP_NAMES` in src/switchboard/words.ts (a test compares the two). */
export const STOP_NAMES = ["attempts-used", "old-test", "blocked", "norms"];

/** The start of the warning of a done run that left changed files; the line in src/runner/cycle.ts (a test ties the two). */
export const NOT_COMMITTED = "changed files are not committed";

const RUNNER_KEYS = ["workflow", "expect", "check"];
const isText = (v) => typeof v === "string" && v.trim() !== "";

/** The words of `expect`: `done`, or `stop <name>` with the name of a stop. */
const expectOk = (v) => v === "done" || (typeof v === "string" && v.startsWith("stop ") && STOP_NAMES.includes(v.slice(5)));

/** Every problem of the `runner` object of the task at `at`, as lines; `value` is what task.json holds (absent: undefined). */
export function runnerProblems(at, value, needed) {
  if (value === undefined) return needed ? [`${at}: runner: missing (needed with --runner)`] : [];
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [`${at}: runner: must be an object`];
  const problems = [];
  if (!Object.hasOwn(value, "expect")) problems.push(`${at}: runner.expect: missing`);
  else if (!expectOk(value.expect)) {
    problems.push(`${at}: runner.expect: must be done or stop <name>, with a name from: ${STOP_NAMES.join(", ")}`);
  }
  if (Object.hasOwn(value, "workflow") && !(isText(value.workflow) && /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(value.workflow))) {
    problems.push(`${at}: runner.workflow: must be a workflow name`);
  }
  if (Object.hasOwn(value, "check") && !isText(value.check)) problems.push(`${at}: runner.check: must be a command`);
  for (const key of Object.keys(value)) {
    if (!RUNNER_KEYS.includes(key)) problems.push(`${at}: runner: unknown key ${key.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?")}`);
  }
  return problems;
}

/** What a try of the runner runs and expects: the defaults of the object filled in. */
export function runnerSpec(task) {
  const r = task.runner;
  return { workflow: r.workflow ?? "task", expect: r.expect, check: r.check ?? task.check };
}

/** The run folders of the runner in the temp copy `dir`: their names. */
export function runFolders(dir) {
  try {
    return readdirSync(join(dir, ".claude", "tmp", "workflow-runs"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

/**
 * The lines of the journal of one run folder: `{ lines }`, or `{ error }` when it is missing or has a broken line.
 * With `partial`, a last row with no newline that is not JSON (a line still being written) is left out, not an error.
 */
export function readJournal(dir, id, partial = false) {
  let text;
  try {
    text = readFileSync(join(dir, ".claude", "tmp", "workflow-runs", id, "journal.jsonl"), "utf8");
  } catch {
    return { error: "no journal" };
  }
  const lines = [];
  const rows = text.split("\n");
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].trim() === "") continue;
    try {
      const line = JSON.parse(rows[i]);
      if (line === null || typeof line !== "object" || Array.isArray(line)) throw new Error("not an object");
      lines.push(line);
    } catch {
      if (partial && i === rows.length - 1 && !text.endsWith("\n")) continue;
      return { error: `broken line ${i + 1} in the journal` };
    }
  }
  return { lines };
}

/**
 * The sum of the costs of the role steps, how many role steps have no cost, and how many role calls were seen.
 * A role step with `calls: null` is one that threw with no word from the call (the runner cannot tell whether a model
 * was called): its cost is unknown, and it is no call that was seen.
 */
export function costOf(steps) {
  const roleSteps = steps.filter((l) => typeof l.role === "string");
  const known = roleSteps.filter((l) => typeof l.cost === "number" && Number.isFinite(l.cost));
  return {
    costUsd: known.reduce((sum, l) => sum + l.cost, 0),
    costUnknownCalls: roleSteps.length - known.length,
    roleCalls: roleSteps.reduce((sum, l) => sum + (Number.isInteger(l.calls) ? l.calls : 0), 0),
  };
}

/** What the program said about a stop of its own: the refusal with its reasons (the `- ` lines), the abort or the error, else the crash text. */
function exitText(r) {
  const lines = r.stdout.split("\n");
  const at = lines.findIndex((l) => /^(refused|aborted|error)\b/.test(l));
  if (at < 0) return crashText(r);
  const reasons = [];
  for (const l of lines.slice(at + 1)) {
    if (!l.startsWith("- ")) break;
    reasons.push(l.slice(2).trim());
  }
  return reasons.length === 0 ? lines[at] : `${lines[at]}: ${reasons.join("; ")}`;
}

/** Why a done run is no pass: it had no guarantees, or it left changed files that are not committed; null when neither. */
function doneProblem(answer) {
  const warnings = Array.isArray(answer.warnings) ? answer.warnings.filter((w) => typeof w === "string") : [];
  if (answer.guaranteed === false) return warnings[0] ?? "the run has no guarantees";
  return warnings.find((w) => w.startsWith(`${NOT_COMMITTED}: `)) ?? null;
}

/**
 * The outcome of one try of `agent-stack start` in `dir`, from its exit code `r.code` and the journal of its one run
 * folder: `done`, `stop <name>`, or an error with the reason. An exit code that does not fit the answer is an error.
 */
export function readRunnerOutcome(dir, r) {
  const folders = runFolders(dir);
  const journal = folders.length === 1 ? readJournal(dir, folders[0]) : { error: null };
  const steps = (journal.lines ?? []).filter((l) => l.type === "step");
  const { roleCalls, ...cost } = costOf(steps);
  const base = { runId: folders.length === 1 ? folders[0] : null, ...cost, error: null };
  const error = (text) => ({ ...base, outcome: "error", error: text });
  if (r.code !== 0 && r.code !== 3) return error(exitText(r));
  if (folders.length !== 1) return error(folders.length === 0 ? "no run folder" : "more than one run folder");
  if (journal.lines === undefined) return error(journal.error);
  const answer = journal.lines.findLast((l) => l.type === "answer");
  if (answer === undefined) return error("no answer line in the journal");
  if (answer.kind === "aborted") return error("aborted");
  const fits = (answer.kind === "done" && r.code === 0) || (answer.kind === "stop" && r.code === 3);
  if (!fits) return error(`exit ${r.code} does not fit the answer ${answer.kind}`);
  if (roleCalls === 0) return error("no role call was made");
  const problem = answer.kind === "done" ? doneProblem(answer) : null;
  if (problem !== null) return error(problem);
  return { ...base, outcome: answer.kind === "done" ? "done" : `stop ${answer.name}` };
}
