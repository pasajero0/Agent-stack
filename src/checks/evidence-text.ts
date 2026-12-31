/** The text of the evidence file of a story (pure). */

/** The name of the evidence file, beside the journal of the end run. */
export const EVIDENCE_FILE = "evidence.md";

/** The file text for no real run: the heading, a blank line and the one line. */
export const noneText = (line: string): string => `## Real run\n\n${line}\n`;
