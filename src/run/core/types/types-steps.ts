/** The steps of a run (`agent-stack run`). Spec: docs/specs/v04/SPEC.md. */
// F1: this file imports nothing. `types.ts` and `types-modules.ts` import it; it imports neither, so no cycle.

/** The step a run is at. `implement:`, `checks:`, `review:`, `related:` and `commit:<task>` carry a task id. */
export type Next =
  | "scout"
  | "clarify"
  | "gate:answers"
  | "spec"
  | "gate:spec-merge"
  | "gate:spec-approve"
  | "plan"
  | "gate:plan-approve"
  | "base-check"
  | "gate:measure"
  | "gate:accept"
  | "gate:limit"
  | `implement:${string}`
  | `checks:${string}`
  | `review:${string}`
  | `related:${string}`
  | `commit:${string}`;
