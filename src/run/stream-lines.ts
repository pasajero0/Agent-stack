/**
 * Pure parsers of a claude stream: whole lines out of chunks, and one line per tool a role starts.
 * Spec: docs/specs/v04/SPEC.md, AC-78. Moved out of engine/progress.ts so `claude.ts` does not import the step machine.
 */
import { isRecord } from "../utils/is-record.js";

/** The longest tool target shown, `…` included (AC-78). */
export const TARGET_MAX = 80;

/** `   · <tool> <target>`: the file path, the command or the pattern, on one line and cut to 80 (AC-78). */
export function toolLine(name: string, input: unknown): string {
  const i = isRecord(input) ? input : {};
  const raw = [i["file_path"], i["notebook_path"], i["command"], i["pattern"], i["path"]].find((v) => typeof v === "string");
  if (typeof raw !== "string" || raw.trim() === "") return `   · ${name}`;
  return `   · ${name} ${cutTarget(raw)}`;
}

/** Text on one line and cut to 80, `…` included (AC-78). */
export function cutTarget(raw: string): string {
  const one = raw.replace(/\s+/g, " ").trim();
  return one.length <= TARGET_MAX ? one : `${one.slice(0, TARGET_MAX - 1)}…`;
}

/** The tool lines in one stream event of `claude -p --output-format stream-json` (AC-78); none for other events. */
export function toolLines(event: unknown): string[] {
  if (!isRecord(event) || event["type"] !== "assistant") return [];
  const msg = event["message"];
  const content = isRecord(msg) ? msg["content"] : undefined;
  if (!Array.isArray(content)) return [];
  const out: string[] = [];
  for (const c of content) {
    if (isRecord(c) && c["type"] === "tool_use" && typeof c["name"] === "string") out.push(toolLine(c["name"], c["input"]));
  }
  return out;
}

/** Splits a growing stdout into whole lines; `push` returns the lines a chunk completed. */
export function lineSplitter(): { push: (chunk: string) => string[]; rest: () => string } {
  let buf = "";
  return {
    push(chunk) {
      buf += chunk;
      const parts = buf.split("\n");
      buf = parts.pop() ?? "";
      return parts;
    },
    rest: () => buf,
  };
}
