/** The lines of `agent-stack switchboard` that say which workflows, and the story, have no money limit. */
import type { Board } from "./types.js";

const line = (file: string, names: string): string =>
  `warning: ${file}: no limitUsd in ${names}: the runner sets no money limit for them; add "limitUsd": <dollars>`;

/** One line for the workflows with no `limitUsd` (in the order of the file), one for the story when it has none; none when all have a limit. */
export function limitHintLines(board: Board): string[] {
  const out: string[] = [];
  const names = [...board.workflows].filter(([, w]) => w.limitUsd === undefined).map(([name]) => name);
  if (names.length > 0) out.push(line(board.files.workflows, names.join(", ")));
  if (board.story !== null && board.story.limitUsd === undefined && board.files.story !== undefined) out.push(line(board.files.story, "story"));
  return out;
}
