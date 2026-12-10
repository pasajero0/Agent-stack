/**
 * Q1: the driver's end-of-run step. It writes the metrics tables exactly as the `metrics` command does and commits
 * them on the run's branch, so the tables never fall behind the run records and the next run starts on a clean
 * tree. Only a repo that keeps the tables (the folder exists) is touched. A failure is told in one line and never
 * changes the run's end. The engine gets this function from `commands/run.ts` (`EngineOptions.atEnd`), because the
 * step machine may not import the reports.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { commitPaths, dirtyPaths } from "../run/adapters/git/git.js";
import { METRICS_DIR, metricsCommand } from "./metrics.js";

export async function commitMetrics(projectDir: string, runId: string, out: (line: string) => void): Promise<void> {
  if (!existsSync(join(projectDir, METRICS_DIR))) return;
  try {
    const lines: string[] = [];
    const code = await metricsCommand({}, { projectDir, out: (l) => lines.push(l) });
    if (code !== 0) {
      out(`Metrics tables not written: ${lines[lines.length - 1] ?? "unknown error"}`);
      return;
    }
    const prefix = `${METRICS_DIR.split("\\").join("/")}/`;
    const paths = dirtyPaths(projectDir).filter((p) => p.startsWith(prefix));
    if (paths.length === 0) return;
    const r = commitPaths(projectDir, paths, `docs(run): refresh the metrics tables with run ${runId}`);
    out(r.ok ? `Metrics tables committed (${paths.length} file(s)).` : `Metrics tables written but not committed: ${r.output.trim().split("\n")[0] ?? ""}`);
  } catch (e) {
    out(`Metrics tables not updated: ${e instanceof Error ? e.message : String(e)}`);
  }
}
