import { describe, expect, it } from "vitest";
import { answerLine } from "../../src/journal/journal.js";
import type { Answer } from "../../src/runner/types.js";
import type { StopName } from "../../src/switchboard/words.js";

const job = { task: { id: "1" }, workflow: "implement" };
const basis = { guaranteed: true, switchboard: null };

const stop = (name: StopName): Answer => ({ kind: "stop", name, questions: [], reason: "r", steps: [], warnings: [], ...basis });
const lineOf = (answer: Exclude<Answer, { kind: "refused" }>): Record<string, unknown> => answerLine(job, answer) as Record<string, unknown>;

describe("answer line: stop kind", () => {
  it("budget1 AC-3: a stop answer line says its kind; done and aborted have no stopKind", () => {
    const expected: Record<StopName, string> = { "attempts-used": "error", blocked: "error", "cost-limit": "error", "old-test": "question", norms: "question" };
    for (const [name, kind] of Object.entries(expected) as [StopName, string][]) {
      const line = lineOf(stop(name) as Exclude<Answer, { kind: "refused" }>);
      expect(line.stopKind).toBe(kind);
      expect(line.name).toBe(name);
    }
    const done = lineOf({ kind: "done", commit: null, steps: [], warnings: [], ...basis });
    expect("stopKind" in done).toBe(false);
    const aborted = lineOf({ kind: "aborted", steps: [], warnings: [], ...basis });
    expect("stopKind" in aborted).toBe(false);
  });
});
