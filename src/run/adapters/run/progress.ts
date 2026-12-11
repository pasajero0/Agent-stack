/**
 * Seeing a run: one line per tool a role starts, `now.json` with the step in progress, and `progress.log`.
 * Spec: docs/specs/v04/SPEC.md, AC-78, AC-79.
 */
import { appendFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runDir } from "../../core/run-file/store.js";

/** Q1 AC-78: the quiet time after which a running check or call writes `still running`, and the gap between those lines. */
const HEARTBEAT_MS = 30_000;

interface Now {
  step: string;
  since: string;
  last: string;
}

/**
 * What the run is doing (AC-79): `now.json` by temp file and rename, and one timed line in `progress.log`.
 * A failure to write is ignored: seeing the run must never stop it.
 */
export class Progress {
  private now: Now;
  constructor(
    private readonly projectDir: string,
    private readonly runId: string,
    step: string,
    private readonly clock: () => Date = () => new Date()
  ) {
    this.now = { step, since: clock().toISOString(), last: "" };
  }

  /** A new step starts: its time is the step's `since`. */
  step(step: string, line = `step ${step}`): void {
    this.now = { step, since: this.clock().toISOString(), last: line };
    this.write(line);
  }

  /** A line within the step (a call starts, a tool, a call ends). */
  line(line: string): void {
    this.now = { ...this.now, last: line.trim() };
    this.write(line.trim());
  }

  /**
   * Q1 AC-78: while one check command or one claude call runs, a line `still running · <n>s` whenever no progress
   * line was written for `everyMs`. `emit` prints the line where tool lines are printed. The timer is unref; the
   * returned function stops it, and the caller calls it in every way the command or call can end.
   */
  heartbeat(emit: (line: string) => void, everyMs = HEARTBEAT_MS): () => void {
    const started = this.clock().getTime();
    this.lastAt = Math.max(this.lastAt, started);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = (): void => {
      const wait = Math.max(1, everyMs - (this.clock().getTime() - this.lastAt));
      timer = setTimeout(() => {
        if (stopped) return;
        const now = this.clock().getTime();
        if (now - this.lastAt >= everyMs) {
          const text = `   still running · ${Math.round((now - started) / 1000)}s`;
          emit(text);
          this.line(text);
        }
        arm();
      }, wait);
      timer.unref();
    };
    arm();
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }

  private lastAt = 0;

  private write(line: string): void {
    this.lastAt = this.clock().getTime();
    try {
      const dir = runDir(this.projectDir, this.runId);
      mkdirSync(dir, { recursive: true });
      const tmp = join(dir, `now.json.${process.pid}.tmp`);
      writeFileSync(tmp, JSON.stringify(this.now) + "\n");
      renameSync(tmp, join(dir, "now.json"));
      appendFileSync(join(dir, "progress.log"), `${this.clock().toISOString()}\t${this.now.step}\t${line}\n`);
    } catch {
      // A full disk or a removed folder: the run goes on unseen.
    }
  }
}
