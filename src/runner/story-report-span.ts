/** The code span of the story report: the one way a text of a role, a plan or a human enters the Markdown. */
import { oneLine } from "../utils/one-line.js";

/** The length of the longest row of backticks; a loop, because a spread of 500 000 rows fails. */
function longestRow(text: string): number {
  let longest = 0;
  for (const m of text.matchAll(/`+/g)) if (m[0].length > longest) longest = m[0].length;
  return longest;
}

/** A quote: one code span on one line. Each line break and control character is a space; the fence has one more backtick than the longest row in the text. Nothing is cut. */
export function span(text: string): string {
  const flat = oneLine(text);
  const fence = "`".repeat(longestRow(flat) + 1);
  const pad = /^[` ]|[` ]$/.test(flat) || flat === "" ? " " : "";
  return `${fence}${pad}${flat}${pad}${fence}`;
}
