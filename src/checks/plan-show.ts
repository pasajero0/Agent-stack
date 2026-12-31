/** The Show line of a PLAN.md: the one command that shows the result of a story, written before the first task. */
import { checkAllowed } from "../guards/allow-list.js";
import { loadRunnerConfig } from "../switchboard/run-config.js";
import { globMatch } from "../utils/glob-match.js";
import { isTaskHeading } from "./plan-parse.js";
import { scan } from "./plan-verify.js";

export type ShowLine =
  | { kind: "command"; command: string; exit: number }
  | { kind: "none"; reason: string }
  | { kind: "missing" }
  | { kind: "bad"; problems: string[] };

const SHOW_LINE = /^\s*(?:[-*]\s+)?[*`]*Show[*`]*\s*:[*`]*\s*(.*)$/;
const FENCE = /^\s*```/;
const EXIT = /^(.*?)\s*\(exit\s+([^)]*)\)\s*$/;

/** A pair of backticks around the whole value is removed; so is the closing one when the line was in backticks. */
function unquote(value: string): string {
  const v = value.trim();
  const pair = /^`([^`]*)`$/.exec(v);
  if (pair !== null) return pair[1]!.trim();
  return /^[^`]*`$/.test(v) ? v.slice(0, -1).trim() : v;
}

/** The Show lines of the plan outside code fences, each with its place: before the first task heading, or inside a task. */
function showLines(markdown: string): { value: string; inTask: boolean }[] {
  const found: { value: string; inTask: boolean }[] = [];
  let fenced = false;
  let inTask = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (fenced) continue;
    else if (isTaskHeading(line)) inTask = true;
    else {
      const m = SHOW_LINE.exec(line);
      if (m !== null) found.push({ value: unquote(m[1] ?? ""), inTask });
    }
  }
  return found;
}

const bad = (...problems: string[]): ShowLine => ({ kind: "bad", problems });

function readValue(value: string): ShowLine {
  if (value === "") return bad("Show: the value is empty; write Show: <command>, or Show: none: <reason>");
  const none = /^none(?:\s*:\s*(.*))?$/i.exec(value);
  if (none !== null) {
    const reason = (none[1] ?? "").trim();
    return reason === "" ? bad("Show: none has no reason; write Show: none: <reason>") : { kind: "none", reason };
  }
  return readCommand(value);
}

function readCommand(value: string): ShowLine {
  const withExit = EXIT.exec(value);
  const code = withExit === null ? "0" : (withExit[2] ?? "").trim();
  if (!/^\d+$/.test(code) || Number(code) > 255) return bad(`Show: the exit "${code}" is not a whole number from 0 to 255; write (exit <n>) with such a number, or leave it out`);
  const command = (withExit === null ? value : (withExit[1] ?? "")).trim();
  return command === "" ? bad("Show: the command is empty; write Show: <command>") : { kind: "command", command, exit: Number(code) };
}

/** What the plan says in its Show line, read outside code fences. */
export function showLine(markdown: string): ShowLine {
  const lines = showLines(markdown);
  if (lines.length === 0) return { kind: "missing" };
  if (lines.length > 1) return bad(`Show: the plan has ${lines.length} Show lines; write one line Show: <command> before the first task`);
  if (lines[0]!.inTask) return bad("Show: the Show line is inside a task; move it before the first task");
  return readValue(lines[0]!.value);
}

/** The command starts with the test command of the project, or has a word that is a test file. */
function isTestCommand(command: string, words: string[], config: ReturnType<typeof loadRunnerConfig>): boolean {
  const prefixes = [config.commands.test, config.commands.testFile ?? ""].filter((p) => p !== "");
  if (prefixes.some((p) => command === p || command.startsWith(`${p} `))) return true;
  return words.some((w) => config.testGlobs.some((g) => globMatch(g, w.replace(/^\.\//, ""))));
}

/** The problems of the Show line, each one line that starts `Show: `; `blocked` is a fault of the environment. `_entries` is the allow list of the project. */
export function showProblems(dir: string, markdown: string, _entries: string[]): { problems: string[]; blocked: string[] } {
  const shown = showLine(markdown);
  if (shown.kind === "bad") return { problems: shown.problems, blocked: [] };
  if (shown.kind === "missing") return { problems: ["Show: the plan has no Show line; write one line Show: <command> before the first task, or Show: none: <reason>"], blocked: [] };
  if (shown.kind === "none") return { problems: [], blocked: [] };
  const { command } = shown;
  const { words, operators } = scan(command);
  if (operators.length > 0) return { problems: [`Show: "${command}" is more than one plain command (it has ${operators.join(", ")}); write one command`], blocked: [] };
  const allowed = checkAllowed(dir, command);
  if (allowed.kind === "refused") return { problems: [`Show: "${command}" is not allowed (${allowed.why}); use a command of run.allowedCommands in .claude/gates.json`], blocked: [] };
  if (allowed.kind === "failed") return { problems: [], blocked: [`the allow list check failed for "${command}": ${allowed.why}`] };
  if (isTestCommand(command, words, loadRunnerConfig(dir))) return { problems: [`Show: "${command}" is a test command; write a command that shows the result, not one that runs the tests`], blocked: [] };
  return { problems: [], blocked: [] };
}
