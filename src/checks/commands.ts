/** A step with `run`: the named commands one after another, each checked against the allow list first. */
import { checkWallOf, failingText, lintRuns, runCheck } from "./run-check.js";
import { cannotAnalyse, directImporters, relatedCommand, relatedSources } from "./related-files.js";
import { changedFiles, splitFileCommand } from "./test-files.js";
import { checkAllowed } from "../guards/allow-list.js";
import { NORMS, PLAN_CHECK, TASK_VERIFY } from "../switchboard/words.js";
import { ownerMark } from "../guards/machine.js";
import { healthMissing, HEALTH_SCRIPT, normsEnd, type HealthRun } from "./norms.js";
import { runHealth } from "./norms-run.js";
import { planCheck } from "./plan-check.js";
import { seenFrom, stepNames } from "./step-commands.js";
import type { CommandRecord, Run, StepResult } from "../runner/types.js";
import { fresh, noted } from "../guards/writes.js";

/**
 * A text with `{files}`: it is filled with the test files that import a changed source file directly, or the
 * changed source files when their imports cannot be read. Several commands when one is too long for the allow list;
 * none when there is no file.
 */
function withFiles(dir: string, text: string, changed: string[], testGlobs: string[]): string[] {
  const sources = relatedSources(changed, testGlobs);
  const files = cannotAnalyse(dir, sources) === null ? directImporters(dir, sources, testGlobs) : sources;
  return splitFileCommand((some) => relatedCommand(text, some), files);
}

/** The commands one text of gates.json stands for: `{files}` and `{file}` are filled from the changed files. */
function filled(run: Run, text: string): string[] {
  const dir = run.job.projectDir;
  if (!text.includes("{file")) return [text];
  const changed = changedFiles(dir, seenFrom(run));
  return text.includes("{files}") ? withFiles(dir, text, changed, run.config.testGlobs) : lintRuns(text, changed, run.config.lintMatch, dir);
}

function commandsOf(run: Run, name: string): string[] {
  if (name === NORMS) return [HEALTH_SCRIPT];
  const cmds = name === TASK_VERIFY ? [run.job.task.verify] : (run.commands.get(name) ?? []).flatMap((t) => filled(run, t));
  return cmds.map((c) => c.trim()).filter((c) => c !== "");
}

/** Why the command may not run; null when it may. */
export function refusal(dir: string, cmd: string): string | null {
  const check = checkAllowed(dir, cmd);
  if (check.kind === "allowed") return null;
  return check.kind === "refused"
    ? `the allow list refused \`${cmd}\` (${check.why}); it did not run. Change the command, or add it to run.allowedCommands in .claude/gates.json`
    : `the allow list check failed for \`${cmd}\`: ${check.why}`;
}

/** How a command that ran ended the step; null when it is green. `notes` get what a green end has to say (an accepted norm). */
function verdict(run: Run, r: HealthRun, ran: { cmd: string; name: string }, notes: string[]): StepResult | null {
  const { cmd, name } = ran;
  if (r.aborted === true) return { outcome: "aborted", reason: `\`${cmd}\` was interrupted` };
  // A hang is the fault of the environment more often than of the code, so it uses no attempt.
  if (r.timedOut === true) {
    const key = r.silent === true ? "checkSilentMin" : "checkTimeoutMin";
    return { outcome: "blocked", reason: `\`${cmd}\` ran over run.${key} (${run.config[key]} min) and was ended\n${r.tail}` };
  }
  if (r.exit === 0) return null;
  if (name === NORMS) return normsEnd(run, r, notes);
  const text = r.failing !== undefined ? failingText(r.failing, r.tail) : r.tail;
  return { outcome: "red", reason: `\`${cmd}\` failed with exit code ${r.exit}\n${text}` };
}

/** The plan of the run, judged by code: blocked when the environment is at fault, red with one line for each problem, or ok. */
function planStep(run: Run, commands: CommandRecord[]): StepResult {
  const { blocked, problems } = planCheck(run.job.projectDir, run.base, run.workflows);
  const bad = blocked.length > 0 || problems.length > 0;
  commands.push({ name: PLAN_CHECK, cmd: PLAN_CHECK, exit: bad ? 1 : 0 });
  if (blocked.length > 0) return { outcome: "blocked", reason: blocked.join("\n"), commands };
  return problems.length === 0 ? { outcome: "ok", commands } : { outcome: "red", reason: problems.join("\n"), commands };
}

/** One command: the health script keeps its whole output, so that every broken line is read; any other command keeps its last lines. */
function runOne(run: Run, name: string, cmd: string): Promise<HealthRun> {
  const { projectDir: dir, signal } = run.job;
  const { checkTimeoutMin, checkSilentMin } = run.config;
  const owner = ownerMark(run.job.task.id);
  const wall = checkWallOf(run.wall, dir);
  if (name === NORMS) return runHealth(dir, { timeoutMin: checkTimeoutMin, silentMin: checkSilentMin, signal, owner, ...(wall ? { wall } : {}) });
  return runCheck(cmd, dir, checkTimeoutMin * 60_000, signal, { AGENT_STACK_OWNER: owner }, undefined, checkSilentMin * 60_000, wall);
}

/** One name of the `run` list: null when it is green, else the end of the step. `notes` get what a green end has to say. */
async function runName(run: Run, name: string, commands: CommandRecord[], notes: string[]): Promise<StepResult | null> {
  const { projectDir: dir } = run.job;
  if (name === PLAN_CHECK) {
    const planned = planStep(run, commands);
    return planned.outcome === "ok" ? null : planned;
  }
  const missing = name === NORMS ? healthMissing(dir) : null;
  if (missing !== null) return { ...missing, commands: [...commands, { name, cmd: HEALTH_SCRIPT, exit: null }] };
  const cmds = commandsOf(run, name);
  if (cmds.length === 0) commands.push({ name, cmd: "", exit: null });
  for (const cmd of cmds) {
    // The health script is part of the harness, not a command of the project: the allow list is for what a role or a file names.
    const why = name === NORMS ? null : refusal(dir, cmd);
    if (why !== null) return { outcome: "blocked", reason: why, commands };
    const r = await runOne(run, name, cmd);
    commands.push({ name, cmd, exit: r.exit });
    const end = verdict(run, r, { cmd, name }, notes);
    if (end !== null) return { ...end, commands };
  }
  return null;
}

export async function commandStep(run: Run, names: string[]): Promise<StepResult> {
  const commands: CommandRecord[] = [];
  const notes: string[] = [];
  for (const name of stepNames(names, run.job)) {
    const end = await runName(run, name, commands, notes);
    if (end !== null) return end;
  }
  return { outcome: "ok", commands, ...noted(fresh(run, notes)) };
}
