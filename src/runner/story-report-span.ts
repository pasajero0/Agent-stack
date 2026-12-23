/** The code span of the story report: the one way a text of a role, a plan or a human enters the Markdown. */
import { oneLine } from "../utils/one-line.js";

/** A quote: one code span on one line. Each line break and control character is a space; the fence has one more backtick than the longest row in the text. Nothing is cut. */
export function span(text: string): string {
  const flat = oneLine(text);
  const longest = Math.max(0, ...(flat.match(/`+/g) ?? []).map((m) => m.length));
  const fence = "`".repeat(longest + 1);
  const pad = /^[` ]|[` ]$/.test(flat) || flat === "" ? " " : "";
  return `${fence}${pad}${flat}${pad}${fence}`;
}
