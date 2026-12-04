/**
 * Reading the result of one Claude call: the stream events, the last `result` event, and how the call ended.
 * Spec: docs/specs/v04/SPEC.md — "Result fields the driver reads", AC-32, AC-35..38, AC-62, AC-78.
 */
import { isRecord } from "../../utils/is-record.js";
import type { CallOutcome } from "./types.js";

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

/** The longest denial line, with its "permission denied: " prefix (AC-32). */
export const DENIAL_MAX = 120;
const PREFIX = "permission denied: ";

/** One short line per denial, prefix included: the tool and its file path or command, never the whole input (AC-32). */
export function denialLine(d: unknown): string {
  let text: string;
  if (typeof d === "string") text = d;
  else if (isRecord(d)) {
    const name = typeof d["tool_name"] === "string" ? d["tool_name"] : "tool";
    const input = isRecord(d["tool_input"]) ? d["tool_input"] : {};
    const target = [input["file_path"], input["command"], input["path"], input["pattern"]].find((v) => typeof v === "string");
    text = `${name} ${typeof target === "string" ? target : JSON.stringify(input)}`;
  } else text = JSON.stringify(d);
  const line = text.replace(/\s+/g, " ").trim();
  const room = DENIAL_MAX - PREFIX.length;
  return PREFIX + (line.length <= room ? line : `${line.slice(0, room - 1)}…`);
}

const CONNECTION_WORDS =
  /connect|proxy|ERR_PROXY_TUNNEL|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network/i;

/** Q1: the result text of a call that could not reach the API: `API Error:` and a word of a connection failure. */
export function isNetworkFailure(text: string): boolean {
  return text.startsWith("API Error:") && CONNECTION_WORDS.test(text);
}

/**
 * Q1: the name of a call outcome as the stats count it (`CallKind`): `turns` is `max-turns`; a call the driver
 * stopped (`timeout`, `aborted`, `quiet`) is `killed`.
 */
export function statsKind(kind: CallOutcome["kind"] | string): string {
  switch (kind) {
    case "turns":
      return "max-turns";
    case "timeout":
    case "aborted":
    case "quiet":
      return "killed";
    default:
      return kind;
  }
}

/** Classifies a parsed result by `subtype`, `is_error` and `num_turns`. */
export function classify(result: Record<string, unknown>, validate?: (v: unknown) => string | null): CallOutcome {
  const num = (k: string): number => {
    const v = result[k];
    return typeof v === "number" && Number.isFinite(v) ? v : 0;
  };
  const turns = num("num_turns");
  const rawCost = result["total_cost_usd"];
  const costUsd = typeof rawCost === "number" && Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : null;
  const subtype = typeof result["subtype"] === "string" ? result["subtype"] : "";
  const isError = result["is_error"] === true;

  if (subtype === "error_max_budget_usd") return { kind: "budget", message: "the dollar fuse was reached", costUsd, turns };
  const resultText = typeof result["result"] === "string" ? result["result"] : "";
  if (isError && turns <= 1 && isNetworkFailure(resultText)) {
    return { kind: "infra", message: resultText, costUsd, network: true };
  }
  if (isError && turns === 0) {
    const detail = typeof result["result"] === "string" ? `: ${result["result"]}` : "";
    return { kind: "infra", message: `claude failed before its first turn (${subtype || "no subtype"})${detail}`, costUsd };
  }
  switch (subtype) {
    case "error_max_turns":
      return { kind: "turns", message: `stopped at max turns (${turns})`, costUsd, turns };
    case "error_during_execution":
      return { kind: "exec-error", message: `error during execution after ${turns} turns`, costUsd, turns };
    case "error_max_structured_output_retries":
      return { kind: "schema", message: "output did not match the schema after retries", costUsd, turns };
    case "success": {
      if (isError) return { kind: "exec-error", message: `is_error after ${turns} turns`, costUsd, turns };
      const output = result["structured_output"];
      if (output === undefined || output === null) {
        return { kind: "schema", message: "no structured_output in the result", costUsd, turns };
      }
      const err = validate ? validate(output) : null;
      if (err !== null) return { kind: "schema", message: `structured_output does not match: ${err}`, costUsd, turns };
      const raw = result["permission_denials"];
      const denials = Array.isArray(raw) ? raw.map(denialLine) : [];
      return { kind: "ok", output, costUsd, denials, turns };
    }
    default:
      return { kind: "infra", message: `unknown result subtype "${subtype}"`, costUsd };
  }
}
