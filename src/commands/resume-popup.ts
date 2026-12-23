/** `agent-stack resume --popup`: the yes of a human came in the popup of Claude Code, so no question is asked; the words of its refusals. */
import { commandName } from "../shared/command.js";
import { shellWord } from "../shared/shell-word.js";
import type { ResumeOptions } from "../runner/resume-checks.js";

/** Which resume: the run id and what the human gave. */
export interface Call {
  id: string;
  options: ResumeOptions;
}

const RULE_FILE_ALONE = "--rule-file goes only with --popup; in your own terminal, run the resume without --rule-file and answer yes to the changed rule files";

/** The refusal line of `--rule-file` without `--popup`; null when it is not the case. */
export const ruleFileAlone = (o: Pick<ResumeOptions, "popup" | "ruleFile">): string | null => ((o.ruleFile ?? []).length > 0 && o.popup !== true ? RULE_FILE_ALONE : null);

/** How the yes came, for the plan of the resume. */
export const byOf = (o: Pick<ResumeOptions, "popup">): "popup" | "terminal" => (o.popup === true ? "popup" : "terminal");

/** The command that a human types for a popup resume with exactly these rule files (answer A9). */
function popupCommand(call: Call, files: string[]): string {
  const o = call.options;
  const words = [
    ...(o.comment === undefined ? [] : ["--comment", o.comment]),
    ...o.allowTest.flatMap((p) => ["--allow-test", p]),
    ...(o.acceptNorm === undefined ? [] : ["--accept-norm", o.acceptNorm]),
    ...(o.moreUsd === undefined ? [] : ["--more-usd", o.moreUsd]),
    ...[...files].sort().flatMap((p) => ["--rule-file", p]),
  ];
  return [commandName(), "resume", call.id, ...words.map(shellWord), "--popup"].join(" ");
}

/** With `--popup` nothing is asked: the yes was given in the popup. It holds only for exactly the changed rule files. Null when it holds. */
export function popupYes(call: Call, files: string[]): string[] | null {
  const given = [...new Set(call.options.ruleFile ?? [])].sort();
  const changed = [...files].sort();
  if (given.length === changed.length && given.every((f, i) => f === changed[i])) return null;
  return [`the changed rule files are not the --rule-file paths; run: ${popupCommand(call, files)}`];
}
