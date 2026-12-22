/** How one Claude call ended. This file imports nothing. */

export type CallOutcome =
  // costUsd is null when the cost is unknown: a killed call, or a result without total_cost_usd (AC-62).
  | { kind: "ok"; output: unknown; costUsd: number | null; denials: string[]; turns: number }
  // Q1: `network` is set when the call failed to reach the API (network or proxy); the engine waits and calls again.
  | { kind: "infra"; message: string; costUsd: number | null; network?: true }
  // Q1: the call printed nothing for `seconds` with no Bash tool open and was stopped.
  | { kind: "quiet"; message: string; costUsd: number | null; turns: number; seconds: number }
  | {
      kind: "turns" | "exec-error" | "timeout" | "aborted" | "budget" | "schema";
      message: string;
      costUsd: number | null;
      turns: number;
    };
