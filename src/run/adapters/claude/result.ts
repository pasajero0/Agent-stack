/**
 * Reading the result of one Claude call: the stream events, the last `result` event, and how the call ended.
 * Spec: docs/specs/v04/SPEC.md — "Result fields the driver reads", AC-32, AC-35..38, AC-62, AC-78.
 */
import { isRecord } from "../../../utils/is-record.js";

/**
 * Q1: keeps `open` as the ids of the Bash tools the role started that have no `tool_result` yet. A `tool_use`
 * of an assistant event opens one; a `tool_result` of a user event closes it.
 */
export function trackBash(event: unknown, open: Set<string>): void {
  if (!isRecord(event)) return;
  const msg = event["message"];
  const content = isRecord(msg) ? msg["content"] : undefined;
  if (!Array.isArray(content)) return;
  for (const c of content) {
    if (!isRecord(c)) continue;
    if (event["type"] === "assistant" && c["type"] === "tool_use" && c["name"] === "Bash" && typeof c["id"] === "string") {
      open.add(c["id"]);
    } else if (event["type"] === "user" && c["type"] === "tool_result" && typeof c["tool_use_id"] === "string") {
      open.delete(c["tool_use_id"]);
    }
  }
}

/** Q1: the same tool call (name and input) this many times in a row is a loop. */
export const LOOP_REPEATS = 5;

/** Q1: the key of the last tool call and how many times in a row it was made. */
export interface RepeatState {
  key: string | null;
  count: number;
}

/**
 * Q1: counts the `tool_use` blocks of an assistant event against the last one. Returns the tool name each time a
 * streak reaches LOOP_REPEATS (once per streak: a sixth identical call returns nothing).
 */
export function trackRepeat(event: unknown, state: RepeatState): string[] {
  const found: string[] = [];
  if (!isRecord(event) || event["type"] !== "assistant") return found;
  const msg = event["message"];
  const content = isRecord(msg) ? msg["content"] : undefined;
  if (!Array.isArray(content)) return found;
  for (const c of content) {
    if (!isRecord(c) || c["type"] !== "tool_use") continue;
    const name = typeof c["name"] === "string" ? c["name"] : "tool";
    const key = `${name}\n${JSON.stringify(c["input"] ?? null)}`;
    state.count = key === state.key ? state.count + 1 : 1;
    state.key = key;
    if (state.count === LOOP_REPEATS) found.push(name);
  }
  return found;
}

/** The last event of type `result` in the stream; a line that is not JSON is skipped (AC-78). */
export function parseResult(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const text = (lines[i] ?? "").trim();
    if (!text) continue;
    try {
      const v: unknown = JSON.parse(text);
      if (isRecord(v) && v["type"] === "result") return v;
    } catch {
      // not JSON: skip
    }
  }
  return null;
}
