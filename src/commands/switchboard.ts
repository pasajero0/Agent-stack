/**
 * `agent-stack switchboard [--diagram]`: reads `.agents/switchboard/switchboard.json` and the workflows and roles files it names, names every
 * mistake, and prints one line per workflow, or with --diagram the Mermaid text. It only reads; it writes no file.
 */
import { laterCommandLines } from "../claude/switchboard-missing.js";
import { outOf } from "../utils/out-of.js";
import { drawBoard, gatedName } from "../switchboard/diagram.js";
import { limitHintLines } from "../switchboard/limit-hint.js";
import { loadBoard } from "../switchboard/load.js";
import { checkRules } from "../switchboard/rules.js";
import { storyHintLines } from "../switchboard/story-hint.js";
import { storyLine } from "../switchboard/story.js";
import type { Board, Warning } from "../switchboard/types.js";

export interface SwitchboardOptions {
  diagram?: boolean;
}

export interface SwitchboardIo {
  projectDir?: string;
  out?: (line: string) => void;
}

function refuse(out: (line: string) => void, mistakes: string[]): 1 {
  for (const m of mistakes) out(m);
  return 1;
}

export async function switchboardCommand(options: SwitchboardOptions, io: SwitchboardIo = {}): Promise<0 | 1> {
  const out = outOf(io);
  const dir = io.projectDir ?? process.cwd();
  const { board, mistakes } = loadBoard(dir);
  const found = board === null ? { mistakes: [], warnings: [] } : checkRules(board);
  const all = [...mistakes, ...found.mistakes];
  if (board === null || all.length > 0) return refuse(out, all);
  if (options.diagram === true) {
    for (const l of drawBoard(board, found.warnings)) out(l);
    return 0;
  }
  printBoard(board, found.warnings, dir, out);
  return 0;
}

/** One line per workflow, the line of the story when there is one, the warnings, then the hints for commands that were filled later. */
function printBoard(board: Board, warnings: Warning[], dir: string, out: (line: string) => void): void {
  for (const [name, p] of board.workflows) out(`${gatedName(name, board.gates.get(name))}: ${p.steps.map((s) => s.step).join(" → ")}`);
  if (board.story !== null) out(storyLine(board.story));
  for (const w of warnings) out(`warning: ${board.files.workflows}: ${w.workflow}: ${w.text}`);
  limitHintLines(board).forEach(out);
  laterCommandLines(dir).forEach(out);
  storyHintLines(board).forEach(out);
}
