/** The text of the evidence file of a story (pure). */
import { toolVersion } from "../shared/tool-version.js";

/** The name of the evidence file, beside the journal of the end run. */
export const EVIDENCE_FILE = "evidence.md";

/** The file text for no real run: the heading, a blank line and the one line. */
export const noneText = (line: string): string => `## Real run\n\n${line}\n`;

/** What the file says about a real run; every value comes from what the program ran. */
export interface EvidenceFacts {
  command: string;
  expected: number;
  /** The exit of the Show command, or why it has none. */
  exit: number | "time limit" | "not started";
  seconds: number;
  /** The sha of HEAD (40 characters). */
  commit: string;
  masked: number;
  /** `commands.build` and its exit; null when it is not set. */
  build: { command: string; exit: number | "time limit" } | null;
  /** The kept lines of the output. */
  output: string;
}

/** A fence of three backticks, or one more than the longest run of backticks in `text`. */
function fence(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
  return "`".repeat(Math.max(3, longest + 1));
}

/** The file text of a real run, in the order of the Contract. */
export function evidenceText(f: EvidenceFacts): string {
  const bar = fence(f.output);
  return [
    "## Real run",
    "",
    `Command: \`${f.command}\``,
    `Expected exit: ${f.expected} · exit: ${f.exit} · ${f.seconds} s · commit ${f.commit} · masked places: ${f.masked}`,
    ...(f.build === null ? [] : [`Build: \`${f.build.command}\` · exit ${f.build.exit}`]),
    `Written by agent-stack ${toolVersion()} from what it ran; no role wrote it.`,
    "",
    `${bar}text`,
    f.output,
    bar,
    "",
  ].join("\n");
}
