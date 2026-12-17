/** Last fix round of brief 20: the run folder is closed to Bash in the sandbox, so the runner says plainly that it cannot start there. */
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { repo, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch, resume, RID } from "./resume-fixtures.js";
import { lockOf } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

const SAYS = "the runner cannot write .claude/tmp/workflow-runs: it does not run inside the sandbox of Claude Code; start it in your own terminal";
/** root can write to any folder, so a closed folder proves nothing for root. */
const root = process.getuid?.() === 0;

/** `fn` with the folder closed to writing; it is opened again at the end, so the cleanup can remove it. */
async function closed<T>(folder: string, fn: () => Promise<T>): Promise<T> {
  chmodSync(folder, 0o555);
  try {
    return await fn();
  } finally {
    chmodSync(folder, 0o755);
  }
}

describe("N4: a run folder that cannot be written is a plain refusal", () => {
  it("runner: the refusal says the runner does not run inside the sandbox, and the lock is free", async () => {
    if (root) return;
    const dir = repo();
    // The lock folder is open; only the folder of the runs of the runner cannot be made.
    mkdirSync(join(dir, ".claude/tmp/runs"), { recursive: true });
    const { answer } = await closed(join(dir, ".claude/tmp"), () => launch(dir, { implementer: [writes(dir)] }));
    expect(answer.kind).toBe("refused");
    expect(answer.kind === "refused" && answer.reasons.join("\n")).toContain(SAYS);
    expect(existsSync(lockOf(dir))).toBe(false);
    expect(existsSync(join(dir, ".claude/tmp/workflow-runs"))).toBe(false);
  });

  it("resume: the same refusal, and the lock is free", async () => {
    if (root) return;
    const dir = repo();
    const first = await launch(dir, { implementer: [() => ({ kind: "blocked", reason: "no key", questions: [] })] });
    expect(first.answer.kind).toBe("stop");
    const r = await closed(join(dir, ".claude/tmp/workflow-runs", RID), () => resume(dir, { implementer: [writes(dir)] }));
    expect(r.code).toBe(1);
    expect(r.text).toContain(SAYS);
    expect(r.calls).toHaveLength(0);
    expect(existsSync(lockOf(dir))).toBe(false);
  });
});
