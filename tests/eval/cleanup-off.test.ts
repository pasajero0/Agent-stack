/** The eval runner where process cleanup is off: it refuses before any try, and a try names gate:cleanup-off. */
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyEvalScript, runEval, tempDir } from "./helpers.js";

const TASK = { mode: "task", description: "A valid task", fixture: "fixture", check: "true", expect: "gate:accept", answers: ["a"] };

function tasksDir(): string {
  const dir = tempDir();
  mkdirSync(join(dir, "t1", "fixture"), { recursive: true });
  writeFileSync(join(dir, "t1", "fixture", "a.txt"), "a\n");
  writeFileSync(join(dir, "t1", "task.json"), JSON.stringify(TASK));
  return dir;
}

/** A fake repo root: the eval script and a stub bin/cli.mjs that logs each call and stops at gate:cleanup-off. */
function stubRoot(): { script: string; cli: string; log: string } {
  const root = tempDir();
  const log = join(root, "calls.log");
  mkdirSync(join(root, "bin"));
  mkdirSync(join(root, "dist"));
  writeFileSync(join(root, "dist", "index.js"), "");
  const cli = join(root, "bin", "cli.mjs");
  const run = { status: "waiting", next: "triage", card: { gate: "cleanup-off" }, cleanupOff: "ps failed: not permitted", costUsd: 0 };
  writeFileSync(
    cli,
    `import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
const a = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + "\\n");
if (a[0] === "generate") process.exit(0);
mkdirSync(".claude/tmp/runs/r-20260101-000000", { recursive: true });
writeFileSync(".claude/tmp/runs/r-20260101-000000/run.json", ${JSON.stringify(JSON.stringify(run))});
process.exit(3);
`,
  );
  return { script: copyEvalScript(root), cli, log };
}

function fakePs(body: string): string {
  const file = join(tempDir(), "ps");
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

describe("eval runner with process cleanup off", () => {
  const refusal = (reason: string): string =>
    `The process list cannot be read (${reason}), so the driver would stop at gate:cleanup-off: run the evals outside the sandbox.\n`;

  it.each([
    ["a ps that fails", "echo 'ps: operation not permitted' >&2; exit 1", "ps failed: ps: operation not permitted"],
    ["a ps that does not show the runner's child", "exit 0", "the driver's child is not visible in the process list"],
  ])("evals1: %s gives one line and exit 1 before any try", (_name, body, reason) => {
    const root = stubRoot();
    const r = runEval(["--tasks-dir", tasksDir(), "--k", "3", "--yes"], {
      script: root.script,
      env: { AGENT_STACK_EVAL_PROCESS_PROBE: "1", AGENT_STACK_EVAL_PS: fakePs(body) },
    });
    expect(r.code, r.stdout + r.stderr).toBe(1);
    expect(r.stderr).toBe(refusal(reason));
    expect(r.stdout).not.toContain("t1 1/3");
    expect(existsSync(root.log)).toBe(false);
    expect(readdirSync(r.outDir)).toEqual([]);
  }, 60_000);

  it("evals1: a try that stops at gate:cleanup-off names it with its reason and sends no answer", () => {
    // The start probe is off here (vitest.config.ts), so the stub driver gets the try.
    const root = stubRoot();
    const r = runEval(["--tasks-dir", tasksDir(), "--k", "1", "--yes"], { script: root.script });
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const reason = "gate:cleanup-off: the driver cannot read the process list (ps failed: not permitted)";
    expect(r.stdout).toContain(reason);
    expect(r.stdout).not.toContain("unexpected driver state");
    const calls = readFileSync(root.log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    expect(calls.filter((a) => a.includes("--answer"))).toEqual([]);
    const files = readdirSync(r.outDir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBe(1);
    const results = JSON.parse(readFileSync(join(r.outDir, files[0] ?? ""), "utf8")) as { tasks: { tries: Record<string, unknown>[] }[] };
    expect(results.tasks[0]?.tries[0]).toMatchObject({ outcome: "error", pass: false, unusedAnswers: 1, error: reason });
  }, 60_000);
});
