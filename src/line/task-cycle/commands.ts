/** A step with `run`: the named commands one after another, each checked against the allow list first. */
import { failingText, lintRuns, runCheck, type CheckRun } from "../../run/blocks/check/checks.js";
import { cannotAnalyse, directImporters, relatedCommand, relatedSources } from "../../run/blocks/check/related-files.js";
import { changedFiles, splitFileCommand } from "../../run/blocks/check/test-files.js";
import { checkAllowed } from "../../run/core/config/allow-list.js";
import { TASK_VERIFY } from "../switchboard/words.js";
import { ownerMark } from "./machine.js";
import type { CommandRecord, Run, StepResult } from "./types.js";

/**
 * A text with `{files}`, as the old driver fills it: the test files that import a changed source file directly, or the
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
  const changed = changedFiles(dir, run.base);
  return text.includes("{files}") ? withFiles(dir, text, changed, run.config.testGlobs) : lintRuns(text, changed, run.config.lintMatch, dir);
}

function commandsOf(run: Run, name: string): string[] {
  const cmds = name === TASK_VERIFY ? [run.job.task.verify] : (run.commands.get(name) ?? []).flatMap((t) => filled(run, t));
  return cmds.map((c) => c.trim()).filter((c) => c !== "");
}

/** Why the command may not run; null when it may. */
function refusal(dir: string, cmd: string): string | null {
  const check = checkAllowed(dir, cmd);
  if (check.kind === "allowed") return null;
  return check.kind === "refused"
    ? `the allow list refused \`${cmd}\` (${check.why}); it did not run. Change the command, or add it to run.allowedCommands in .claude/gates.json`
    : `the allow list check failed for \`${cmd}\`: ${check.why}`;
}

/** How a command that ran ended the step; null when it is green. */
function verdict(run: Run, cmd: string, r: CheckRun): StepResult | null {
  if (r.aborted === true) return { outcome: "aborted", reason: `\`${cmd}\` was interrupted` };
  // A hang is the fault of the environment more often than of the code, so it uses no attempt (as in the old driver).
  if (r.timedOut === true) {
    const key = r.silent === true ? "checkSilentMin" : "checkTimeoutMin";
    return { outcome: "blocked", reason: `\`${cmd}\` ran over run.${key} (${run.config[key]} min) and was ended\n${r.tail}` };
  }
  if (r.exit === 0) return null;
  const text = r.failing !== undefined ? failingText(r.failing, r.tail) : r.tail;
  return { outcome: "red", reason: `\`${cmd}\` failed with exit code ${r.exit}\n${text}` };
}

export async function commandStep(run: Run, names: string[]): Promise<StepResult> {
  const { projectDir: dir, signal } = run.job;
  const { checkTimeoutMin, checkSilentMin } = run.config;
  const commands: CommandRecord[] = [];
  for (const name of names) {
    const cmds = commandsOf(run, name);
    if (cmds.length === 0) commands.push({ name, cmd: "", exit: null });
    for (const cmd of cmds) {
      const why = refusal(dir, cmd);
      if (why !== null) return { outcome: "blocked", reason: why, commands };
      const r = await runCheck(cmd, dir, checkTimeoutMin * 60_000, signal, { AGENT_STACK_OWNER: ownerMark(run.job.task.id) }, undefined, checkSilentMin * 60_000);
      commands.push({ name, cmd, exit: r.exit });
      const end = verdict(run, cmd, r);
      if (end !== null) return { ...end, commands };
    }
  }
  return { outcome: "ok", commands };
}
