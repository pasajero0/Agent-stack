/** What is wrong with a command name that a step (`run`) or the story file (`atEnd`) uses: the one place that decides it. */
import type { Board } from "./types.js";
import { isBuiltIn } from "./words.js";

export type CommandFault = "built-in" | "missing" | "empty";

/**
 * Null when the name is a filled command of gates.json, or when the commands are unknown (gates.json cannot be read: the gates rule
 * says so). `built-in` is a fault only for a place that wants a command of gates.json; a step may run a built-in name.
 */
export function commandFault(board: Board, name: string): CommandFault | null {
  if (isBuiltIn(name)) return "built-in";
  if (board.gatesProblem !== undefined) return null;
  const texts = board.commands.get(name);
  if (texts === undefined) return "missing";
  return texts.some((t) => t.trim() !== "") ? null : "empty";
}

/** The names of the commands of gates.json, for the line that says what it has. */
export const commandNames = (board: Board): string => [...board.commands.keys()].join(", ") || "none";
