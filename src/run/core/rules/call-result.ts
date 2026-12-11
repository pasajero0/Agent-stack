/**
 * Classifying the parsed `result` event of one Claude call: how the call ended, and its name in the stats.
 * Pure: reads a plain object. Spec: docs/specs/v04/SPEC.md, AC-32, AC-35..38, AC-62.
 */
import { isRecord } from "../../../utils/is-record.js";
import type { CallOutcome } from "../types/types-call.js";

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
function isNetworkFailure(text: string): boolean {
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
