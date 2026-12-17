/** The hint of `agent-stack switchboard` for a command that the default leaves to the end of a story and the story file of the project does not. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { commandFault } from "./command-check.js";
import { defaultDir } from "./shape.js";
import { storyOf } from "./story.js";
import type { Board } from "./types.js";

/** The names of `atEnd` in the default story file of the package. */
function defaultAtEnd(): string[] {
  const story = storyOf(JSON.parse(readFileSync(join(defaultDir(), "story.json"), "utf-8")) as unknown);
  return story?.atEnd ?? [];
}

/** A filled command of gates.json: known, not built-in, not empty. */
const filled = (board: Board, name: string): boolean => board.commands.has(name) && commandFault(board, name) === null;

/**
 * One line for each filled command that the default has in `atEnd` and the story file of the project has not: a command that was
 * empty at `init` and was filled later. It is a hint, not a mistake: a human may want each task to run it. Nothing for a board with no story file.
 */
export function storyHintLines(board: Board): string[] {
  const story = board.story;
  const file = board.files.story;
  if (story === null || file === undefined) return [];
  return defaultAtEnd()
    .filter((n) => filled(board, n) && !story.atEnd.includes(n))
    .map((n) => `switchboard: the command "${n}" in gates.json is filled, and the default story file leaves it to the end; it is not in atEnd of ${file}, so each task of a story runs it — to leave it to the end, add "${n}" to atEnd of ${file} and to a step of the workflow "${story.end}"`);
}
