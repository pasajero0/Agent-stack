/** The trace of the calls of a run: one JSON line per tool line of a role, written as it happens; and what the call record says about tokens. */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../utils/is-record.js";
import type { Tokens } from "../task-cycle/types.js";

/** A tool line `   · Read a.ts` as the tool (`Read`) and the rest (`a.ts`, or "" when none). */
function splitLine(line: string): { tool: string; target: string } {
  const text = line.replace(/^\s*·\s*/, "");
  const at = text.indexOf(" ");
  return at === -1 ? { tool: text, target: "" } : { tool: text.slice(0, at), target: text.slice(at + 1) };
}

/** Appends one line to the trace file. It throws when the file cannot be written; the caller turns that into a warning. */
function appendTrace(file: string, entry: object): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The tokens of one call, from its record in `calls/`; null when the record has no usage or any of the four numbers is missing. */
export function tokensOfCall(callsDir: string, callNo: number, role: string): Tokens | null {
  try {
    const record: unknown = JSON.parse(readFileSync(join(callsDir, `${callNo}-${role}.json`), "utf8"));
    const result = isRecord(record) ? record["result"] : undefined;
    const usage = isRecord(result) ? result["usage"] : undefined;
    if (!isRecord(usage)) return null;
    const input = usage["input_tokens"];
    const output = usage["output_tokens"];
    const cacheRead = usage["cache_read_input_tokens"];
    const cacheWrite = usage["cache_creation_input_tokens"];
    if (!isCount(input) || !isCount(output) || !isCount(cacheRead) || !isCount(cacheWrite)) return null;
    return { input, output, cacheRead, cacheWrite };
  } catch {
    return null;
  }
}

/** What the calls of one step did: the tools they started and the tokens of their records. */
export interface Seen {
  tools: Record<string, number>;
  tokens: (Tokens | null)[];
}

/** Who made the call, for the lines of the trace. */
interface Who {
  step: string;
  attempt: number;
  role: string;
}

/**
 * The trace of a run in `file`. The function it gives makes the `onTool` of one call: it counts the tool in `seen` and writes the line at once.
 * A trace that cannot be written is one note for the run, put in `notes`, never an error.
 */
export function tracer(file: string): (who: Who, at: { call: number; callNo: number }, seen: Seen, notes: string[]) => (line: string) => void {
  let lost = false;
  return (who, at, seen, notes) => (line) => {
    const { tool, target } = splitLine(line);
    seen.tools[tool] = (seen.tools[tool] ?? 0) + 1;
    try {
      appendTrace(file, { time: new Date().toISOString(), ...who, call: at.call, callNo: at.callNo, tool, target });
    } catch (e) {
      if (lost) return;
      lost = true;
      notes.push(`the trace could not be written (${e instanceof Error ? e.message : String(e)})`);
    }
  };
}

/** The sum of the tokens of the calls of a step; null when no call was made or any call has none. */
export function sumTokens(parts: (Tokens | null)[]): Tokens | null {
  const all = parts.filter((p): p is Tokens => p !== null);
  if (all.length === 0 || all.length !== parts.length) return null;
  const add = (k: keyof Tokens): number => all.reduce((a, t) => a + t[k], 0);
  return { input: add("input"), output: add("output"), cacheRead: add("cacheRead"), cacheWrite: add("cacheWrite") };
}
