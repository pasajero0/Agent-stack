import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "runstats1-count-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

interface StepOpts {
  role?: string | null;
  model?: string | null;
  commit?: string | null;
  cost?: number | null;
  calls?: number | null;
  seconds?: number;
}
const T = (hms: string): string => `2026-12-03T${hms}.000Z`;
const step = (workflow: string, name: string, time: string, o: StepOpts = {}): string =>
  JSON.stringify({
    type: "step", time: T(time), workflow, step: name, attempt: 1, seconds: o.seconds ?? 1, outcome: "ok",
    role: o.role ?? null, model: o.model ?? null, commit: o.commit ?? null, cost: o.cost ?? null, calls: o.calls ?? null,
  });
const role = (workflow: string, name: string, cost: number | null, o: StepOpts = {}): string =>
  step(workflow, name, "10:00:05", { role: name, model: "opus", calls: cost === null ? null : 1, cost, ...o });
const answer = (workflow: string, time: string, kind: string, name?: string): string =>
  JSON.stringify({ type: "answer", time: T(time), workflow, kind, ...(name === undefined ? {} : { name }) });

function journal(id: string, ...l: string[]): void {
  const d = join(dir, ".claude", "tmp", "workflow-runs", id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), `${l.join("\n")}\n`);
}
async function run(): Promise<string[]> {
  const out: string[] = [];
  await statsCommand({}, { projectDir: dir, out: (l) => out.push(l) });
  return out;
}
const cells = (out: string[], name: string): string[] => (out.find((l) => l.startsWith(`${name} `)) ?? "").split(/\s{2,}/);
const section = (out: string[], title: string, name: string): string => {
  const i = out.indexOf(title);
  return out.slice(i + 1).find((l) => l.startsWith(`  ${name}: `)) ?? "";
};

describe("runstats1 count", () => {
  it("runstats1 AC-4: prints work seconds and wait seconds; a stop with no later line adds 0", async () => {
    journal(
      "r-20261203-100000",
      step("task", "implement", "10:00:10", { seconds: 10 }),
      answer("task", "10:01:00", "stop", "blocked"),
      step("task", "implement", "10:03:00", { seconds: 30 }),
      answer("task", "10:05:00", "stop", "norms"),
    );
    const out = await run();
    expect(out[1]).toMatch(/^workflow\s+runs\s+done\s+no stop\s+stops\s+work\s+wait\s+cost\/run\s+cost\/commit$/);
    const c = cells(out, "task");
    expect(c[5]).toBe("40s");
    expect(c[6]).toBe("90s");
    expect(cells(out, "all")[6]).toBe("90s");
  });

  it("runstats1 AC-5: prints cost per run and per commit for each workflow, all, role and model", async () => {
    journal(
      "r-20261203-100000",
      role("task", "implementer", 1.0, { commit: "c1" }),
      role("task", "reviewer", 0.5, { commit: "c1", model: "sonnet" }),
      step("task", "gate", "10:00:06", { commit: "c2" }),
    );
    journal("r-20261203-110000", role("task", "implementer", 0.5, { model: null }));
    journal("r-20261203-120000", role("docs", "writer", 0.3));
    const out = await run();
    const task = cells(out, "task");
    expect(task[7]).toBe("$1.00");
    expect(task[8]).toBe("$1.00");
    expect(cells(out, "docs")[8]).toBe("—");
    expect(cells(out, "all")[7]).toBe("$0.77");
    expect(cells(out, "all")[8]).toBe("$1.15");
    expect(section(out, "cost by role:", "task")).toBe("  task: implementer $0.75/run · $0.75/commit · reviewer $0.25/run · $0.25/commit");
    expect(section(out, "cost by role:", "all")).toContain("writer $0.10/run · $0.15/commit");
    expect(section(out, "cost by model:", "task")).toBe("  task: opus $0.50/run · $0.50/commit · sonnet $0.25/run · $0.25/commit · unknown model $0.25/run · $0.25/commit");
    expect(out.some((l) => l.startsWith("unknown cost:"))).toBe(false);
  });

  it("runstats1 AC-5: counts a null model of a role step as unknown model", async () => {
    journal("r-20261203-100000", role("task", "implementer", 1.0, { model: null, commit: "c1" }));
    const out = await run();
    expect(section(out, "cost by model:", "task")).toBe("  task: unknown model $1.00/run · $1.00/commit");
  });

  it("runstats1 AC-6: prints at least for a group with an unknown cost step, and unknown (k steps) when none is known", async () => {
    journal("r-20261203-100000", role("task", "implementer", 1.0, { commit: "c1" }), role("task", "reviewer", null));
    journal("r-20261203-110000", role("docs", "writer", null), role("docs", "editor", null));
    const out = await run();
    expect(cells(out, "task")[7]).toBe("at least $1.00");
    expect(cells(out, "task")[8]).toBe("at least $1.00");
    expect(cells(out, "docs")[7]).toBe("unknown (2 steps)");
    expect(cells(out, "all")[7]).toBe("at least $0.50");
    expect(section(out, "cost by role:", "task")).toContain("reviewer unknown (1 steps)/run · unknown (1 steps)/commit");
    expect(out).toContain("unknown cost: 3 step(s) (r-20261203-100000 reviewer, r-20261203-110000 writer, r-20261203-110000 editor)");
  });

  it("runstats1 AC-6: a step with a role and a null calls is unknown; a step with no role costs 0", async () => {
    journal("r-20261203-100000", step("task", "implement", "10:00:05", { role: "implementer", cost: 2, calls: null }), step("task", "gate", "10:00:06"));
    const out = await run();
    expect(cells(out, "task")[7]).toBe("unknown (1 steps)");
    expect(out.at(-1)).toBe("unknown cost: 1 step(s) (r-20261203-100000 implement)");
  });
});
