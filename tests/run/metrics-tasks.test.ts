import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { metricsCommand } from "../../src/commands/metrics.js";
import type { Cell } from "../../src/run/reports/metrics/csv.js";
import { RUNS_COLUMNS, runsRows } from "../../src/run/reports/metrics/runs-table.js";
import { TASKS_COLUMNS, tasksRows } from "../../src/run/reports/metrics/tasks-table.js";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const ID = "r-20261120-101500";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics-tasks-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const at = (sec: number): string => new Date(Date.parse("2026-11-20T10:00:00.000Z") + sec * 1000).toISOString();
const step = (name: string, from: number, to: number) => ({ step: name, start: at(from), end: at(to) });

const task = (id: string, attempts: number, commit: string | null): RunFile["tasks"][number] => ({
  id, taskBase: null, attempts, blockingCount: null, lastFeedback: null, checks: [], notes: [],
  allowedChanges: [], pendingChanges: [], commit,
});

function run(over: Partial<RunFile> = {}): RunFile {
  return {
    id: ID, description: "d", mode: "task", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

function putRun(body: RunFile): string {
  const d = join(dir, ".claude", "tmp", "runs", body.id);
  mkdirSync(join(d, "calls"), { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...body, names: "jira" }));
  return d;
}

function putCall(d: string, n: number, role: string, model: string, cost: number | null, output: unknown): void {
  const result = {
    type: "result", subtype: "success", is_error: false, num_turns: 1, structured_output: output,
    ...(cost === null ? {} : { total_cost_usd: cost }),
  };
  writeFileSync(join(d, "calls", `${n}-${role}.json`), JSON.stringify({ argv: ["claude", "--model", model], exitCode: 0, outcome: "ok", result }));
}

function putLog(d: string, lines: [number, string, string][]): void {
  writeFileSync(join(d, "progress.log"), lines.map(([sec, s, text]) => `${at(sec)}\t${s}\t${text}\n`).join(""));
}

const verdict = (over: Record<string, unknown> = {}) => ({ spec: "pass", quality: "pass", verifyProves: true, findings: [], ...over });
const DONE = { status: "DONE", report: "r", commit: { type: "feat", subject: "s" }, needsHumanDecision: [] };

/** task-1: attempt 1 has a red check that is run again, then a blocking review; attempt 2 is committed. */
function twoAttempts(): string {
  const d = putRun(
    run({
      tasks: [task("task-1", 2, "abc1234")],
      calls: 4,
      costUsd: 1.5,
      steps: [
        step("base-check", 0, 10),
        step("implement:task-1", 10, 110),
        step("checks:task-1", 110, 150),
        step("review:task-1", 150, 170),
        step("implement:task-1", 170, 220),
        step("checks:task-1", 220, 240),
        step("review:task-1", 240, 250),
        step("commit:task-1", 250, 255),
        step("gate:accept", 255, 900),
      ],
    }),
  );
  putCall(d, 1, "implement", "sonnet", 0.5, DONE);
  putCall(d, 2, "review", "opus", 0.25, verdict({ quality: "fail", findings: [{ severity: "critical", text: "bug" }] }));
  putCall(d, 3, "implement", "opus", 0.625, DONE);
  putCall(d, 4, "review", "opus", 0.125, verdict());
  putLog(d, [
    [1, "base-check", "check · pnpm test"],
    [11, "implement:task-1", "-> implement:task-1 · implement · sonnet · medium · call 1/40 ..."],
    [111, "checks:task-1", "check 1/2 · pnpm test"],
    [120, "checks:task-1", "check 1/2: red (exit 1) in 9s"],
    [121, "checks:task-1", "check 1/2 rerun · pnpm test"],
    [130, "checks:task-1", "check 1/2 rerun: ok in 9s"],
    [131, "checks:task-1", "check 2/2 · pnpm typecheck"],
    [151, "review:task-1", "-> review:task-1 · review · opus · call 2/40 ..."],
    [171, "implement:task-1", "-> implement:task-1 · implement · opus · high · call 3/40 ..."],
    [221, "checks:task-1", "check · pnpm test"],
    [241, "review:task-1", "-> review:task-1 · review · opus · call 4/40 ..."],
  ]);
  return d;
}

const rows = (): Record<string, Cell>[] =>
  tasksRows(dir, collectStats(dir, new Date()).runs).map((r) =>
    Object.fromEntries(TASKS_COLUMNS.map((c, i) => [c, r[i] ?? null])),
  );

const runCell = (column: string): Cell => runsRows(collectStats(dir, new Date()).runs)[0]?.[RUNS_COLUMNS.indexOf(column)] ?? null;

describe("0.6.10 tasks table", () => {
  it("0.6.10 tasks: the row of a task with two attempts and a review block", () => {
    twoAttempts();
    expect(rows()).toEqual([
      {
        format: 1, run_id: ID, task: "task-1", kind: "task", attempts: 2, first_pass: 0, committed: 1,
        work_sec: 245, checks_sec: 60, cost_usd: "1.500000", cost_implement_usd: "1.125000",
        cost_review_usd: "0.375000", cost_other_usd: "0.000000", models: "sonnet+opus", check_reruns: 1,
        review_blocks: 1,
      },
    ]);
  });

  it("0.6.10 tasks: kind of each id, old ids too; an empty diff is not committed", () => {
    putRun(run({ tasks: [task("Q1", 1, "abc1234"), task("T2", 1, "empty"), task("subtask-3", 0, null), task("F1", 1, "d"), task("fix-2", 1, null)] }));
    expect(rows().map((r) => [r.task, r.kind, r.first_pass, r.committed])).toEqual([
      ["Q1", "task", 1, 1],
      ["T2", "subtask", 0, 0],
      ["subtask-3", "subtask", 0, 0],
      ["F1", "fix", 1, 1],
      ["fix-2", "fix", 0, 0],
    ]);
  });

  it("0.6.10 tasks: a run with no steps and no progress log gives empty cells", () => {
    putRun(run({ tasks: [task("task-1", 1, "abc1234")] }));
    const row = rows()[0] as Record<string, Cell>;
    const unknown = ["work_sec", "checks_sec", "cost_usd", "cost_implement_usd", "cost_review_usd", "cost_other_usd", "models", "check_reruns", "review_blocks"];
    expect(unknown.map((c) => row[c])).toEqual(unknown.map(() => null));
  });

  it("0.6.10 tasks: a call with an unknown cost empties its role cost and the total only", () => {
    const d = twoAttempts();
    putCall(d, 4, "review", "opus", null, verdict());
    const row = rows()[0] as Record<string, Cell>;
    expect([row.cost_usd, row.cost_implement_usd, row.cost_review_usd, row.cost_other_usd]).toEqual([null, "1.125000", null, "0.000000"]);
  });

  it("0.6.10 tasks: verifyProves alone does not count as a block when the commit follows the review", () => {
    const d = putRun(
      run({ mode: "story", tasks: [task("subtask-1", 1, "abc1234")], calls: 1, steps: [step("review:subtask-1", 0, 10), step("commit:subtask-1", 10, 12)] }),
    );
    putCall(d, 1, "review", "opus", 0.1, verdict({ verifyProves: false }));
    putLog(d, [[1, "review:subtask-1", "-> review:subtask-1 · review · opus · call 1/40 ..."]]);
    expect(rows()[0]?.review_blocks).toBe(0);
  });

  it("0.6.10 tasks: metrics writes tasks.csv, and the README names each column", async () => {
    twoAttempts();
    expect(await metricsCommand({}, { projectDir: dir, out: () => {} })).toBe(0);
    const text = readFileSync(join(dir, "docs", "metrics", "tasks.csv"), "utf8").split("\n");
    expect(text[0]).toBe(TASKS_COLUMNS.join(","));
    expect(text[1]?.startsWith(`1,${ID},task-1,task,2,0,1,`)).toBe(true);
    const readme = readFileSync(resolve(__dirname, "../../docs/metrics/README.md"), "utf8");
    const part = readme.slice(readme.indexOf("## `tasks.csv`")).split("\n## ")[0] as string;
    for (const c of TASKS_COLUMNS) expect(part, c).toContain(`| \`${c}\``);
  });
});

describe("0.6.10 cost per committed task", () => {
  it("0.6.10 runs: the whole cost, failed tries too, divided by the committed tasks; the last column", () => {
    putRun(run({ costUsd: 3, tasks: [task("subtask-1", 1, "a"), task("subtask-2", 2, null), task("fix-1", 1, "b"), task("fix-2", 1, "empty")] }));
    expect(RUNS_COLUMNS[RUNS_COLUMNS.length - 1]).toBe("cost_per_committed_task");
    expect(runCell("cost_per_committed_task")).toBe("1.500000");
  });

  it("0.6.10 runs: empty when no task was committed", () => {
    putRun(run({ costUsd: 3, tasks: [task("task-1", 2, null)] }));
    expect(runCell("cost_per_committed_task")).toBeNull();
  });
});
